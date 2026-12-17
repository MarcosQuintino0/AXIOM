import { createHash } from 'node:crypto'
import {
  type BigIntStats,
  closeSync,
  existsSync,
  fstatSync,
  lstatSync,
  openSync,
  readSync,
  realpathSync,
} from 'node:fs'
import { isAbsolute, relative, resolve, sep } from 'node:path'

import { requireThat as check } from '../../core/shared/assertions.js'
import { storeLocation } from './paths.js'
import { latest, snapshots } from './snapshots.js'
import { type ProductStore, withStore } from './store.js'
import type { KnowledgeScope, KnowledgeView } from './types.js'
import { object, parseScope } from './validation.js'
import { authorizedView } from './view.js'

/** Read-only comparison between a private backup and the live store, without any credit. */
export interface KnowledgeRehearsal {
  rehearsal: true
  copyRevision: number
  currentRevision: number
  matched: { id: string; digest: string }[]
  currentOnly: number
  copyOnly: number
}

interface Database {
  file: string
  entry: BigIntStats
}

const failure = 'Knowledge rehearsal failed'
const requestKeys = ['authorized', 'blind', 'copyRoot', 'sha256']
const sidecars = ['-journal', '-wal', '-shm']
const chunkSize = 1024 * 1024
const sqliteMagic = 'SQLite format 3\0'

function parseRequest(input: unknown) {
  const raw = object(input, requestKeys)
  check(Object.keys(raw).length === requestKeys.length, failure)
  const { authorized, blind, copyRoot, sha256 } = raw
  check(authorized === true && blind === false, failure)
  check(
    typeof copyRoot === 'string' && isAbsolute(copyRoot) && resolve(copyRoot) === copyRoot,
    failure,
  )
  check(typeof sha256 === 'string' && /^[a-f0-9]{64}$/.test(sha256), failure)
  return { copyRoot, sha256 }
}

function sameFile(left: BigIntStats, right: BigIntStats) {
  return (
    left.dev === right.dev &&
    left.ino === right.ino &&
    left.size === right.size &&
    left.mtimeNs === right.mtimeNs
  )
}

function quiescent(file: string) {
  check(
    sidecars.every((suffix) => !existsSync(file + suffix)),
    failure,
  )
}

/** Locate an existing, unlinked store without a pending journal or write-ahead log. */
function database(root: string, scope: KnowledgeScope): Database {
  const { file, exists } = storeLocation(root, scope, false)
  check(exists, failure)
  quiescent(file)
  return { file, entry: lstatSync(file, { bigint: true }) }
}

function nested(parent: string, child: string) {
  const path = relative(parent, child)
  return path === '' || (path !== '..' && !path.startsWith('..' + sep) && !isAbsolute(path))
}

function separate(live: Database, copy: Database, liveRoot: string, copyRoot: string) {
  check(live.entry.dev !== copy.entry.dev || live.entry.ino !== copy.entry.ino, failure)
  check(realpathSync.native(live.file) !== realpathSync.native(copy.file), failure)
  const current = realpathSync.native(liveRoot)
  const backup = realpathSync.native(copyRoot)
  check(!nested(current, backup) && !nested(backup, current), failure)
}

/** Accept only rollback-journal databases, so a read-only open never creates WAL files. */
function readHeader(handle: number) {
  const header = Buffer.alloc(100)
  check(readSync(handle, header, 0, header.length, 0) === header.length, failure)
  const magic = header.subarray(0, 16).toString('latin1')
  check(magic === sqliteMagic && header[18] === 1 && header[19] === 1, failure)
}

/** Hash the database in bounded chunks and confirm the file did not change meanwhile. */
function fingerprintFile(file: string) {
  const handle = openSync(file, 'r')
  try {
    const before = fstatSync(handle, { bigint: true })
    check(sameFile(lstatSync(file, { bigint: true }), before), failure)
    readHeader(handle)
    const hash = createHash('sha256')
    const chunk = Buffer.alloc(chunkSize)
    let offset = 0
    for (;;) {
      const bytes = readSync(handle, chunk, 0, chunk.length, offset)
      if (!bytes) break
      hash.update(chunk.subarray(0, bytes))
      offset += bytes
    }
    const after = fstatSync(handle, { bigint: true })
    check(BigInt(offset) === before.size && sameFile(before, after), failure)
    return { digest: hash.digest('hex'), stat: after }
  } finally {
    closeSync(handle)
  }
}

function inspectHeader(file: string) {
  const handle = openSync(file, 'r')
  try {
    readHeader(handle)
  } finally {
    closeSync(handle)
  }
}

function verifyStructure(store: ProductStore, size: bigint) {
  const { db } = store
  const rows = db.prepare('PRAGMA quick_check').all()
  check(rows.length === 1 && rows[0]?.quick_check === 'ok', failure)
  const pages = db.prepare('PRAGMA page_count').get()?.page_count
  const pageSize = db.prepare('PRAGMA page_size').get()?.page_size
  check(typeof pages === 'number' && typeof pageSize === 'number', failure)
  check(BigInt(pages) * BigInt(pageSize) === size, failure)
  const tables = db
    .prepare(
      "SELECT name FROM sqlite_schema WHERE type='table' AND name IN ('meta','items','history')",
    )
    .all()
  check(tables.length === 3, failure)
}

/** Recheck the copy while its shared lock is held, closing the hash-to-read race. */
function verifyCopy(store: ProductStore, copy: Database, sha256: string, stat: BigIntStats) {
  verifyStructure(store, stat.size)
  const again = fingerprintFile(copy.file)
  check(again.digest === sha256 && sameFile(again.stat, stat), failure)
  quiescent(copy.file)
}

function effective(store: ProductStore, scope: KnowledgeScope) {
  const head = latest(store, scope.version)
  const snapshot =
    head && head.asOf > scope.asOf ? snapshots(store, scope.version, scope.asOf).at(-1) : head
  check(snapshot, failure)
  return snapshot
}

function fresh(view: KnowledgeView) {
  return new Map(view.items.filter((item) => !item.stale).map((item) => [item.id, item.digest]))
}

function compare(
  scope: KnowledgeScope,
  current: ProductStore,
  backup: ProductStore,
): KnowledgeRehearsal {
  const revoked = new Set([...current.revoked, ...backup.revoked])
  const live = authorizedView(scope, effective(current, scope), revoked)
  const copy = authorizedView(scope, effective(backup, scope), revoked)
  const liveItems = fresh(live)
  const copyItems = fresh(copy)
  const matched = [...copyItems]
    .filter(([id, digest]) => liveItems.get(id) === digest)
    .map(([id, digest]) => ({ id, digest }))
    .sort((left, right) => (left.id < right.id ? -1 : 1))
  return {
    rehearsal: true,
    copyRevision: copy.revision,
    currentRevision: live.revision,
    matched,
    currentOnly: liveItems.size - matched.length,
    copyOnly: copyItems.size - matched.length,
  }
}

function rehearse(root: string, scope: KnowledgeScope, request: unknown): KnowledgeRehearsal {
  const { copyRoot, sha256 } = parseRequest(request)
  const live = database(root, scope)
  const copy = database(copyRoot, scope)
  separate(live, copy, root, copyRoot)
  inspectHeader(live.file)
  const first = fingerprintFile(copy.file)
  check(first.digest === sha256 && sameFile(first.stat, copy.entry), failure)
  // The live policy is loaded first and both read transactions stay open during the comparison.
  const result = withStore(root, scope, false, (current) =>
    withStore(copyRoot, scope, false, (backup) => {
      const report = compare(scope, current, backup)
      verifyCopy(backup, copy, sha256, first.stat)
      check(sameFile(live.entry, lstatSync(live.file, { bigint: true })), failure)
      quiescent(live.file)
      return report
    }),
  )
  check(result, failure)
  return result
}

/**
 * Compare a quiescent private backup with the live store under today's grant, read-only.
 * Never writes, grants approval or coverage. Every failure becomes one generic error.
 */
export function rehearseKnowledge(
  root: string,
  scope: KnowledgeScope,
  request: unknown,
): KnowledgeRehearsal {
  try {
    return rehearse(resolve(root), parseScope(scope), request)
  } catch {
    throw new Error(failure)
  }
}
