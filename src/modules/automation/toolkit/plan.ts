import { isDeepStrictEqual } from 'node:util'

import { isRecord } from '../../../contracts/record.js'
import { digest } from '../../../core/shared/hash.js'
import type { SnapshotEntry } from './files.js'
import { decode, readBytes, snapshot } from './files.js'
import type { OfficialRelease, Profile, Version } from './release.js'
import {
  claimedRelease,
  CORE,
  MANIFEST,
  officialRelease,
  parseVersion,
  serialize,
} from './release.js'

type Action = 'keep' | 'replace' | 'add' | 'conflict'
interface Decision {
  path: string
  action: Action
  reason: string
  base: string | null
  local: string | null
  destination: string | null
}

function compare(
  path: string,
  base: string | null,
  local: string | null,
  destination: string | null,
): Decision {
  const values = { path, base, local, destination }
  if (!destination)
    return { ...values, action: 'conflict', reason: 'Official removal needs review' }
  if (!base && local) return { ...values, action: 'conflict', reason: 'New path is occupied' }
  if (local === destination) return { ...values, action: 'keep', reason: 'Matches destination' }
  if (!base) return { ...values, action: 'add', reason: 'New official file' }
  if (!local) return { ...values, action: 'conflict', reason: 'Official file deleted locally' }
  if (local !== base)
    return { ...values, action: 'conflict', reason: 'Official file edited locally' }
  return { ...values, action: 'replace', reason: 'Matches installed base' }
}

function decide(
  base: OfficialRelease,
  next: OfficialRelease,
  entries: SnapshotEntry[],
): Decision[] {
  const paths = new Set([...Object.keys(base.files), ...Object.keys(next.files)])
  const local = new Map<string, SnapshotEntry[]>()
  for (const entry of entries) {
    const key = entry.path.toLowerCase()
    local.set(key, [...(local.get(key) ?? []), entry])
  }
  return [...paths].sort().map((path) => {
    const previous = base.manifest.files[path] ?? null
    const destination = next.manifest.files[path] ?? null
    const occupants = local.get(path.toLowerCase()) ?? []
    const entry = occupants[0]
    if (entry && (occupants.length > 1 || entry.kind !== 'file' || entry.path !== path))
      return {
        path,
        base: previous,
        local: entry.hash ?? null,
        destination,
        action: 'conflict',
        reason: 'Path is occupied by a directory or a different letter case',
      }
    return compare(path, previous, entry?.hash ?? null, destination)
  })
}

function installedRelease(bytes: Buffer | null, profile: Profile) {
  if (!bytes) throw new Error('Missing official base; review first adoption')
  const metadata = decode(bytes)
  const base = claimedRelease(metadata, profile)
  if (!isDeepStrictEqual(metadata, base.manifest))
    throw new Error('Installed manifest diverges from the embedded release')
  return base
}

function assess(bytes: Buffer | null, profile: Profile, target: Version, entries: SnapshotEntry[]) {
  try {
    const base = installedRelease(bytes, profile)
    const from = base.manifest.version
    if (target < from) throw new Error('Downgrades require rollback of the installed update')
    const next = officialRelease(profile, target)
    const decisions = decide(base, next, entries)
    if (target !== from && bytes)
      decisions.push({
        path: MANIFEST,
        action: 'replace',
        reason: 'Record the promoted release after the official files',
        base: digest(serialize(base.manifest)),
        local: digest(bytes),
        destination: digest(serialize(next.manifest)),
      })
    const conflicts = decisions
      .filter(({ action }) => action === 'conflict')
      .map(({ path }) => ({
        path,
        base: base.files[path] ?? null,
        localPath: path,
        destination: next.files[path] ?? null,
      }))
    return { from, decisions, conflicts, problems: [] }
  } catch (error) {
    return {
      from: null,
      decisions: [],
      conflicts: [],
      problems: [error instanceof Error ? error.message : String(error)],
    }
  }
}

/** Inventory local files and compare them against verified official base and destination bytes. */
export function previewProject(root: string, profile: Profile, target: Version) {
  const entries = snapshot(root)
  const bytes = readBytes(root, MANIFEST)
  const { from, decisions, conflicts, problems } = assess(bytes, profile, target, entries)
  const managed = new Set(decisions.map(({ path }) => path))
  if (from) managed.add(MANIFEST)
  const preserved = entries
    .filter(({ kind, path }) => kind === 'file' && !managed.has(path))
    .map(({ path }) => path)
  const extraCore = preserved.filter((path) => path.startsWith(CORE + '/'))
  const changes = decisions.filter(({ action }) => action === 'replace' || action === 'add')
  const blocked = problems.length > 0 || decisions.some(({ action }) => action === 'conflict')
  return {
    profile,
    from,
    target,
    decisions,
    conflicts,
    problems,
    preserved,
    extraCore,
    status: blocked ? 'blocked' : changes.length ? 'ready' : 'unchanged',
    fingerprint: digest(serialize({ profile, from, target, entries, decisions })),
  } as const
}

export type Preview = ReturnType<typeof previewProject>

/** Read a minimal plan reference. Its fingerprint is recomputed from the live project. */
export function planReference(value: unknown, root: string) {
  if (!isRecord(value) || value.schema !== 1 || value.project !== root)
    throw new Error('The plan belongs to another automation project')
  if (typeof value.fingerprint !== 'string') throw new Error('Missing plan fingerprint')
  return { target: parseVersion(value.target), fingerprint: value.fingerprint }
}

export type PlanReference = ReturnType<typeof planReference>

/** Reject blocked or stale plans before copying or writing project files. */
export function revalidate(plan: Preview, fingerprint: string) {
  if (plan.status === 'blocked') throw new Error('Toolkit update blocked; review a new preview')
  if (plan.fingerprint !== fingerprint) throw new Error('Stale toolkit preview; create a new plan')
}
