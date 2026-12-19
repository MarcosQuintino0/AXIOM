import { existsSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { isAbsolute, join, relative, resolve } from 'node:path'

import { writeArtifact } from '../../core/persistence/artifacts.js'
import { isRecord, requireThat as check } from '../../core/shared/assertions.js'
import { digest } from '../../core/shared/hash.js'
import { canonicalId, impliedTombstones } from './memory-ledger.js'
import { parseLedger, productKey } from './memory-parse.js'
import type { MemoryLedger } from './memory-types.js'
import { day } from './validation.js'

/** Version 2 seals the backup date with the body; version 1 backups are refused. */
const format = 'qa-memory-backup/2'
const ledgerFile = 'memory.json'

/** Persist a ledger as canonical JSON in an explicit local folder. Memory is opt-in. */
export function saveLedger(folder: string, ledger: MemoryLedger): string {
  mkdirSync(folder, { recursive: true })
  const file = join(folder, ledgerFile)
  writeArtifact(file, JSON.stringify(parseLedger(ledger), null, 2))
  return file
}

/** Load a ledger saved by {@link saveLedger}. A missing file means no memory. */
export function loadLedger(folder: string): MemoryLedger | undefined {
  const file = join(folder, ledgerFile)
  if (!existsSync(file)) return undefined
  return parseLedger(JSON.parse(readFileSync(file, 'utf8')))
}

/**
 * The seal covers the format, the backup date and the body, so changing `takenOn` is detected.
 * It is an unkeyed digest: it detects corruption, not deliberate tampering.
 */
function seal(takenOn: string, body: string) {
  return digest(JSON.stringify({ format, takenOn, body }))
}

/** Write a complete, sealed backup of the ledger taken on `takenOn`. */
export function writeBackup(file: string, ledger: MemoryLedger, takenOn: string): void {
  const body = JSON.stringify(parseLedger(ledger))
  const date = day(takenOn)
  writeArtifact(file, JSON.stringify({ format, takenOn: date, seal: seal(date, body), body }))
}

function readBackup(file: string) {
  const raw: unknown = JSON.parse(readFileSync(file, 'utf8'))
  check(isRecord(raw) && raw.format === format, 'Unknown memory backup format')
  check(
    typeof raw.body === 'string' &&
      typeof raw.takenOn === 'string' &&
      seal(raw.takenOn, raw.body) === raw.seal,
    'Damaged memory backup',
  )
  return { takenOn: day(raw.takenOn), ledger: parseLedger(JSON.parse(raw.body)) }
}

/**
 * Tombstones from both sides, including retired latest revisions never passed to retention and
 * retirements that won a tie with a divergent revision.
 */
function mergeRetirements(
  aliased: MemoryLedger,
  backup: MemoryLedger,
  current: MemoryLedger | undefined,
) {
  const entries = [
    ...backup.retired,
    ...(current?.retired ?? []),
    ...(current ? impliedTombstones(current) : []),
    ...impliedTombstones(backup),
  ]
  const merged = new Map<string, MemoryLedger['retired'][number]>()
  for (const entry of entries) {
    const id = canonicalId(aliased, entry.id)
    const known = merged.get(id)
    // The first tombstone wins, but a conflict recorded by any side is kept.
    if (!known) merged.set(id, { ...entry, id })
    else if (entry.contested && !known.contested) merged.set(id, { ...known, contested: true })
  }
  return [...merged.values()]
}

/** Aliases recorded later in the live ledger win over the backup's alias for the same ID. */
function mergeAliases(backup: MemoryLedger, current: MemoryLedger | undefined) {
  const live = current?.aliases ?? []
  return [...live, ...backup.aliases.filter((alias) => !live.some((l) => l.from === alias.from))]
}

function inside(parent: string, child: string) {
  const path = relative(parent, child)
  return path === '' || (!path.startsWith('..') && !isAbsolute(path))
}

function requireSandbox(live: string, sandbox: string) {
  check(!inside(live, sandbox) && !inside(sandbox, live), 'Restore requires a separate sandbox')
  check(!existsSync(join(sandbox, ledgerFile)), 'Sandbox already holds a memory ledger')
  check(
    !existsSync(sandbox) || (statSync(sandbox).isDirectory() && readdirSync(sandbox).length === 0),
    'Restore requires a new or empty sandbox',
  )
}

/**
 * Restore a backup into a sandbox folder without touching the live ledger.
 *
 * Retirements and aliases recorded after the backup win: retired facts are dropped, and every
 * restored fact is quarantined until {@link reconcileFact} receives an independent check dated
 * after the backup. A fact with a `retired` latest revision, in the backup or in the live ledger,
 * counts as a tombstone even without a retention pass, also when it ties with another revision. The sandbox must be a new or empty
 * folder, neither inside the live folder nor containing it.
 *
 * @example
 * restoreToSandbox({ backup: 'C:/tmp/qa/backup.json', live: 'C:/tmp/qa/live',
 *   sandbox: 'C:/tmp/qa/sandbox' })
 */
export function restoreToSandbox(paths: { backup: string; live: string; sandbox: string }) {
  const live = resolve(paths.live)
  const sandbox = resolve(paths.sandbox)
  requireSandbox(live, sandbox)
  const { takenOn, ledger: backup } = readBackup(paths.backup)
  const current = loadLedger(live)
  check(
    !current || productKey(current.product) === productKey(backup.product),
    'Backup belongs to another product',
  )
  const merged = restoredLedger(backup, current, takenOn)
  saveLedger(sandbox, merged)
  return merged
}

function restoredLedger(backup: MemoryLedger, current: MemoryLedger | undefined, takenOn: string) {
  const aliased: MemoryLedger = { ...backup, aliases: mergeAliases(backup, current) }
  const combined: MemoryLedger = {
    ...aliased,
    retired: mergeRetirements(aliased, backup, current),
    components: current?.components ?? backup.components,
  }
  const retired = new Set(combined.retired.map((entry) => entry.id))
  const facts = combined.facts.filter((fact) => !retired.has(canonicalId(combined, fact.id)))
  const ids = [...new Set(facts.map((fact) => canonicalId(combined, fact.id)))].sort()
  return parseLedger({ ...combined, facts, quarantine: ids.map((id) => ({ id, takenOn })) })
}
