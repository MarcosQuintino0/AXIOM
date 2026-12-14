import { isDeepStrictEqual } from 'node:util'
import {
  assertionComparator,
  isRecord,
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

/** Finds a previously captured HTTP status that an interruption prevented the plan from checking. */
export function interruptedChecks(plan: DiagnosticPlan, result: DiagnosticExperiment) {
  const error = result.error
  const stop = error?.step
  if (
    result.status !== 'error' ||
    !error ||
    stop === undefined ||
    !Number.isInteger(stop) ||
    stop < 1 ||
    result.unsettledNetwork?.length
  )
    return []
  const failedStep = plan.steps[stop - 1]
  if (!isRecord(failedStep) || failedStep.action !== error.action) return []

  const requests = new Map<string, { step: number; status: number }>()
  for (const observation of result.observations ?? []) {
    if (
      !isRecord(observation) ||
      typeof observation.step !== 'number' ||
      typeof observation.saveAs !== 'string' ||
      !observation.saveAs
    )
      continue
    const { step, saveAs, action, value } = observation
    const plannedStep = plan.steps[step - 1]
    if (
      step >= stop ||
      action !== 'api' ||
      !isRecord(plannedStep) ||
      plannedStep.action !== 'api' ||
      plannedStep.saveAs !== saveAs ||
      !isRecord(value) ||
      typeof value.status !== 'number' ||
      !Number.isInteger(value.status)
    )
      continue
    if (requests.has(saveAs)) return []
    requests.set(saveAs, { step, status: value.status })
  }

  const hints: { step: number; source: number; actual: number; expected: number }[] = []
  for (let index = stop; index < plan.steps.length; index++) {
    const item = plan.steps[index]
    if (!isRecord(item)) continue
    if (typeof item.saveAs === 'string' && item.saveAs) requests.delete(item.saveAs)
    if (
      item.action !== 'assert' ||
      item.operator !== 'equals' ||
      Object.hasOwn(item, 'eventuallyMs') ||
      !savedReference(item.actual) ||
      typeof item.actual.ref !== 'string' ||
      Object.hasOwn(item.actual, 'column') ||
      Object.hasOwn(item.actual, 'aggregate') ||
      typeof item.expected !== 'number' ||
      !Number.isInteger(item.expected) ||
      !isDeepStrictEqual(item.actual.path, ['status'])
    )
      continue
    const source = requests.get(item.actual.ref)
    if (source && source.status !== item.expected) {
      hints.push({
        step: index + 1,
        source: source.step,
        actual: source.status,
        expected: item.expected,
      })
    }
  }
  return hints
}

/** Re-evaluates pending assertions that depend only on previously captured observations. */
export function inspectPending(plan: DiagnosticPlan, result: DiagnosticExperiment) {
  const error = result.error
  if (result.status !== 'failed' || error?.action !== 'assert' || result.unsettledNetwork?.length)
    return []
  const saved = new Map<string, unknown>()
  for (const observation of result.observations ?? []) {
    if (
      !isRecord(observation) ||
      typeof observation.step !== 'number' ||
      typeof observation.saveAs !== 'string' ||
      !observation.saveAs
    )
      continue
    const { step, saveAs, action, value } = observation
    const original = plan.steps[step - 1]
    if (
      step >= error.step ||
      !isRecord(original) ||
      original.saveAs !== saveAs ||
      action !== original.action ||
      action === 'assert' ||
      value === undefined
    )
      continue
    if (saved.has(saveAs)) return []
    saved.set(saveAs, value)
  }

  const rows: { step: number; operator: string; pass: boolean; refs: string[] }[] = []
  for (let index = error.step; index < plan.steps.length; index++) {
    const item = plan.steps[index]
    if (!isRecord(item) || item.action !== 'assert') break
    if (typeof item.operator !== 'string') continue
    const compare = assertionComparator(item.operator)
    if (
      !compare ||
      !Object.hasOwn(item, 'actual') ||
      !Object.hasOwn(item, 'expected') ||
      Object.hasOwn(item, 'eventuallyMs') ||
      liveReference(item.actual) ||
      item.saveAs
    )
      continue
    try {
      const actual = savedValue(item.actual, saved)
      const expected = savedValue(item.expected, saved)
      if (actual === item.actual && expected === item.expected) continue
      const refs = [item.actual, item.expected].flatMap((operand) =>
        savedReference(operand) && typeof operand.ref === 'string' && saved.has(operand.ref)
          ? [operand.ref]
          : [],
      )
      rows.push({ step: index + 1, operator: item.operator, pass: compare(actual, expected), refs })
    } catch {
      // Missing or non-comparable data stays pending.
    }
  }
  return rows
}
