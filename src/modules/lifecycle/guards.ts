import { isDeepStrictEqual } from 'node:util'

import type { ExperimentStepInput } from '../../contracts/experiment-input.js'
import type { ExperimentPlan, ExperimentResult } from '../../contracts/planning.js'
import { isRecord } from '../../core/shared/assertions.js'
import { checksBehavior } from '../planning/risk-evidence.js'
import { comparisonSource } from './evidence.js'
import { documentDistance, repeatComparisons } from './guard-context.js'

/** The sealed verification run and the one-based step of its failed central assertion. */
export interface SealedVerification {
  plan: ExperimentPlan
  result: ExperimentResult
  central: number
}

/** A guard of the sealed verification and the regression step that observes it again. */
export interface GuardMatch {
  original: number
  regression: number
}

/** Whether a regression keeps every behavioral guard; `missing` lists original steps. */
export type GuardCoverage =
  { preserved: true; guards: GuardMatch[] } | { preserved: false; missing: number[] }

interface Candidate {
  step: number
  source: ReturnType<typeof comparisonSource>
}

function heldInRun(result: ExperimentResult, step: number): boolean {
  return (
    result.observations?.some((entry) => entry.step === step && entry.action === 'assert') ?? false
  )
}

/**
 * List the one-based steps of the behavioral assertions that held before the central failure.
 *
 * A guard is chosen by semantic evidence only: the step is an assertion that observes product
 * behavior (see `checksBehavior`) and the sealed result recorded it as reached and passed.
 * Waits, actions, literal-only comparisons and transport-status checks are not guards.
 */
export function verificationGuards({ plan, result, central }: SealedVerification): number[] {
  const guards: number[] = []
  for (let step = 1; step < central; step++)
    if (checksBehavior(plan, step) && heldInRun(result, step)) guards.push(step)
  return guards
}

function hasProducer(steps: readonly ExperimentStepInput[], step: number, operand: unknown) {
  if (!isRecord(operand) || typeof operand.ref !== 'string') return true
  return steps.slice(0, step - 1).some((item) => item.saveAs === operand.ref)
}

function regressionAssertions(steps: readonly ExperimentStepInput[], central: number): Candidate[] {
  const candidates: Candidate[] = []
  for (let step = 1; step < central; step++) {
    const item = steps[step - 1]
    if (
      item?.action === 'assert' &&
      hasProducer(steps, step, item.actual) &&
      hasProducer(steps, step, item.expected)
    )
      candidates.push({ step, source: comparisonSource(steps, step) })
  }
  return candidates
}

/**
 * Check that the regression repeats each sealed guard, in the original order, before its central
 * assertion (the last step by default).
 *
 * Guards are compared by operator, operands and the action that produced any referenced
 * observation, so a renamed `saveAs` still matches while another source does not. Extra
 * preparation can precede the verification. Each original occurrence
 * consumes its own regression assertion, so a guard repeated around a navigation must also be
 * repeated in the regression.
 */
export function guardCoverage(
  sealed: SealedVerification,
  steps: readonly ExperimentStepInput[],
  central = steps.length,
): GuardCoverage {
  return matchGuards(sealed, steps, central, true)
}

function matchGuards(
  sealed: SealedVerification,
  steps: readonly ExperimentStepInput[],
  central: number,
  sameDocument: boolean,
): GuardCoverage {
  const candidates = regressionAssertions(steps, central)
  const guards: GuardMatch[] = []
  const missing: number[] = []
  let next = 0
  for (const original of verificationGuards(sealed)) {
    const source = comparisonSource(sealed.plan.steps, original)
    const distance = documentDistance(sealed.plan.steps, original, sealed.central)
    const found = candidates.findIndex(
      (candidate, index) =>
        index >= next &&
        isDeepStrictEqual(candidate.source, source) &&
        (!sameDocument || distance === documentDistance(steps, candidate.step, central)),
    )
    const match = candidates[found]
    if (!match) {
      missing.push(original)
      continue
    }
    guards.push({ original, regression: match.step })
    next = found + 1
  }
  return missing.length ? { preserved: false, missing } : { preserved: true, guards }
}

/** Recheck reviewed DOM guards after a reload, without repeating any setup action. */
export function refreshGuards(sealed: SealedVerification, steps: readonly ExperimentStepInput[]) {
  if (guardCoverage(sealed, steps).preserved) return steps
  const matches = matchGuards(sealed, steps, steps.length, false)
  if (!matches.preserved) return steps
  const stale = matches.guards.filter(
    ({ original, regression }) =>
      documentDistance(sealed.plan.steps, original, sealed.central) === 0 &&
      steps.slice(regression).some((step) => step.action === 'reload') &&
      !steps
        .slice(regression)
        .some((step) => ['navigate', 'session'].includes(String(step.action))),
  )
  const refreshed = repeatComparisons(
    steps,
    stale.map((g) => g.regression),
  )
  return guardCoverage(sealed, refreshed).preserved ? refreshed : steps
}
