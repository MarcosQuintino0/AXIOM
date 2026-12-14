import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { digest, requireThat as check, now } from '../core/store.js'
import type { JsonObject, RunContext, RunState } from '../core/types.js'
import {
  isPriority,
  isRecord,
  type AssertionOutcome,
  type BudgetRemaining,
  type ExperimentPlan,
  type ExperimentResult,
  type OmittedRisks,
  type Probe,
  type RiskCheck,
  type RiskEvidence,
  type RunRecord,
  type UsageSample,
} from './planning-types.js'

type PlanningContext = Omit<Pick<RunContext, 'state' | 'mission' | 'dir'>, 'dir'> & { dir?: string }
interface RiskInput {
  title?: unknown
  reason?: unknown
  priority?: unknown
  area?: unknown
  source?: unknown
  after?: string[]
  origin?: string
  flow?: unknown
}
interface PlanningInput {
  auto?: boolean
  risks?: RiskInput[]
  operations?: unknown
}
import { safeLabel } from '../context/safety.js'
import { policy } from '../core/policy.js'
import { applyProbeResults, flowReview, journey, normalizeFlow } from './flows.js'
import { declareOperations, portfolio } from './portfolio.js'

const score = { high: 3, medium: 2, low: 1 }
const clean = (v: unknown) => safeLabel(v, 400).trim()
const key = (s: string) => s.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim()

const hasText = (value: unknown): value is string => typeof value === 'string' && !!value.trim()

function referenceSource(plan: ExperimentPlan, index: number, value: unknown) {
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
    const statusOnly =
      ['api', 'networkWait'].includes(source.action) &&
      isRecord(operand) &&
      Array.isArray(operand.path) &&
      operand.path.length === 1 &&
      operand.path[0] === 'status'
    // A specific client refusal can itself be the rule under test.
    if (
      !statusOnly ||
      (operator === 'equals' &&
        typeof other === 'number' &&
        Number.isInteger(other) &&
        other >= 400 &&
        other < 500)
    )
      return true
  }
  return false
}

/** Verify a sealed plan or result before reading it. */
export function verified(dir: string, run: RunRecord | JsonObject, type: 'plan'): ExperimentPlan
export function verified(dir: string, run: RunRecord | JsonObject, type: 'result'): ExperimentResult
export function verified<T = JsonObject>(
  dir: string,
  run: RunRecord | JsonObject,
  type: 'plan' | 'result',
): T
export function verified(
  dir: string,
  run: RunRecord | JsonObject,
  type: 'plan' | 'result',
): unknown {
  const bytes = readFileSync(join(dir, run.id, type + '.json'))
  check(
    digest(bytes) === (type === 'plan' ? run.planHash : run.resultHash),
    'Evidência alterada: ' + run.id,
  )
  return JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, ''))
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

function explicitRiskLinks(run: RunRecord) {
  return [...(run.riskChecks ?? []), ...(run.probes ?? [])]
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
  return [...outcomes].flatMap(([step, outcome]) => {
    const risk = declared.get(step) ?? soleRisk
    if (!risk || !checksBehavior(plan, step)) return []
    return [
      { risk, step, outcome, ...(outcome === 'failed' ? { failureKey: run.failureKey } : {}) },
    ]
  })
}

function reviewRiskRuns({ state, dir }: PlanningContext): RunRecord[] {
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
    // Lift risk evidence for older sessions from the sealed artifacts without rewriting them.
    const plan = verified(dir, run, 'plan')
    const result = verified(dir, run, 'result')
    const riskEvidence = collectRiskEvidence(plan, result, run)
    const probes = run.probes?.map((probe) => ({ ...probe }))
    applyProbeResults(probes, result, riskEvidence)
    return { ...run, ...(probes ? { probes } : {}), riskEvidence }
  })
}

/** Record an investigator's cumulative token usage in the session ledger. */
export function account({ state: s }: Pick<RunContext, 'state'>, sample: UsageSample) {
  const { agent, input, cached = 0, output } = sample
  check(/^[a-z0-9_-]{1,48}$/i.test(agent) && typeof agent === 'string', 'Agente inválido')
  check(
    [input, cached, output].every((n) => Number.isSafeInteger(n) && n >= 0) && cached <= input,
    'Uso inválido',
  )
  const prev = s.usage?.find((u) => u.agent === agent)
  check(
    !prev ||
      (input >= prev.input &&
        output >= prev.output &&
        cached >= prev.cached &&
        input - cached >= prev.input - prev.cached),
    'Amostra anterior ao acumulado',
  )
  const usage = { agent, input, cached, output, at: now() }
  s.usage = [...(s.usage ?? []).filter((u) => u.agent !== agent), usage]
  return usage
}
/** Include both direct and comparison executions in budget calculations. */
export function allRuns(s: RunState): RunRecord[] {
  const comparisons: { runs?: RunRecord[] }[] = s.comparisons ?? []
  return [...s.runs, ...comparisons.flatMap((c) => c.runs ?? [])]
}
/** Calculate the unspent shared session budget. */
export function remaining(ctx: PlanningContext): BudgetRemaining {
  const { mission: m, state: s } = ctx,
    p = policy(m),
    usage = s.usage ?? []
  const total = usage.reduce((v, u) => v + u.input + u.output, 0)
  const cached = usage.reduce((v, u) => v + u.cached, 0)
  const max = m.budget?.maxTokens
  if (max !== undefined)
    check(
      typeof max === 'number' && Number.isSafeInteger(max) && max > 0,
      'Limite de tokens inválido',
    )
  const runs = allRuns(s)
  const result = {
    runs: p.maxRuns - runs.length,
    steps: p.maxSteps - runs.reduce((n, r) => n + r.steps, 0),
    seconds: Math.max(
      0,
      Math.ceil((Date.parse(s.opened) + 60000 * p.maxMinutes - Date.now()) / 1000),
    ),
    tokens: max === undefined ? null : Math.max(0, max - total),
    usage: usage.length ? { total, cached, uncachedAndOutput: total - cached } : null,
  }
  return {
    ...result,
    stop: Boolean(
      s.closed || result.runs <= 0 || result.steps <= 0 || !result.seconds || result.tokens === 0,
    ),
  }
}

/** Register and prioritize declared or inferred investigation risks. */
export function plan(ctx: PlanningContext, input: PlanningInput) {
  const { state: s, mission: m } = ctx
  check(!s.closed, 'Sessão encerrada')
  const existing = [...(s.candidates ?? [])]
  const add = ({
    title,
    reason,
    priority = 'medium',
    area = 'geral',
    source,
    after = [],
    origin,
    flow,
  }: RiskInput) => {
    const name = clean(title),
      rationale = clean(reason),
      group = clean(area)
    check(
      name && rationale && group && isPriority(priority),
      'Informe título, área, motivo e prioridade válida',
    )
    check(
      Array.isArray(after) && after.every((id) => existing.some((c) => c.id === id)),
      'Risco relacionado desconhecido',
    )
    const edge = normalizeFlow(flow)
    const matching = existing.findIndex(
      (c) => key(c.title) === key(name) && key(c.area) === key(group),
    )
    const current = existing[matching]
    if (current) {
      if (edge) {
        check(
          !current.flow || JSON.stringify(current.flow) === JSON.stringify(edge),
          'Fluxo já registrado para esse risco',
        )
        existing[matching] = { ...current, flow: edge }
      }
      return
    }
    check(existing.length < 100, 'Limite de 100 riscos')
    existing.push({
      id: 'R' + (existing.length + 1),
      title: name,
      reason: rationale,
      priority,
      area: group,
      source: clean(source),
      after: [...new Set(after)],
      origin,
      at: now(),
      ...(edge ? { flow: edge } : {}),
    })
  }
  let omitted: OmittedRisks | undefined
  if (input.auto !== false && !existing.length) {
    const criteria: unknown[] = m.ticket?.acceptanceCriteria ?? []
    const impact:
      | {
          risks?: (RiskInput & { id: string; changes: string[] })[]
          changes: { id: string; source: string }[]
        }
      | undefined = s.analysis
    const impactRisks = impact?.risks ?? []
    omitted = {
      criteria: Math.max(0, criteria.length - 12),
      impact: Math.max(0, impactRisks.length - 16),
    }
    for (const [i, title] of criteria.slice(0, 12).entries())
      add({
        title,
        priority: 'high',
        source: 'critério ' + (i + 1),
        area: 'aceite',
        reason: 'Critério de aceite declarado',
        origin: 'ticket',
      })
    for (const risk of impactRisks.slice(0, 16))
      add({
        title: risk.title,
        reason: risk.reason,
        priority: risk.priority,
        source: risk.id,
        area: impact?.changes.find((c) => risk.changes.includes(c.id))?.source ?? 'impacto',
        origin: 'impact',
      })
  }
  check(Array.isArray(input.risks ?? []), 'risks deve ser uma lista')
  for (const risk of input.risks ?? []) add({ ...risk, origin: 'investigator' })
  check(existing.length, 'Registre ao menos um risco justificado')
  declareOperations(ctx, input.operations)
  if (omitted) s.omitted = omitted
  s.candidates = existing
  return schedule(ctx)
}

/** Summarize risk evidence and allocate remaining investigation work. */
export function schedule(ctx: PlanningContext) {
  const { state: s, mission: m } = ctx
  const left = remaining(ctx)
  const runs = reviewRiskRuns(ctx)
  const linkedRisks = new Map(
    runs.map((run) => {
      const links = explicitRiskLinks(run)
      return [
        run.id,
        new Set(
          links.length || run.riskChecks
            ? links.map((link) => link.risk)
            : run.risks?.length === 1
              ? run.risks
              : [],
        ),
      ]
    }),
  )
  const diverged = new Set(
    runs.flatMap((run) =>
      (run.riskEvidence ?? []).filter((item) => item.outcome === 'failed').map((item) => item.risk),
    ),
  )
  const cases = (s.candidates ?? []).map((c) => {
    const attempts = runs.filter((r) => r.risks?.includes(c.id))
    const linkedRuns = attempts.filter((r) => linkedRisks.get(r.id)?.has(c.id)).map((r) => r.id)
    const observed = attempts.filter((r) => ['failed', 'passed'].includes(r.status))
    const evidence = attempts.flatMap((r) =>
      (r.riskEvidence ?? [])
        .filter((item) => item.risk === c.id)
        .map(({ risk: _risk, ...item }) => ({ run: r.id, ...item })),
    )
    const failed = evidence.filter((item) => item.outcome === 'failed')
    let status: 'open' | 'observed' | 'blocked' | 'divergence' | 'repeated' | 'checked' = 'open'
    if (failed.length)
      status =
        failed.length > 1 && new Set(failed.map((item) => item.failureKey)).size === 1
          ? 'repeated'
          : 'divergence'
    else if (evidence.length) status = 'checked'
    else if (attempts.length) status = observed.length ? 'observed' : 'blocked'
    const triggered = c.after.filter((id) => diverged.has(id))
    const weight = score[c.priority] * 10 + (triggered.length ? 20 : 0)
    const action = {
      open: 'Variar uma condição e conferir uma regra independente',
      observed: 'Adicionar uma asserção verificável',
      blocked: 'Corrigir a preparação ou procurar outra via autorizada',
      divergence: 'Isolar a divergência e refutar a alternativa',
      repeated: 'Encaminhar as evidências para revisão',
      checked: 'Registrar os limites da amostra',
    }[status]
    return {
      ...c,
      status,
      action,
      triggered,
      weight,
      runs: attempts.map((r) => r.id),
      linkedRuns,
      evidence,
    }
  })
  const pending = cases
    .filter((c) => !['checked', 'repeated'].includes(c.status) && c.linkedRuns.length < 3)
    .sort((a, b) => b.weight - a.weight || a.linkedRuns.length - b.linkedRuns.length)
  const groups = [
    ...new Set(
      pending.filter((c) => c.priority === 'high' || c.triggered.length).map((c) => c.area),
    ),
  ]
  if (!groups.length && pending[0]) groups.push(pending[0].area)
  const limit = m.budget?.maxAgents ?? 1
  check(Number.isSafeInteger(limit) && limit > 0 && limit <= 16, 'Limite de agentes inválido')
  const n = left.stop
    ? 0
    : Math.min(
        limit,
        groups.length,
        Math.max(1, Math.floor(left.runs / 3)),
        Math.max(1, Math.floor(left.steps / 12)),
      )
  const lanes = Array.from({ length: n }, (_, i) => {
    const quota = (v: number) => Math.floor(v / n) + (i < v % n ? 1 : 0)
    const areas: string[] = [],
      risks: string[] = []
    return {
      role: i ? 'specialist-' + i : 'lead',
      areas,
      risks,
      runs: quota(left.runs),
      steps: quota(left.steps),
      tokens: left.tokens == null ? null : quota(left.tokens),
    }
  })
  if (n)
    for (const c of pending) {
      const index = groups.indexOf(c.area)
      const lane = lanes[index < 0 ? 0 : index % n]
      if (!lane) continue
      lane.risks.push(c.id)
      if (!lane.areas.includes(c.area)) lane.areas.push(c.area)
    }
  const next = left.stop ? null : (pending[0] ?? null)
  const { dir } = ctx
  const flowView = flowReview(
    { ...s, runs },
    left.stop,
    diverged,
    dir ? (run) => verified(dir, run, 'plan') : undefined,
  )
  const route =
    flowView && !left.stop && left.runs >= 2 && left.steps >= 6 && m.mode !== 'ticket'
      ? journey(flowView)
      : undefined
  const flows = flowView && { ...flowView, ...(route ? { journey: route } : {}) }
  const coverage = portfolio(ctx, left)
  return {
    left,
    next,
    lanes,
    cases,
    omitted: s.omitted,
    unassigned: s.runs.filter((r) => !r.risks?.length).map((r) => r.id),
    ...(coverage ? { portfolio: coverage } : {}),
    ...(flows ? { flows } : {}),
  }
}

/** Check the requested risks against the current session plan and budget. */
export function validatePlan(
  ctx: PlanningContext,
  plan: Pick<ExperimentPlan, 'risks' | 'hypothesis'>,
) {
  const { state: s } = ctx
  check(!remaining(ctx).stop, 'Sessão fechada ou orçamento esgotado')
  const risks = plan.risks ?? []
  check(
    Array.isArray(risks) && risks.every((id) => s.candidates?.some((c) => c.id === id)),
    'Risco desconhecido',
  )
  if (risks.length) check(plan.hypothesis?.trim(), 'Informe hipótese para verificar risco')
  return [...new Set(risks)]
}
