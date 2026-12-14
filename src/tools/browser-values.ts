import { isDeepStrictEqual } from 'node:util'

/** Narrows a value before reading fields from declarative input or an observation. */
export function isObjectLike(value: unknown): value is Record<PropertyKey, unknown> {
  return value !== null && typeof value === 'object'
}

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical)
  if (isObjectLike(value)) {
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [key, canonical(value[key])]),
    )
  }
  return value
}

function sameMultiset(actual: unknown, expected: unknown): boolean {
  if (!Array.isArray(actual) || !Array.isArray(expected))
    throw new Error('sameMultiset requires two arrays')
  if (actual.length !== expected.length) return false
  const counts = new Map<string | undefined, number>()
  for (const value of actual) {
    const key = JSON.stringify(canonical(value))
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  for (const value of expected) {
    const key = JSON.stringify(canonical(value))
    const count = counts.get(key) ?? 0
    if (!count) return false
    counts.set(key, count - 1)
  }
  return true
}

function compareNumbers(
  actual: unknown,
  expected: unknown,
  predicate: (a: number, b: number) => boolean,
) {
  if (
    typeof actual !== 'number' ||
    typeof expected !== 'number' ||
    !Number.isFinite(actual) ||
    !Number.isFinite(expected)
  ) {
    throw new Error('Numeric comparisons require finite numbers')
  }
  return predicate(actual, expected)
}

type Comparison = (actual: unknown, expected: unknown) => boolean
const comparators = new Map<string, Comparison>([
  ['equals', isDeepStrictEqual],
  ['notEquals', (actual, expected) => !isDeepStrictEqual(actual, expected)],
  ['sameMultiset', sameMultiset],
  [
    'contains',
    (actual, expected) => {
      if (Array.isArray(actual)) return actual.some((item) => isDeepStrictEqual(item, expected))
      if (typeof actual === 'string' && typeof expected === 'string')
        return actual.includes(expected)
      throw new Error('contains requires an array or two strings')
    },
  ],
  ['greaterThan', (actual, expected) => compareNumbers(actual, expected, (a, b) => a > b)],
  ['lessThan', (actual, expected) => compareNumbers(actual, expected, (a, b) => a < b)],
])

/** Finds the pure comparison for a declarative assertion operator. */
export function assertionComparator(operator: unknown) {
  return typeof operator === 'string' ? comparators.get(operator) : undefined
}

/** Recognizes the exact field set that describes a live locator read. */
export function liveReference(
  operand: unknown,
): operand is { target: unknown; property?: unknown } {
  return (
    isObjectLike(operand) &&
    Object.hasOwn(operand, 'target') &&
    Object.keys(operand).every((key) => ['target', 'property'].includes(key))
  )
}

interface SavedReference {
  ref: unknown
  path?: unknown
  column?: unknown
  aggregate?: unknown
}

/** Recognizes the exact field set that describes a saved observation. */
export function savedReference(operand: unknown): operand is SavedReference {
  return (
    isObjectLike(operand) &&
    Object.hasOwn(operand, 'ref') &&
    Object.keys(operand).every((key) => ['ref', 'path', 'column', 'aggregate'].includes(key))
  )
}

function isPropertyKey(value: unknown): value is string | number {
  return typeof value === 'string' || (typeof value === 'number' && Number.isInteger(value))
}

function isSafeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value)
}

function valueAtPath(value: unknown, path: unknown, ref: string): unknown {
  if (!Array.isArray(path)) throw new Error('Reference path must be an array')
  const keys: readonly unknown[] = path
  let current = value
  for (const key of keys) {
    if (!isPropertyKey(key) || !isObjectLike(current) || !Object.hasOwn(current, key)) {
      throw new Error(`Observation path does not exist: ${ref}`)
    }
    current = current[key]
  }
  return current
}

function projectColumn(value: unknown, key: unknown): unknown[] {
  if (!Array.isArray(value) || !(typeof key === 'string' || isSafeInteger(key))) {
    throw new Error('column requires an array and a field or index')
  }
  return value.map((row: unknown) => {
    if (!isObjectLike(row) || !Object.hasOwn(row, key)) throw new Error('Missing column')
    return row[key]
  })
}

function aggregateValues(value: unknown, operation: unknown): number {
  if (!Array.isArray(value)) throw new Error('aggregate requires an array')
  if (operation === 'count') return value.length
  if (operation !== 'sum' || !value.every(isSafeInteger)) {
    throw new Error('Expected count or sum of safe integers')
  }
  const sum = value.reduce((total, number) => total + BigInt(number), 0n)
  if (!Number.isSafeInteger(Number(sum))) throw new Error('Sum out of range')
  return Number(sum)
}

/** Resolves an observation reference and its optional path, column and aggregation. */
export function savedValue(operand: unknown, saved: ReadonlyMap<string, unknown>): unknown {
  if (!savedReference(operand)) return operand
  const { ref, path = [] } = operand
  if (typeof ref !== 'string' || !saved.has(ref))
    throw new Error(`Unknown observation reference: ${ref}`)
  const selected = valueAtPath(saved.get(ref), path, ref)
  const value = Object.hasOwn(operand, 'column')
    ? projectColumn(selected, operand.column)
    : selected
  return Object.hasOwn(operand, 'aggregate') ? aggregateValues(value, operand.aggregate) : value
}
