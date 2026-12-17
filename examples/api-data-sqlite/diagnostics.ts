import { appendFile, readFile } from 'node:fs/promises'
import { join } from 'node:path'

import type { DataOwner } from '../../src/modules/automation/api/data/index.js'
import { isOwnerId } from './config.js'
import { MutationCountError } from './database.js'

const codes = [
  'operation-failed',
  'unexpected-row-count',
  'additional-effects',
  'settlement-not-current',
  'ownership-changed',
  'parent-ownership-changed',
  'dependent-rows',
  'fixture-remains',
  'baseline-read-failed',
  'sample-failed',
  'evidence-write-failed',
] as const
type Code = (typeof codes)[number]

type Operation =
  | { phase: 'settlement' | 'observation'; resource?: never }
  | { phase: 'inverse'; resource: 'order' | 'item' }

type Diagnostic = Operation & { epoch: number; code: Code }

export class FixtureGuardError extends Error {
  constructor(
    readonly code: Extract<
      Code,
      | 'settlement-not-current'
      | 'ownership-changed'
      | 'parent-ownership-changed'
      | 'dependent-rows'
      | 'fixture-remains'
    >,
    message: string,
  ) {
    super(message)
  }
}

function diagnosticPath(directory: string, reservation: string) {
  if (!isOwnerId(reservation)) throw new Error('Invalid SQLite fixture reservation')
  return join(directory, 'diagnostics-' + reservation + '.jsonl')
}

function diagnosticCode(error: unknown, fallback: Code): Code {
  if (error instanceof FixtureGuardError) return error.code
  if (error instanceof MutationCountError)
    return error.count === 'total' ? 'additional-effects' : 'unexpected-row-count'
  return fallback
}

/** Record a fixed category beside the journal, then preserve the original rejection. */
export async function diagnose<T>(
  directory: string,
  owner: DataOwner,
  operation: Operation,
  work: () => T | Promise<T>,
  fallback: Code = 'operation-failed',
): Promise<T> {
  try {
    return await work()
  } catch (error) {
    const entry: Diagnostic = {
      ...operation,
      epoch: owner.epoch,
      code: diagnosticCode(error, fallback),
    }
    try {
      const path = diagnosticPath(directory, owner.reservation)
      await appendFile(path, JSON.stringify(entry) + '\n', 'utf8')
    } catch {
      // The main receipt remains authoritative if the supplemental file is unavailable.
    }
    throw error
  }
}

function isCode(value: unknown): value is Code {
  return codes.some((known) => known === value)
}

function parseLine(line: string): unknown {
  try {
    const value: unknown = JSON.parse(line)
    return value
  } catch {
    throw new Error('Invalid SQLite fixture diagnostic')
  }
}

function decode(line: string): Diagnostic {
  const entry = parseLine(line)
  if (!entry || typeof entry !== 'object' || !('epoch' in entry) || !('code' in entry))
    throw new Error('Invalid SQLite fixture diagnostic')
  const { epoch, code } = entry
  if (
    typeof epoch !== 'number' ||
    !Number.isSafeInteger(epoch) ||
    epoch < 1 ||
    !isCode(code) ||
    !('phase' in entry)
  )
    throw new Error('Invalid SQLite fixture diagnostic')

  const { phase } = entry
  if (phase === 'settlement' || phase === 'observation') return { phase, epoch, code }
  if (phase === 'inverse' && 'resource' in entry) {
    const { resource } = entry
    if (resource === 'order' || resource === 'item') return { phase, resource, epoch, code }
  }
  throw new Error('Invalid SQLite fixture diagnostic')
}

/** Read only recognized diagnostic fields, keyed by the reservation on the cleanup receipt. */
export async function readDiagnostics(directory: string, reservation: string) {
  const path = diagnosticPath(directory, reservation)
  let contents: string
  try {
    contents = await readFile(path, 'utf8')
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return []
    throw new Error('SQLite fixture diagnostics could not be read', { cause: error })
  }
  return contents.trimEnd().split('\n').filter(Boolean).map(decode)
}
