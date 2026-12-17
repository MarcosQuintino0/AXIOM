import { isDeepStrictEqual } from 'node:util'

import {
  type AssertionOutcome,
  type ExperimentPlan,
  type ExperimentResult,
  isRecord,
  type Probe,
  type RiskCheck,
  type RiskEvidence,
  type RunRecord,
} from '../../contracts/planning.js'
import { verified } from '../../core/persistence/evidence.js'
import { requireThat as check } from '../../core/shared/assertions.js'
import { applyProbeResults } from '../flows.js'
import type { PlanningContext } from './types.js'

const hasText = (value: unknown): value is string => typeof value === 'string' && !!value.trim()

/** Resolve the last observation named by an operand before its assertion. */
export function referenceSource(plan: ExperimentPlan, index: number, value: unknown) {
  if (
    !isRecord(value) ||
    !hasText(value.ref) ||
    !Object.keys(value).every((field) => ['ref', 'path', 'column', 'aggregate'].includes(field)) ||
    (Object.hasOwn(value, 'path') &&
      (!Array.isArray(value.path) ||
        !value.path.every((part) => typeof part === 'string' || Number.isInteger(part))))
  )
    return undefined
  const source = plan.steps.slice(0, index - 1).findLast((step) => step?.saveAs === value.ref)
  return source?.action === 'assert' ? undefined : source
}

function hasDOMValue(actual: unknown) {
  return Boolean(
    isRecord(actual) &&
    actual.target &&
    Object.keys(actual).every((field) => ['target', 'property'].includes(field)),
  )
}

/** Identify assertion steps referencing a product observation. */
export function checksProduct(plan: ExperimentPlan, index: number) {
  const step = plan.steps[index - 1]
  if (
    step?.action !== 'assert' ||
    !hasText(step.operator) ||
    !Object.hasOwn(step, 'actual') ||
    !Object.hasOwn(step, 'expected')
  )
    return false
  return Boolean(
    hasDOMValue(step.actual) ||
    referenceSource(plan, index, step.actual) ||
    referenceSource(plan, index, step.expected),
  )
}

function onlyStatus(action: string, operand: unknown) {
  return (
    ['api', 'networkWait'].includes(action) &&
    isRecord(operand) &&
    Array.isArray(operand.path) &&
    operand.path.length === 1 &&
    operand.path[0] === 'status'
  )
}

// A specific client refusal can itself be the rule under test.
function checksRefusal(operator: unknown, other: unknown) {
  return (
    operator === 'equals' &&
    typeof other === 'number' &&
    Number.isInteger(other) &&
    other >= 400 &&
    other < 500
  )
}

/** Identify assertions that can distinguish product behavior. */
export function checksBehavior(plan: ExperimentPlan, index: number) {
  const step = plan.steps[index - 1]
  if (!step || !checksProduct(plan, index)) return false
  const { actual, expected, operator } = step
  if (isDeepStrictEqual(actual, expected)) return false
  if (hasDOMValue(actual)) return true
  for (const [operand, other] of [
    [actual, expected],
    [expected, actual],
  ]) {
    const source = referenceSource(plan, index, operand)
    if (!source) continue
    if (!onlyStatus(source.action, operand) || checksRefusal(operator, other)) return true
  }
  return false
}

/** Validate explicit links between risks and functional assertions. */
export function validateRiskChecks(
  plan: ExperimentPlan,
  risks: string[],
  probes: Probe[] | undefined,
): RiskCheck[] | undefined {
  if (plan.riskChecks === undefined) return undefined
  check(
    Array.isArray(plan.riskChecks) && plan.riskChecks.length <= plan.steps.length,
    'Vínculos em riskChecks inválidos',
  )
  const checkedSteps = new Set()
  const probedRisks = new Map((probes ?? []).map((probe) => [probe.step, probe.risk]))
  return plan.riskChecks.map((link) => {
    check(link && risks.includes(link.risk), 'Vincule riskChecks a um risco de run.risks')
    const { risk, step } = link
    check(
      Number.isSafeInteger(step) &&
        step > 0 &&
        step <= plan.steps.length &&
        checksBehavior(plan, step),
      'Vincule riskChecks ao passo de uma asserção funcional do produto',
    )
    check(
      !checkedSteps.has(step) && (!probedRisks.has(step) || probedRisks.get(step) === risk),
      'Vincule cada passo de riskChecks a um único risco, em acordo com probes',
    )
    checkedSteps.add(step)
    return { risk, step }
  })
}

/** Merge direct and flow-derived assertion links without changing precedence. */
export function explicitRiskLinks(run: RunRecord) {
  return [...(run.riskChecks ?? []), ...(run.probes ?? [])]
}

function reachedAssertions(result: ExperimentResult, run: RunRecord) {
  const errorStep = result.status === 'failed' ? result.error?.step : undefined
  const outcomes = new Map<number, AssertionOutcome>(
    (result.observations ?? [])
      .filter(
        (observation) =>
          observation.action === 'assert' &&
          (errorStep === undefined || observation.step < errorStep),
      )
      .map((observation) => [observation.step, 'passed']),
  )
  if (run.failureKey && result.status === 'failed' && result.error?.action === 'assert')
    outcomes.set(result.error.step, 'failed')
  return outcomes
}

/** Credit only functional assertions reached in a valid execution. */
export function collectRiskEvidence(
  plan: ExperimentPlan,
  result: ExperimentResult,
  run: RunRecord,
): RiskEvidence[] {
  if (
    run.incompleteNetwork ||
    result.unsettledNetwork?.length ||
    !['passed', 'failed'].includes(result.status)
  )
    return []
  const links = explicitRiskLinks(run)
  const declared = new Map(links.map(({ step, risk }) => [step, risk]))
  const soleRisk =
    !links.length && !run.riskChecks && run.risks?.length === 1 ? run.risks[0] : undefined
  const outcomes = reachedAssertions(result, run)
  return [...outcomes].flatMap(([step, outcome]) => {
    const risk = declared.get(step) ?? soleRisk
    if (!risk || !checksBehavior(plan, step)) return []
    return [
      { risk, step, outcome, ...(outcome === 'failed' ? { failureKey: run.failureKey } : {}) },
    ]
  })
}

/** Restore evidence for older sessions from sealed artifacts without changing them. */
export function reviewRiskRuns({ state, dir }: PlanningContext): RunRecord[] {
  return state.runs.map((run: RunRecord) => {
    if (
      run.riskEvidence ||
      !dir ||
      !run.planHash ||
      !run.resultHash ||
      !run.risks?.length ||
      (run.risks.length > 1 && !explicitRiskLinks(run).length)
    )
      return run
    const plan = verified(dir, run, 'plan')
    const result = verified(dir, run, 'result')
    const riskEvidence = collectRiskEvidence(plan, result, run)
    const probes = run.probes?.map((probe) => ({ ...probe }))
    applyProbeResults(probes, result, riskEvidence)
    return { ...run, ...(probes ? { probes } : {}), riskEvidence }
  })
}
