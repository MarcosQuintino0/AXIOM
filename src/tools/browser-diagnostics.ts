import { isDeepStrictEqual } from 'node:util'

import {
  assertionComparator,
  isObjectLike,
  liveReference,
  savedReference,
  savedValue,
} from './browser-values.js'

interface DiagnosticPlan {
  steps: readonly unknown[]
}

interface DiagnosticExperiment {
  status: string
  error?: { step: number; action: string } | undefined
  observations?: readonly unknown[] | undefined
  unsettledNetwork?: readonly unknown[] | undefined
}

interface SavedObservation {
  step: number
  saveAs: string
  action: unknown
  value: unknown
}

interface StatusSource {
  step: number
  status: number
}

export interface StatusHint {
  step: number
  source: number
  actual: number
  expected: number
}

export interface PendingAssertion {
  step: number
  operator: string
  pass: boolean
  refs: string[]
}

function recordedObservation(
  plan: DiagnosticPlan,
  input: unknown,
  stop: number,
): SavedObservation | undefined {
  if (
    !isObjectLike(input) ||
    typeof input.step !== 'number' ||
    typeof input.saveAs !== 'string' ||
    !input.saveAs
  )
    return undefined
  const { step, saveAs, action, value } = input
  const original = plan.steps[step - 1]
  if (
    step >= stop ||
    !isObjectLike(original) ||
    original.saveAs !== saveAs ||
    action !== original.action
  )
    return undefined
  return { step, saveAs, action, value }
}

function collectSaved<T>(
  plan: DiagnosticPlan,
  result: DiagnosticExperiment,
  stop: number,
  project: (observation: SavedObservation) => T | undefined,
): Map<string, T> | undefined {
  const saved = new Map<string, T>()
  for (const input of result.observations ?? []) {
    const observation = recordedObservation(plan, input, stop)
    if (!observation) continue
    const value = project(observation)
    if (value === undefined) continue
    if (saved.has(observation.saveAs)) return undefined
    saved.set(observation.saveAs, value)
  }
  return saved
}

function readStatus({ step, action, value }: SavedObservation): StatusSource | undefined {
  if (
    action !== 'api' ||
    !isObjectLike(value) ||
    typeof value.status !== 'number' ||
    !Number.isInteger(value.status)
  )
    return undefined
  return { step, status: value.status }
}

function interruptedStep(plan: DiagnosticPlan, result: DiagnosticExperiment): number | undefined {
  const { error } = result
  if (result.status !== 'error' || !error || result.unsettledNetwork?.length) return undefined
  const stop = error.step
  if (!Number.isInteger(stop) || stop < 1) return undefined
  const failedStep = plan.steps[stop - 1]
  if (!isObjectLike(failedStep) || failedStep.action !== error.action) return undefined
  return stop
}

function statusReference(operand: unknown): string | undefined {
  if (
    !savedReference(operand) ||
    typeof operand.ref !== 'string' ||
    Object.hasOwn(operand, 'column') ||
    Object.hasOwn(operand, 'aggregate') ||
    !isDeepStrictEqual(operand.path, ['status'])
  )
    return undefined
  return operand.ref
}

function checkStatus(
  item: Record<PropertyKey, unknown>,
  index: number,
  requests: ReadonlyMap<string, StatusSource>,
): StatusHint | undefined {
  if (
    item.action !== 'assert' ||
    item.operator !== 'equals' ||
    Object.hasOwn(item, 'eventuallyMs') ||
    typeof item.expected !== 'number' ||
    !Number.isInteger(item.expected)
  )
    return undefined
  const ref = statusReference(item.actual)
  const source = ref === undefined ? undefined : requests.get(ref)
  if (!source || source.status === item.expected) return undefined
  return {
    step: index + 1,
    source: source.step,
    actual: source.status,
    expected: item.expected,
  }
}

/** Finds a previously captured HTTP status that an interruption prevented the plan from checking. */
export function interruptedChecks(plan: DiagnosticPlan, result: DiagnosticExperiment) {
  const stop = interruptedStep(plan, result)
  if (stop === undefined) return []
  const requests = collectSaved(plan, result, stop, readStatus)
  if (!requests) return []

  const hints: StatusHint[] = []
  for (let index = stop; index < plan.steps.length; index++) {
    const item = plan.steps[index]
    if (!isObjectLike(item)) continue
    if (typeof item.saveAs === 'string' && item.saveAs) requests.delete(item.saveAs)
    const hint = checkStatus(item, index, requests)
    if (hint) hints.push(hint)
  }
  return hints
}

function evaluatePending(
  item: Record<PropertyKey, unknown>,
  index: number,
  saved: ReadonlyMap<string, unknown>,
): PendingAssertion | undefined {
  if (typeof item.operator !== 'string') return undefined
  const compare = assertionComparator(item.operator)
  if (
    !compare ||
    !Object.hasOwn(item, 'actual') ||
    !Object.hasOwn(item, 'expected') ||
    Object.hasOwn(item, 'eventuallyMs') ||
    liveReference(item.actual) ||
    item.saveAs
  )
    return undefined
  try {
    const actual = savedValue(item.actual, saved)
    const expected = savedValue(item.expected, saved)
    if (actual === item.actual && expected === item.expected) return undefined
    const refs = [item.actual, item.expected].flatMap((operand) =>
      savedReference(operand) && typeof operand.ref === 'string' && saved.has(operand.ref)
        ? [operand.ref]
        : [],
    )
    return { step: index + 1, operator: item.operator, pass: compare(actual, expected), refs }
  } catch {
    // Missing or non-comparable data stays pending.
    return undefined
  }
}

/** Re-evaluates pending assertions that depend only on previously captured observations. */
export function inspectPending(plan: DiagnosticPlan, result: DiagnosticExperiment) {
  const error = result.error
  if (result.status !== 'failed' || error?.action !== 'assert' || result.unsettledNetwork?.length)
    return []
  const saved = collectSaved(plan, result, error.step, ({ action, value }) =>
    action === 'assert' ? undefined : value,
  )
  if (!saved) return []

  const rows: PendingAssertion[] = []
  for (let index = error.step; index < plan.steps.length; index++) {
    const item = plan.steps[index]
    if (!isObjectLike(item) || item.action !== 'assert') break
    const assessment = evaluatePending(item, index, saved)
    if (assessment) rows.push(assessment)
  }
  return rows
}
