import { unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'

import { isRecord } from '../../../contracts/record.js'
import { digest } from '../../../core/shared/hash.js'
import {
  atomicBytes,
  decode,
  ensureStateDirectory,
  readBytes,
  removeAbandonedStages,
  safeEntry,
} from './files.js'
import type { Preview } from './plan.js'
import { previewProject, revalidate } from './plan.js'
import type { Profile, Version } from './release.js'
import { MANIFEST, officialRelease, parseVersion, serialize, STATE_DIR } from './release.js'

const JOURNAL = STATE_DIR + '/journal.json'
const LOCK = STATE_DIR + '/lock.sqlite'

interface Update {
  from: Version
  to: Version
  profile: Profile
  paths: string[]
  manifestBefore: string
}

interface Pending {
  operation: 'apply' | 'rollback'
  update: Update
}

interface Journal {
  schema: 1
  history: Update[]
  pending: Pending | null
}

interface Change {
  path: string
  before: Buffer | null
  after: Buffer | null
}

function buffer(content: string | undefined) {
  return content === undefined ? null : Buffer.from(content)
}

function changes(update: Update): Change[] {
  const base = officialRelease(update.profile, update.from)
  const destination = officialRelease(update.profile, update.to)
  const result = update.paths.map((path) => ({
    path,
    before: buffer(base.files[path]),
    after: buffer(destination.files[path]),
  }))
  return result.concat({
    path: MANIFEST,
    before: Buffer.from(update.manifestBefore, 'base64'),
    after: Buffer.from(serialize(destination.manifest)),
  })
}

function isList(value: unknown): value is unknown[] {
  return Array.isArray(value)
}

function readPaths(paths: unknown, profile: Profile, from: Version, to: Version) {
  if (!isList(paths)) throw new Error('Invalid update journal paths')
  const base = officialRelease(profile, from)
  const next = officialRelease(profile, to)
  const names = new Set<string>()
  for (const path of paths) {
    if (typeof path !== 'string' || !Object.hasOwn(next.files, path) || names.has(path))
      throw new Error('Unexpected toolkit path in journal')
    if (base.files[path] === next.files[path])
      throw new Error('Nonchanging path in toolkit journal')
    names.add(path)
  }
  return [...names]
}

function readUpdate(value: unknown, profile: Profile): Update {
  if (!isRecord(value) || value.profile !== profile || typeof value.manifestBefore !== 'string')
    throw new Error('Invalid toolkit journal entry')
  const from = parseVersion(value.from)
  const to = parseVersion(value.to)
  if (to <= from) throw new Error('Invalid version transition in toolkit journal')
  const original = decode(Buffer.from(value.manifestBefore, 'base64'))
  if (!isDeepStrictEqual(original, officialRelease(profile, from).manifest))
    throw new Error('Invalid original manifest in toolkit journal')
  return {
    from,
    to,
    profile,
    paths: readPaths(value.paths, profile, from, to),
    manifestBefore: value.manifestBefore,
  }
}

function readPending(value: unknown, profile: Profile): Pending | null {
  if (value === null) return null
  if (!isRecord(value) || (value.operation !== 'apply' && value.operation !== 'rollback'))
    throw new Error('Invalid pending toolkit operation')
  return { operation: value.operation, update: readUpdate(value.update, profile) }
}

function loadJournal(root: string, profile: Profile): Journal {
  const bytes = readBytes(root, JOURNAL)
  if (!bytes) return { schema: 1, history: [], pending: null }
  const decoded = decode(bytes)
  if (!isRecord(decoded) || decoded.schema !== 1 || !isList(decoded.history))
    throw new Error('Invalid toolkit journal')
  const history = decoded.history.map((entry) => readUpdate(entry, profile))
  const pending = readPending(decoded.pending, profile)
  if (pending?.operation === 'rollback' && !isDeepStrictEqual(pending.update, history.at(-1)))
    throw new Error('Pending rollback does not match the recorded update')
  return { schema: 1, history, pending }
}

function withProjectLock<T>(root: string, work: () => T) {
  ensureStateDirectory(root)
  for (const file of [LOCK, LOCK + '-journal', LOCK + '-wal', LOCK + '-shm']) {
    const stats = safeEntry(root, file)
    if (stats && (!stats.isFile() || stats.nlink !== 1)) throw new Error('Unsafe toolkit lock path')
  }
  // The OS releases SQLite locks if the updater process exits before closing the database.
  const { DatabaseSync } = process.getBuiltinModule('node:sqlite')
  const database = new DatabaseSync(join(root, LOCK))
  try {
    database.exec('BEGIN EXCLUSIVE')
    return work()
  } finally {
    database.close()
  }
}

function reverse(change: Change) {
  return { path: change.path, before: change.after, after: change.before }
}

function matches(left: Buffer | null, right: Buffer | null) {
  return left === null || right === null ? left === right : left.equals(right)
}

function requireExpected(root: string, affected: Change[], restoring: boolean) {
  for (const change of affected) {
    const current = readBytes(root, change.path)
    if (matches(current, change.before)) continue
    if (restoring && matches(current, change.after)) continue
    throw new Error('Toolkit file changed; reconcile before proceeding: ' + change.path)
  }
}

function writeChange(root: string, change: Change, restoring: boolean) {
  const current = readBytes(root, change.path)
  if (restoring && matches(current, change.after)) return
  if (!matches(current, change.before))
    throw new Error('Toolkit file changed during update: ' + change.path)
  if (change.after === null) unlinkSync(join(root, change.path))
  else
    atomicBytes(root, change.path, change.after, {
      exclusive: change.before === null,
      beforePublish: () => requireExpected(root, [change], false),
    })
}

function restore(root: string, journal: Journal, affected: Change[]) {
  const undo = affected.map(reverse)
  requireExpected(root, undo, true)
  for (const change of undo) writeChange(root, change, true)
  requireExpected(root, affected, false)
  atomicBytes(root, JOURNAL, serialize({ ...journal, pending: null }))
}

function commit(root: string, journal: Journal, pending: Pending, history: Update[]) {
  const affected = changes(pending.update)
  const writes = pending.operation === 'rollback' ? affected.map(reverse) : affected
  requireExpected(root, writes, false)
  atomicBytes(root, JOURNAL, serialize({ ...journal, pending }))
  try {
    for (const change of writes) writeChange(root, change, false)
    requireExpected(root, writes.map(reverse), false)
    atomicBytes(root, JOURNAL, serialize({ schema: 1, history, pending: null }))
  } catch (error) {
    try {
      restore(root, journal, writes)
    } catch (recoveryError) {
      throw new Error('Toolkit operation interrupted; recovery remains pending: ' + String(error), {
        cause: recoveryError,
      })
    }
    throw new Error('Toolkit operation failed and changed files were restored', { cause: error })
  }
}

function updateFor(root: string, plan: Preview): Update {
  const previous = readBytes(root, MANIFEST)
  if (!previous || !plan.from) throw new Error('Missing base manifest before promotion')
  if (digest(previous) !== plan.decisions.find(({ path }) => path === MANIFEST)?.local)
    throw new Error('Manifest changed before promotion')
  const paths = plan.decisions
    .filter(({ path, action }) => path !== MANIFEST && (action === 'add' || action === 'replace'))
    .map(({ path }) => path)
  return {
    from: plan.from,
    to: plan.target,
    profile: plan.profile,
    paths,
    manifestBefore: previous.toString('base64'),
  }
}

/** Expose pending state before previewing a project that needs recovery. */
export function assertRecovered(root: string, profile: Profile) {
  if (loadJournal(root, profile).pending)
    throw new Error('A toolkit operation is pending; run recover before continuing')
}

/** Promote a reviewed release under the project lock or report that it already matches. */
export function promote(root: string, profile: Profile, target: Version, fingerprint: string) {
  const candidate = previewProject(root, profile, target)
  assertRecovered(root, profile)
  if (candidate.status === 'unchanged') return { status: 'unchanged', version: target }
  revalidate(candidate, fingerprint)
  return withProjectLock(root, () => {
    assertRecovered(root, profile)
    const plan = previewProject(root, profile, target)
    revalidate(plan, fingerprint)
    const journal = loadJournal(root, profile)
    const update = updateFor(root, plan)
    commit(root, journal, { operation: 'apply', update }, [...journal.history, update])
    return { status: 'applied', version: target }
  })
}

/** Revert only the paths affected by the latest promotion, protecting later work. */
export function rollback(root: string, profile: Profile) {
  assertRecovered(root, profile)
  if (!loadJournal(root, profile).history.length) return { status: 'unchanged' }
  return withProjectLock(root, () => {
    const journal = loadJournal(root, profile)
    if (journal.pending) throw new Error('Recover the pending toolkit operation before rollback')
    const update = journal.history.at(-1)
    if (!update) return { status: 'unchanged' }
    commit(root, journal, { operation: 'rollback', update }, journal.history.slice(0, -1))
    return { status: 'rolled-back', version: update.from }
  })
}

/** Restore interrupted toolkit writes only while affected files still match a recorded state. */
export function recover(root: string, profile: Profile) {
  if (!safeEntry(root, STATE_DIR)) return { status: 'unchanged' }
  return withProjectLock(root, () => {
    const journal = loadJournal(root, profile)
    if (!journal.pending) {
      removeAbandonedStages(root)
      return { status: 'unchanged' }
    }
    const { operation, update } = journal.pending
    const affected = changes(update)
    restore(root, journal, operation === 'rollback' ? affected.map(reverse) : affected)
    removeAbandonedStages(root)
    return { status: 'recovered', operation }
  })
}
