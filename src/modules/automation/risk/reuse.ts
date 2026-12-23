import { isRecord, requireThat as check } from '../../../core/shared/assertions.js'
import { digest } from '../../../core/shared/hash.js'
import { TABLE_VERSION } from './families.js'
import type { Operation } from './input.js'

/** Order text by code unit, independently of the machine locale. */
export const compare = (left: string, right: string) => Number(left > right) - Number(left < right)

/** Serialize with sorted keys and order-insensitive lists, so reordering input changes nothing. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(canonical).sort(compare).join(',') + ']'
  if (!isRecord(value)) return JSON.stringify(value)
  const keys = Object.keys(value).sort(compare)
  return '{' + keys.map((key) => JSON.stringify(key) + ':' + canonical(value[key])).join(',') + '}'
}

const hash = (value: unknown) => digest(canonical(value)).slice(0, 16)

/** Every known or unknown dependency reachable from `id`, itself excluded; cycles end naturally. */
export function closure(id: string, operations: Map<string, Operation>) {
  const seen = new Set([id])
  const pending = [id]
  for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
    for (const dependency of operations.get(next)?.dependsOn ?? []) {
      if (seen.has(dependency)) continue
      seen.add(dependency)
      pending.push(dependency)
    }
  }
  seen.delete(id)
  return [...seen].sort(compare)
}

/** Hash what a plan depends on: its own fields, every reachable dependency and the family table. */
export function basisOf(operation: Operation, operations: Map<string, Operation>) {
  const own = Object.entries(operation).map(([key, value]) => [key, hash(value)] as const)
  const dependencies = closure(operation.id, operations).map((id) => {
    const found = operations.get(id)
    return [id, found ? hash(found) : 'unknown'] as const
  })
  return {
    table: TABLE_VERSION,
    fields: Object.fromEntries(own),
    dependencies: Object.fromEntries(dependencies),
  }
}

export type Basis = ReturnType<typeof basisOf>

/** Short digest that identifies one planning basis. */
export const digestOf = (basis: Basis) => hash(basis)

function hashes(value: unknown, where: string) {
  check(isRecord(value), where + ' must be an object')
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => {
      check(typeof item === 'string', where + ' must hold only digests')
      return [key, item] as const
    }),
  )
}

function previousEntry(value: unknown): [string, Basis] {
  check(isRecord(value) && typeof value.id === 'string', 'previous operation requires an id')
  const basis = value.basis
  check(isRecord(basis) && typeof basis.table === 'string', 'previous operation requires its basis')
  const parsed = {
    table: basis.table,
    fields: hashes(basis.fields, 'previous basis fields'),
    dependencies: hashes(basis.dependencies, 'previous basis dependencies'),
  }
  return [value.id, parsed]
}

/** Read the saved output of an earlier `risk plan`. */
export function parsePrevious(value: unknown) {
  check(
    isRecord(value) && value.kind === 'automation-risk-plan' && Array.isArray(value.operations),
    'previous must be a saved output of automation risk plan',
  )
  return new Map(value.operations.map(previousEntry))
}

function differences(before: Record<string, string>, after: Record<string, string>) {
  const keys = new Set([...Object.keys(before), ...Object.keys(after)])
  return [...keys].filter((key) => before[key] !== after[key]).sort(compare)
}

/** Name what changed since the previous plan; an empty list means the planning basis is the same. */
export function changesSince(before: Basis, after: Basis) {
  return [
    ...(before.table === after.table ? [] : ['familyTable']),
    ...differences(before.fields, after.fields),
    ...differences(before.dependencies, after.dependencies).map((id) => 'dependency:' + id),
  ]
}
