import { isDeepStrictEqual } from 'node:util'

import type {
  AssertionOutcome,
  ExperimentPlan,
  ExperimentResult,
} from '../../../contracts/planning.js'
import { savedReference } from '../../../contracts/saved-reference.js'
import { isRecord } from '../../../core/shared/assertions.js'
import { digest } from '../../../core/shared/hash.js'
import { canSaveObservation } from '../../../tools/browser-steps.js'
import { assertionComparator, liveReference, savedValue } from '../../../tools/browser-values.js'
import { checksBehavior, referenceSource } from '../../planning.js'

const interfaceActions = new Set([
  'snapshot',
  'formAudit',
  'inspect',
  'geometry',
  'select',
  'text',
  'controls',
  'cells',
  'wait',
])

/** Only the observed operand can establish which layer the assertion exercised. */
export function observedLayer(plan: ExperimentPlan, index: number) {
  const actual = plan.steps[index - 1]?.actual
  if (liveReference(actual)) return 'frontend'
  const source = referenceSource(plan, index, actual)
  if (!source || !canSaveObservation(source.action, source)) return undefined
  if (source.action === 'networkWait') {
    const path = savedReference(actual) && actual.path
    return Array.isArray(path) && path.length === 1 && path[0] === 'status' ? 'backend' : undefined
  }
  if (['api', 'database'].includes(source.action)) return 'backend'
  return interfaceActions.has(source.action) ? 'frontend' : undefined
}

function orderedObservations(result: ExperimentResult) {
  let previous = 0
  for (const { step } of result.observations ?? []) {
    if (step <= previous || (result.error && step >= result.error.step)) return false
    previous = step
  }
  return true
}

function capturesBefore(plan: ExperimentPlan, result: ExperimentResult, step: number) {
  const captures = new Map<string, unknown>()
  for (const observation of result.observations ?? []) {
    if (observation.step >= step) break
    const name = plan.steps[observation.step - 1]?.saveAs
    if (typeof name === 'string' && name === observation.saveAs)
      captures.set(name, observation.value)
  }
  return captures
}

function comparisonDetails(result: ExperimentResult, index: number, outcome: AssertionOutcome) {
  const details: unknown =
    outcome === 'passed'
      ? result.observations?.find(({ step }) => step === index)?.value
      : result.error
  return isRecord(details) && Object.hasOwn(details, 'actual') && Object.hasOwn(details, 'expected')
    ? details
    : undefined
}

function canCompareEmptyMember(plan: ExperimentPlan, result: ExperimentResult, index: number) {
  const step = plan.steps[index - 1]
  if (!step) return false
  if (liveReference(step.actual)) return step.actual.property === 'texts'
  if (!savedReference(step.actual)) return false
  try {
    const observed = savedValue(step.actual, capturesBefore(plan, result, index))
    return Array.isArray(observed)
  } catch {
    return false
  }
}

function validCaptures(plan: ExperimentPlan, index: number) {
  return plan.steps
    .slice(0, index)
    .every((step) => step.saveAs === undefined || canSaveObservation(step.action, step))
}

/** Require a product comparison against a literal expectation fixed in the plan. */
export function hasBehavioralComparison(
  plan: ExperimentPlan,
  result: ExperimentResult,
  index: number,
) {
  const step = plan.steps[index - 1]
  return (
    !!step &&
    checksBehavior(plan, index) &&
    !!assertionComparator(step.operator) &&
    !savedReference(step.expected) &&
    validCaptures(plan, index) &&
    (step.expected !== '' ||
      (step.operator !== 'contains' && step.operator !== 'notContains') ||
      canCompareEmptyMember(plan, result, index))
  )
}

function observedValueMatches(
  operand: unknown,
  observed: unknown,
  saved: ReadonlyMap<string, unknown>,
) {
  if (!liveReference(operand)) return isDeepStrictEqual(savedValue(operand, saved), observed)
  if (operand.property !== 'texts') return !Array.isArray(observed)
  return Array.isArray(observed) && observed.every((value: unknown) => typeof value === 'string')
}

function comparisonMatches(
  plan: ExperimentPlan,
  result: ExperimentResult,
  index: number,
  outcome: AssertionOutcome,
) {
  const step = plan.steps[index - 1]
  if (step?.action !== 'assert') return false
  const details = comparisonDetails(result, index, outcome)
  const compare = assertionComparator(step.operator)
  if (!details || !compare || step.operator !== details.operator) return false
  const { actual, expected } = step
  try {
    const saved = capturesBefore(plan, result, index)
    return (
      isDeepStrictEqual(savedValue(expected, saved), details.expected) &&
      observedValueMatches(actual, details.actual, saved) &&
      compare(details.actual, details.expected) === (outcome === 'passed')
    )
  } catch {
    return false
  }
}
function validFailure(
  plan: ExperimentPlan,
  result: ExperimentResult,
  failureKey: string | undefined,
) {
  const error = result.error
  return (
    error?.action === 'assert' &&
    digest(JSON.stringify([plan.steps.slice(0, error.step), error.actual, error.expected])) ===
      failureKey &&
    comparisonMatches(plan, result, error.step, 'failed')
  )
}

/** Require a recorded comparison that recomputes to the same outcome under the sealed plan. */
export function hasComparisonProof(
  { plan, result }: { plan: ExperimentPlan; result: ExperimentResult },
  step: number,
  outcome: AssertionOutcome,
  failureKey: string | undefined,
) {
  if (!orderedObservations(result)) return false
  if (result.status === 'failed') {
    return (
      validFailure(plan, result, failureKey) &&
      (outcome === 'failed'
        ? result.error?.step === step
        : comparisonMatches(plan, result, step, 'passed'))
    )
  }
  return (
    result.status === 'passed' &&
    !result.error &&
    outcome === 'passed' &&
    comparisonMatches(plan, result, step, 'passed')
  )
}
