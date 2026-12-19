import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

import { writeArtifact } from '../../core/persistence/artifacts.js'
import { isRecord, requireThat as check } from '../../core/shared/assertions.js'
import { digest } from '../../core/shared/hash.js'
import { canonicalId } from './memory-ledger.js'
import { parseLedger, productKey } from './memory-parse.js'
import type { MemoryLedger } from './memory-types.js'
import { day } from './validation.js'

const format = 'qa-memory-backup/1'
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

/** Write a complete, sealed backup of the ledger taken on `takenOn`. */
export function writeBackup(file: string, ledger: MemoryLedger, takenOn: string): void {
  const body = JSON.stringify(parseLedger(ledger))
  writeArtifact(file, JSON.stringify({ format, takenOn: day(takenOn), seal: digest(body), body }))
}

function readBackup(file: string) {
  const raw: unknown = JSON.parse(readFileSync(file, 'utf8'))
  check(isRecord(raw) && raw.format === format, 'Unknown memory backup format')
  check(typeof raw.body === 'string' && digest(raw.body) === raw.seal, 'Damaged memory backup')
  return { takenOn: day(raw.takenOn), ledger: parseLedger(JSON.parse(raw.body)) }
}

function mergeRetirements(backup: MemoryLedger, current: MemoryLedger) {
  const known = new Set(backup.retired.map((entry) => entry.id))
  return [...backup.retired, ...current.retired.filter((entry) => !known.has(entry.id))]
}

/**
 * Restore a backup into a sandbox folder without touching the live ledger.
 *
 * Retirements and aliases recorded after the backup win: retired facts are dropped, and every
 * restored fact is quarantined until {@link reconcileFact} receives an independent check dated
 * after the backup. The sandbox must be a new or empty folder outside the live one.
 *
 * @example
 * restoreToSandbox({ backup: 'C:/tmp/qa/backup.json', live: 'C:/tmp/qa/live',
 *   sandbox: 'C:/tmp/qa/sandbox' })
 */
export function restoreToSandbox(paths: { backup: string; live: string; sandbox: string }) {
  const live = resolve(paths.live)
  const sandbox = resolve(paths.sandbox)
  check(live !== sandbox, 'Restore requires a separate sandbox')
  check(!existsSync(join(sandbox, ledgerFile)), 'Sandbox already holds a memory ledger')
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
  const combined: MemoryLedger = {
    ...backup,
    aliases: [
      ...backup.aliases,
      ...(current?.aliases.filter((alias) => !backup.aliases.some((b) => b.from === alias.from)) ??
        []),
    ],
    retired: current ? mergeRetirements(backup, current) : backup.retired,
    components: current?.components ?? backup.components,
  }
  const retired = new Set(combined.retired.map((entry) => canonicalId(combined, entry.id)))
  const facts = combined.facts.filter((fact) => !retired.has(canonicalId(combined, fact.id)))
  const ids = [...new Set(facts.map((fact) => canonicalId(combined, fact.id)))].sort()
  return parseLedger({ ...combined, facts, quarantine: ids.map((id) => ({ id, takenOn })) })
}
