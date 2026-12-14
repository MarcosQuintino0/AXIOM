import type { PropertyPath } from '../../contracts/planning.js'
import { requireThat as check } from '../../core/shared/assertions.js'
import { isObjectLike } from '../../tools/browser-values.js'
import type { ComparisonExecution, ComparisonRunResult } from '../compare-records.js'
import type { ComparisonPoint } from './assessment.js'

export const missing = Symbol('missing')

function sameRoute(value: unknown, origin: string | undefined) {
  check(typeof value === 'string', 'URL ausente na evidência')
  const url = new URL(value)
  if (url.origin !== origin) return value
  return url.pathname + url.search + url.hash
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

/** Sort canonicalized values while keeping duplicate observations. */
export function unordered(list: unknown) {
  check(Array.isArray(list), 'A comparação sem ordem exige listas')
  return list.map(canonical).sort((a, b) => {
    const first = JSON.stringify(a),
      second = JSON.stringify(b)
    return first < second ? -1 : first > second ? 1 : 0
  })
}

/** Projects a value by its recorded path, distinguishing absence from a null value. */
export function project(value: unknown, path: PropertyPath = []): unknown {
  for (const key of path) {
    if (!isObjectLike(value) || !Object.hasOwn(value, key)) return missing
    value = value[key]
  }
  return value
}

function failedAssertion(
  result: ComparisonRunResult,
  at: ComparisonPoint,
  targetStep: number | undefined,
) {
  const error = result.error
  if (
    typeof at === 'number' &&
    Number.isInteger(at) &&
    result.status === 'failed' &&
    error &&
    error.step === targetStep &&
    error.action === 'assert' &&
    ['actual', 'expected', 'operator'].every((key) => Object.hasOwn(error, key))
  ) {
    const { actual, expected, operator } = error
    return { actual, expected, operator, passed: false }
  }
  return missing
}

function completeControls(value: Record<string, unknown>) {
  if (
    typeof value.count === 'number' &&
    Array.isArray(value.controls) &&
    value.count > value.controls.length
  )
    return missing
  return value
}

function snapshot(value: unknown, origin: string | undefined) {
  if (!isObjectLike(value) || value.truncated) return missing
  return { ...value, url: sameRoute(value.url, origin) }
}

function normalizedValue(action: string, value: unknown, origin: string | undefined) {
  if (action === 'assert') return { ...(isObjectLike(value) ? value : {}), passed: true }
  switch (action) {
    case 'snapshot':
      return snapshot(value, origin)
    case 'networkWait':
      return isObjectLike(value) ? { ...value, url: sameRoute(value.url, origin) } : missing
    case 'database':
      return !isObjectLike(value) || value.hasMore
        ? missing
        : { ...value, rows: unordered(value.rows) }
    case 'controls':
      return isObjectLike(value) ? completeControls(value) : missing
    case 'download':
      return isObjectLike(value)
        ? Object.fromEntries(Object.entries(value).filter(([key]) => key !== 'artifact'))
        : missing
    default:
      return value
  }
}

/** Read a complete observation or an explicit failure at its original plan position. */
export function observed(execution: ComparisonExecution, at: ComparisonPoint): unknown {
  const { result, indexes, origin, layoutStep } = execution
  if (!result || !['passed', 'failed'].includes(result.status)) return missing
  if (at === 'accessibility') {
    if (result.status !== 'passed') return missing
  }
  if (at === 'duration') return result.status === 'passed' ? result.durationMs : missing
  const targetStep = typeof at === 'number' ? indexes[at - 1] : layoutStep
  const seen =
    at === 'accessibility'
      ? { action: 'snapshot', value: result.finalSnapshot }
      : result.observations?.find((row) => row.step === targetStep)
  if (!seen) return failedAssertion(result, at, targetStep)
  if (!Object.hasOwn(seen, 'value')) return missing
  return normalizedValue(seen.action, seen.value, origin)
}
