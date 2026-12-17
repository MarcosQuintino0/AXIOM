import { isDeepStrictEqual } from 'node:util'

import {
  type ExperimentStep,
  isRecord as record,
  type Observation,
  type PropertyPath,
} from '../../contracts/planning.js'
import type { SourceValue } from './types.js'

function pathSegment(value: unknown): value is string | number {
  return typeof value === 'string' || (typeof value === 'number' && Number.isInteger(value))
}

/** Distinguish an absent property from an observed null, including array indices. */
export function resolvePath(source: Observation, segments: unknown[]): SourceValue | undefined {
  let value = source.value
  const parts: PropertyPath = []
  for (const part of segments) {
    if (!pathSegment(part) || !value || typeof value !== 'object' || !Object.hasOwn(value, part))
      return undefined
    const descriptor = Object.getOwnPropertyDescriptor(value, part)
    value = descriptor?.value
    parts.push(part)
  }
  return { source, path: parts, value }
}

function sourceValue(
  operand: unknown,
  captured: Map<string, Observation>,
): SourceValue | undefined {
  if (
    !record(operand) ||
    typeof operand.ref !== 'string' ||
    !Object.hasOwn(operand, 'ref') ||
    !Object.keys(operand).every((key) => ['ref', 'path'].includes(key))
  )
    return undefined
  const source = captured.get(operand.ref)
  const path = operand.path ?? []
  if (!source || !Array.isArray(path)) return undefined
  return resolvePath(source, path)
}

function verifiesValue(evidence: SourceValue, other: unknown, operator: unknown) {
  if (
    evidence.source.action !== 'api' ||
    evidence.path.length !== 1 ||
    evidence.path[0] !== 'status'
  )
    return true
  // A successful HTTP exchange establishes reachability. A documented client refusal can establish behavior.
  const clientRefusal = (status: unknown) =>
    typeof status === 'number' && Number.isInteger(status) && status >= 400 && status < 500
  return operator === 'equals' && clientRefusal(evidence.value) && clientRefusal(other)
}

function currentTarget(actual: unknown) {
  return record(actual) && Object.keys(actual).every((key) => ['target', 'property'].includes(key))
    ? actual.target
    : undefined
}

function matchesActual(
  source: SourceValue | undefined,
  target: unknown,
  actual: unknown,
  observed: unknown,
) {
  if (source) return isDeepStrictEqual(source.value, observed)
  return Boolean(target) || isDeepStrictEqual(actual, observed)
}

function assertionData(step: ExperimentStep, data: unknown): data is Record<string, unknown> {
  return (
    record(data) &&
    data.operator === step.operator &&
    Object.hasOwn(data, 'actual') &&
    Object.hasOwn(data, 'expected')
  )
}

export interface MatchedAssertion {
  sources: (SourceValue | undefined)[]
  matched: number[]
  liveTarget: unknown
}

/** Require matching captured values before linking an assertion to an operation. */
export function matchAssertion(
  step: ExperimentStep,
  data: unknown,
  captured: Map<string, Observation>,
): MatchedAssertion | undefined {
  if (!assertionData(step, data) || isDeepStrictEqual(step.actual, step.expected)) return undefined
  const sources = [sourceValue(step.actual, captured), sourceValue(step.expected, captured)]
  const liveTarget = currentTarget(step.actual)
  if (!matchesActual(sources[0], liveTarget, step.actual, data.actual)) return undefined
  if (!isDeepStrictEqual(sources[1] ? sources[1].value : step.expected, data.expected))
    return undefined
  const matched = sources.flatMap((source, side) =>
    source && verifiesValue(source, side === 0 ? data.expected : data.actual, step.operator)
      ? [source.source.step]
      : [],
  )
  return { sources, matched, liveTarget }
}
