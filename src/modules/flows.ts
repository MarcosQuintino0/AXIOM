import { safeLabel } from '../context/safety.js'
import {
  type ExperimentPlan,
  type ExperimentResult,
  type FlowStrategy,
  isRecord as record,
  type Probe,
  type ProbeInput,
  type ProbeRole,
  type Risk,
  type RiskEvidence,
  type RiskFlow,
  type RunRecord,
} from '../contracts/planning.js'
import { requireThat as check } from '../core/shared/assertions.js'
import {
  type FlowAttempt,
  observed,
  type RankedChoice,
  reviewEffect,
  strategyConditions,
} from './flows/effects.js'
import { priorities } from './flows/journey.js'
import { canonicalDigest, conditionKey as key, scenarioSignature } from './scenario.js'
export { journey } from './flows/journey.js'

interface FlowState {
  candidates?: Risk[]
  runs?: RunRecord[]
  closed?: unknown
}

const roleNames: ProbeRole[] = ['control', 'challenge', 'confirmation']
const signatureVersion = 2

function label(value: unknown, field: string) {
  const clean = safeLabel(value, 400).trim()
  check(clean, 'Informe ' + field)
  return clean
}

function knownStrategy(value: unknown): value is FlowStrategy {
  return typeof value === 'string' && Object.hasOwn(strategyConditions, value)
}

/** Validate and normalize a candidate's declared flow. */
export function normalizeFlow(flow: unknown): RiskFlow | undefined {
  if (flow === undefined) return undefined
  check(record(flow), 'flow deve ser um objeto')
  check(
    Array.isArray(flow.effects) && flow.effects.length > 0 && flow.effects.length <= 12,
    'Registre de 1 a 12 efeitos em flow',
  )
  check(
    Array.isArray(flow.strategies) &&
      flow.strategies.length &&
      flow.strategies.every(knownStrategy),
    'Registre estratégias de flow válidas',
  )
  const effects = flow.effects.map((effect) => label(effect, 'o nome do efeito'))
  check(new Set(effects.map(key)).size === effects.length, 'Efeito duplicado em flow')
  return {
    from: label(flow.from, 'flow.from'),
    event: label(flow.event, 'flow.event'),
    to: label(flow.to, 'flow.to'),
    effects,
    strategies: [...new Set(flow.strategies)],
  }
}

function validateEffect(probe: ProbeInput, state: FlowState, risks: string[]) {
  check(probe && typeof probe === 'object' && !Array.isArray(probe), 'Vínculo em probes inválido')
  const { risk, effect, role, strategy } = probe
  const flow = state.candidates?.find((candidate) => candidate.id === risk)?.flow
  check(risks.includes(risk) && flow, 'Vincule probes a um risco de run.risks com flow')
  check(
    Number.isSafeInteger(effect) && effect > 0 && effect <= flow.effects.length,
    'Efeito de probe inválido',
  )
  check(roleNames.includes(role), 'Papel de probe inválido')
  check(flow.strategies.includes(strategy), 'Estratégia de probe fora do flow')
}

/** Validate links between risk effects and product assertions. */
export function validateProbes(
  state: FlowState,
  plan: ExperimentPlan,
  risks: string[],
  checksProduct: (plan: ExperimentPlan, index: number) => boolean,
): Probe[] | undefined {
  if (plan.probes === undefined) return undefined
  check(
    Array.isArray(plan.probes) && plan.probes.length <= plan.steps.length,
    'probes deve ser uma lista com até um vínculo por passo',
  )
  const rolesByEffect = new Map<string, Set<ProbeRole>>()
  const slots = new Set<number>()
  return plan.probes.map((probe) => {
    validateEffect(probe, state, risks)
    const { risk, effect, role, strategy, step } = probe
    check(
      Number.isSafeInteger(step) &&
        step > 0 &&
        step <= plan.steps.length &&
        checksProduct(plan, step),
      'Vincule probe ao passo de uma asserção do produto',
    )
    const condition = label(probe.condition, 'a condição de probe')
    const group = risk + '/' + effect
    check(!slots.has(step), 'Já existe um probe para esse passo')
    const roles = rolesByEffect.get(group) ?? new Set()
    roles.add(role)
    check(
      !(roles.has('control') && roles.has('challenge')),
      'Use execuções distintas para controle e desafio do mesmo efeito',
    )
    rolesByEffect.set(group, roles)
    slots.add(step)
    return {
      risk,
      effect,
      role,
      strategy,
      condition,
      step,
      signature: scenarioSignature(plan.steps, step),
      signatureVersion,
      reached: false,
      outcome: 'pending',
    }
  })
}

function observedSteps(result: ExperimentResult) {
  const passed = new Set(
    (result.observations ?? [])
      .filter((observation) => observation.action === 'assert')
      .map((observation) => observation.step),
  )
  const failed =
    result.status === 'failed' && result.error?.action === 'assert' ? result.error.step : undefined
  const error =
    result.status === 'error' && result.error?.action === 'assert' ? result.error.step : undefined

  const technical =
    !['failed', 'passed'].includes(result.status) || Boolean(result.unsettledNetwork?.length)
  return { passed, failed, error, technical }
}

function failureDigest(failed: number | undefined, result: ExperimentResult) {
  return failed &&
    result.error &&
    Object.hasOwn(result.error, 'actual') &&
    Object.hasOwn(result.error, 'expected')
    ? canonicalDigest([result.error.operator, result.error.actual, result.error.expected])
    : undefined
}

/** Mark which linked product effects the experiment reached and checked. */
export function applyProbeResults(
  probes: Probe[] | undefined,
  result: ExperimentResult,
  riskEvidence: RiskEvidence[],
) {
  if (!probes) return

  const { passed, failed, error, technical } = observedSteps(result)
  const failure = failureDigest(failed, result)
  for (const probe of probes) {
    probe.reached = passed.has(probe.step) || failed === probe.step || error === probe.step
    const evidence = riskEvidence.find(
      (item) => item.risk === probe.risk && item.step === probe.step,
    )
    probe.outcome =
      evidence?.outcome ?? (!probe.reached ? 'pending' : technical ? 'technical' : 'insufficient')
    if (probe.outcome === 'failed' && failure) probe.failure = failure
    else delete probe.failure
  }
}

type ReadPlan = (run: RunRecord) => ExperimentPlan

function collectAttempts(runs: RunRecord[], readPlan?: ReadPlan) {
  const attempts = new Map<string, FlowAttempt[]>()
  for (const [order, run] of runs.entries()) {
    let plan
    for (const probe of run.probes ?? []) {
      const index = probe.risk + '/' + probe.effect
      const byEffect = attempts.get(index) ?? []
      const attempt: FlowAttempt = { ...probe, run: run.id, runStatus: run.status, order }
      if (readPlan && run.planHash && observed(attempt) && attempt.signatureVersion === undefined) {
        plan ??= readPlan(run)
        attempt.signature = scenarioSignature(plan.steps, probe.step)
        attempt.signatureVersion = signatureVersion
      }
      byEffect.push(attempt)
      attempts.set(index, byEffect)
    }
  }

  return attempts
}

interface ReviewContext {
  attempts: Map<string, FlowAttempt[]>
  choices: RankedChoice[]
  diverged: Set<string>
}

function reviewEdge(
  risk: Risk & { flow: RiskFlow },
  { attempts, choices, diverged }: ReviewContext,
) {
  const { from, event, to, strategies } = risk.flow
  const rank =
    (priorities[risk.priority] ?? 1) * 10 + (risk.after?.some((id) => diverged.has(id)) ? 20 : 0)
  const effects = risk.flow.effects.map((name, index) => {
    const effect = index + 1
    const matching = attempts.get(risk.id + '/' + effect) ?? []
    return reviewEffect(
      { risk: risk.id, effect, name, attempts: matching, choices, rank },
      strategies,
    )
  })
  return {
    risk: risk.id,
    title: risk.title,
    priority: risk.priority,
    from,
    event,
    to,
    strategies,
    effects,
  }
}

/** Summarize observed effects and rank the next independent check. */
export function flowReview(
  state: FlowState,
  stopped = false,
  diverged = new Set<string>(),
  readPlan?: (run: RunRecord) => ExperimentPlan,
) {
  const candidates = (state.candidates ?? []).filter(
    (candidate): candidate is Risk & { flow: RiskFlow } => candidate.flow !== undefined,
  )
  if (!candidates.length) return undefined

  const attempts = collectAttempts(state.runs ?? [], readPlan)
  const choices: RankedChoice[] = []
  const edges = candidates.map((risk) => reviewEdge(risk, { attempts, choices, diverged }))
  const effects = edges.flatMap((edge) => edge.effects)
  const best = !stopped && !state.closed ? choices.sort((a, b) => b.rank - a.rank)[0] : undefined
  const nextChoice = best ? (({ rank: _rank, ...next }) => next)(best) : null
  return {
    edges,
    total: effects.length,
    observed: effects.filter((effect) => effect.observed).length,
    unresolved: effects.filter((effect) => effect.unresolved).length,
    next: nextChoice,
  }
}
