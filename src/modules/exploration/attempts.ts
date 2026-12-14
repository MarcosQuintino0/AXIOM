import type { ExperimentPlan, ExperimentResult, RunRecord } from '../../contracts/planning.js'
import { digest } from '../../core/shared/hash.js'
import { canonical, type CompiledScenario, type ScenarioVariant } from '../exploration-spec.js'

/** Execution stages recorded by the campaign ledger. */
export type Phase = 'case' | 'control' | 'replay' | 'shrink' | 'confirm-shrink'

/** Links between a selected action and its evidence. */
export interface DecisionMetadata {
  evidence?: string | undefined
  novelty?: number | undefined
  focus?: string | undefined
  replayOf?: number | undefined
}

/** One ranked candidate for the next campaign execution. */
export interface ExplorationChoice extends DecisionMetadata {
  scenario: string
  phase: Phase
  variant: ScenarioVariant
  tier: number
  priority: number
  reason: string
  steps: number
  blocked: boolean
  count?: number
}

/** Fingerprints for grouped and exact failure comparison. */
export interface Failure {
  check: string
  operator: string | undefined
  signature: string
  evidence: string
}

/** The selected campaign action and its observed outcome. */
export interface ExplorationAttempt extends DecisionMetadata {
  number: number
  scenario: string
  phase: Phase
  variant: ScenarioVariant
  outcome: 'passed' | 'failed' | 'error' | 'interrupted' | 'pending'
  run?: string | undefined
  failure?: Failure
  passed?: string[]
  error?: string
}

/** Include only initial cases and declared controls in coverage. */
export const comparable = (attempt: ExplorationAttempt) =>
  ['case', 'control'].includes(attempt.phase)

/** Count a comparable sample only after a definitive outcome. */
export const tested = (attempt: ExplorationAttempt) =>
  comparable(attempt) && ['passed', 'failed'].includes(attempt.outcome)

function mismatch(actual: unknown, expected: unknown) {
  if (typeof actual === 'number' && typeof expected === 'number')
    return Math.sign(actual - expected)
  if (Array.isArray(actual) && Array.isArray(expected))
    return `array:${Math.sign(actual.length - expected.length)}`
  const type = (value: unknown) =>
    value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value
  return [type(actual), type(expected)]
}

function passedChecks(scenario: CompiledScenario, result: ExperimentResult) {
  return (
    result.observations?.flatMap(({ action, saveAs }) =>
      action === 'assert' && saveAs && scenario.checkIds.has(saveAs) ? [saveAs] : [],
    ) ?? []
  )
}

function incompleteReason(result: ExperimentResult) {
  if (result.status === 'failed') return 'Pré-condição do cenário não satisfeita'
  return result.error?.message ?? result.message ?? 'Execução incompleta'
}

/** Classify observed scenario checks and seal a comparable failure fingerprint. */
export function classify(
  scenario: CompiledScenario,
  plan: ExperimentPlan,
  result: ExperimentResult,
  run: RunRecord,
): Pick<ExplorationAttempt, 'outcome' | 'passed' | 'failure' | 'error'> {
  const passed = passedChecks(scenario, result)
  if (result.status === 'passed' && passed.length === scenario.checks.length)
    return { outcome: 'passed', passed }
  const failure = result.error
  const step = failure ? plan.steps[failure.step - 1] : undefined
  const id = step?.saveAs
  const unsettled = result.unsettledNetwork?.[0]
  if (unsettled) return { outcome: 'error', passed, error: unsettled.message }
  if (result.status !== 'failed' || !run.checked || !id || !failure || !scenario.checkIds.has(id)) {
    return { outcome: 'error', passed, error: incompleteReason(result) }
  }
  const { operator, actual, expected } = failure
  return {
    outcome: 'failed',
    passed,
    failure: {
      check: id,
      operator,
      signature: digest(JSON.stringify([id, operator, mismatch(actual, expected)])),
      evidence: digest(JSON.stringify(canonical([id, operator, actual, expected]))),
    },
  }
}

/** Test whether a replay reproduced the originally observed failure values. */
export function reproduced(attempts: ExplorationAttempt[], confirmation: ExplorationAttempt) {
  const prior = previousAttempt(attempts, confirmation.replayOf)
  return prior?.failure && prior.failure.evidence === confirmation.failure?.evidence
}

/** Resolve the one-based attempt number stored by a replay. */
export function previousAttempt(attempts: ExplorationAttempt[], number: number | undefined) {
  return number === undefined ? undefined : attempts[number - 1]
}

type Trigger = NonNullable<CompiledScenario['when']>

function matchesCheck(when: Trigger, attempt: ExplorationAttempt, attempts: ExplorationAttempt[]) {
  const original = previousAttempt(attempts, attempt.replayOf)
  return (
    !when.check || attempt.failure?.check === when.check || original?.failure?.check === when.check
  )
}

function inconclusive(attempts: ExplorationAttempt[], attempt: ExplorationAttempt) {
  return (
    (attempt.phase === 'replay' && !reproduced(attempts, attempt)) ||
    (attempt.phase === 'control' && attempt.outcome !== 'passed')
  )
}

function passedCase(when: Trigger, attempt: ExplorationAttempt) {
  return (
    attempt.phase === 'case' &&
    attempt.outcome === 'passed' &&
    (!when.check || attempt.passed?.includes(when.check))
  )
}

function matchesOutcome(
  when: Trigger,
  attempt: ExplorationAttempt,
  attempts: ExplorationAttempt[],
) {
  if (when.outcome === 'error')
    return comparable(attempt) && ['error', 'interrupted'].includes(attempt.outcome)
  if (when.outcome === 'passed') return passedCase(when, attempt)

  if (!matchesCheck(when, attempt, attempts)) return false
  if (when.outcome === 'reproduced')
    return attempt.phase === 'replay' && reproduced(attempts, attempt)
  if (when.outcome === 'inconclusive') {
    return inconclusive(attempts, attempt)
  }

  return attempt.phase === 'case' && attempt.outcome === 'failed'
}

/** Find the earliest observation that unlocks a dependent scenario. */
export function triggeredBy({ when }: CompiledScenario, attempts: ExplorationAttempt[]) {
  if (!when) return undefined

  return attempts.find(
    (attempt) => attempt.scenario === when.scenario && matchesOutcome(when, attempt, attempts),
  )
}
