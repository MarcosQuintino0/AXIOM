import type {
  BudgetRemaining,
  ExperimentPlan,
  OmittedRisks,
  RunRecord,
  UsageSample,
} from '../contracts/planning.js'
import { verified } from '../core/persistence/evidence.js'
import { policy } from '../core/policy.js'
import { usageTotals, validSessionTime } from '../core/session/usage.js'
import { requireThat as check } from '../core/shared/assertions.js'
import { now } from '../core/shared/clock.js'
import type { RunContext, RunState } from '../core/types.js'
import { flowReview, journey } from './flows.js'
import { assignLanes, pendingRisks, summarizeRisks } from './planning/allocation.js'
import { addRisk, seedRisks } from './planning/register.js'
import { reviewRiskRuns } from './planning/risk-evidence.js'
import type { PlanningContext, PlanningInput } from './planning/types.js'
import { declareOperations, portfolio } from './portfolio.js'

export { verified } from '../core/persistence/evidence.js'
export {
  checksBehavior,
  checksProduct,
  collectRiskEvidence,
  referenceSource,
  validateRiskChecks,
} from './planning/risk-evidence.js'

/** Record an investigator's cumulative token usage in the session ledger. */
export function account({ state }: Pick<RunContext, 'state'>, sample: UsageSample) {
  const { agent, input, cached = 0, output } = sample
  check(/^[a-z0-9_-]{1,48}$/i.test(agent) && typeof agent === 'string', 'Agente inválido')
  check(
    [input, cached, output].every((n) => Number.isSafeInteger(n) && n >= 0) && cached <= input,
    'Uso inválido',
  )
  const prev = state.usage?.find((entry) => entry.agent === agent)
  check(
    !prev ||
      (input >= prev.input &&
        output >= prev.output &&
        cached >= prev.cached &&
        input - cached >= prev.input - prev.cached),
    'Amostra anterior ao acumulado',
  )
  const usage = { agent, input, cached, output, at: now() }
  const next = [...(state.usage ?? []).filter((entry) => entry.agent !== agent), usage]
  usageTotals(next)
  state.usage = next
  return usage
}

/** Include both direct and comparison executions in budget calculations. */
export function allRuns(state: RunState): RunRecord[] {
  const comparisons: { runs?: RunRecord[] }[] = state.comparisons ?? []
  return [...state.runs, ...comparisons.flatMap((c) => c.runs ?? [])]
}

/** Calculate the unspent shared session budget. */
export function remaining(ctx: PlanningContext): BudgetRemaining {
  const { mission, state } = ctx,
    limits = policy(mission),
    usage = state.usage ?? []
  const { total, cached } = usageTotals(usage)
  check(validSessionTime(state.opened), 'Invalid session opened')
  const { maxTokens: max, reserveTokens = 0 } = limits
  const runs = allRuns(state)
  const result = {
    runs: limits.maxRuns - runs.length,
    steps: limits.maxSteps - runs.reduce((total, run) => total + run.steps, 0),
    seconds: Math.max(
      0,
      Math.ceil((Date.parse(state.opened) + 60000 * limits.maxMinutes - Date.now()) / 1000),
    ),
    tokens: max === undefined ? null : Math.max(0, max - total - reserveTokens),
    ...(reserveTokens ? { reserveTokens, awaitingUsage: !usage.length } : {}),
    usage: usage.length ? { total, cached, uncachedAndOutput: total - cached } : null,
  }
  return {
    ...result,
    stop: Boolean(
      state.closed ||
      result.runs <= 0 ||
      result.steps <= 0 ||
      !result.seconds ||
      result.tokens === 0 ||
      result.awaitingUsage,
    ),
  }
}

/** Register and prioritize declared or inferred investigation risks. */
export function plan(ctx: PlanningContext, input: PlanningInput) {
  const { state } = ctx
  check(!state.closed, 'Sessão encerrada')
  const existing = [...(state.candidates ?? [])]
  let omitted: OmittedRisks | undefined
  if (input.auto !== false && !existing.length) omitted = seedRisks(ctx, existing)
  check(Array.isArray(input.risks ?? []), 'risks deve ser uma lista')
  for (const risk of input.risks ?? []) addRisk(existing, { ...risk, origin: 'investigator' })
  check(
    existing.length,
    omitted?.oversized
      ? 'Sugestões excederam o limite de texto. Revise as fontes e registre um risco resumido.'
      : 'Registre ao menos um risco justificado',
  )
  declareOperations(ctx, input.operations)
  if (omitted) state.omitted = omitted
  state.candidates = existing
  return schedule(ctx)
}

function reviewFlows(
  { dir, state, mission }: PlanningContext,
  runs: RunRecord[],
  diverged: Set<string>,
  left: BudgetRemaining,
) {
  const flowView = flowReview(
    { ...state, runs },
    left.stop,
    diverged,
    dir ? (run) => verified(dir, run, 'plan') : undefined,
  )
  const route =
    flowView && !left.stop && left.runs >= 2 && left.steps >= 6 && mission.mode !== 'ticket'
      ? journey(flowView)
      : undefined
  return flowView && { ...flowView, ...(route ? { journey: route } : {}) }
}

/** Summarize risk evidence and allocate remaining investigation work. */
export function schedule(ctx: PlanningContext) {
  const { state, mission } = ctx
  const left = remaining(ctx)
  const runs = reviewRiskRuns(ctx)
  const { cases, diverged } = summarizeRisks(state.candidates ?? [], runs)
  const pending = pendingRisks(cases)
  const lanes = assignLanes(pending, left, mission.budget?.maxAgents ?? 1)
  const next = left.stop ? null : (pending[0] ?? null)
  const flows = reviewFlows(ctx, runs, diverged, left)
  const coverage = portfolio(ctx, left)
  return {
    left,
    next,
    lanes,
    cases,
    omitted: state.omitted,
    unassigned: state.runs.filter((run) => !run.risks?.length).map((run) => run.id),
    ...(coverage ? { portfolio: coverage } : {}),
    ...(flows ? { flows } : {}),
  }
}

/** Check the requested risks against the current session plan and budget. */
export function validatePlan(
  ctx: PlanningContext,
  plan: Pick<ExperimentPlan, 'risks' | 'hypothesis'>,
) {
  const { state } = ctx
  check(!remaining(ctx).stop, 'Sessão fechada ou orçamento esgotado')
  const risks = plan.risks ?? []
  check(
    Array.isArray(risks) && risks.every((id) => state.candidates?.some((c) => c.id === id)),
    'Risco desconhecido',
  )
  if (risks.length) check(plan.hypothesis?.trim(), 'Informe hipótese para verificar risco')
  return [...new Set(risks)]
}
