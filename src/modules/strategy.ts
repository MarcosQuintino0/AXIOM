import type { BudgetRemaining, Priority } from '../contracts/planning.js'
import {
  type ExperimentPlan,
  type ExperimentResult,
  type ExperimentStep,
  isRecord,
  type Observation,
  type RunRecord,
} from '../contracts/planning.js'
import type { RunContext, RunState } from '../core/types.js'
import type { OperationSummary } from './portfolio/types.js'

interface StrategyStatus {
  left: { stop: boolean } & Partial<Pick<BudgetRemaining, 'steps' | 'runs'>>
  portfolio?: { unprobed: number }
  flows?: object
  cases?: {
    id: string
    status: string
    priority: Priority
    weight: number
    evidence?: { run: string; outcome: string }[]
  }[]
}

type StrategyResult = { status?: string; observations?: { action: string }[] }
type StrategyAdvice = { phase: string; action: string } & (
  { capacity?: never; note?: never } | { capacity: number; note: string }
)
type RiskCases = NonNullable<StrategyStatus['cases']>

function checksEffect(step: ExperimentStep, reads: Set<string>) {
  if (step.action !== 'assert') return false
  if (isRecord(step.actual) && step.actual.target) return true
  return [step.actual, step.expected].some(
    (value) =>
      isRecord(value) &&
      typeof value.ref === 'string' &&
      reads.has(value.ref) &&
      (!Array.isArray(value.path) || value.path[0] !== 'status'),
  )
}

function observedRead(step: ExperimentStep, item: Observation) {
  if (!step.saveAs || step.saveAs !== item.saveAs) return undefined
  const read =
    ['database', 'text', 'cells', 'inspect', 'snapshot'].includes(step.action) ||
    (step.action === 'api' && (step.method ?? 'GET') === 'GET')
  return read ? step.saveAs : undefined
}

function effectChecked(steps: ExperimentStep[], observations: Observation[], write: number) {
  const reads = new Set<string>()
  for (const item of observations) {
    if (item.step <= write + 1) continue
    const step = steps[item.step - 1]
    if (step?.action !== item.action) continue
    if (checksEffect(step, reads)) return true
    const capture = observedRead(step, item)
    if (capture) reads.add(capture)
  }
  return false
}

function writeStatus(result: ExperimentResult, index: number) {
  const observation = result.observations?.find(
    (item) => item.step === index && item.action === 'api',
  )
  return isRecord(observation?.value) ? observation.value.status : undefined
}

/** Suggest a follow-up observation after an uncovered write. */
export function followEffects(plan: ExperimentPlan, result: ExperimentResult) {
  if (result.status !== 'passed' || result.unsettledNetwork?.length) return undefined
  const steps = plan.steps
  const write = steps.findLastIndex(
    (s) => s.action === 'api' && ['PUT', 'PATCH', 'DELETE'].includes(s.method ?? ''),
  )
  if (write < 0) return undefined
  const status = writeStatus(result, write + 1)
  if (typeof status !== 'number' || !Number.isInteger(status)) return undefined
  if (effectChecked(steps, result.observations ?? [], write)) return undefined
  const refused = status >= 400
  return {
    step: write + 1,
    method: steps[write]?.method,
    action: refused
      ? 'Confira por leitura independente se a recusa preservou o estado anterior. Não repita a escrita.'
      : 'Se a operação deve persistir, confira o efeito em nova leitura pelo identificador ou em outro consumidor. Preserve os dados de preparação.',
  }
}

function focusPhase(phase: 'confirm' | 'reproduce', hasSignals: boolean) {
  if (phase === 'confirm')
    return {
      phase,
      action: hasSignals
        ? 'Use digest. Confirme o sintoma com exigência mais clara e controle válido. Repita a operação apenas se for seguro.'
        : 'Confira a regra de maior impacto por um caminho diferente. Registre a lacuna se o saldo for insuficiente.',
    }

  return {
    phase,
    action: hasSignals
      ? 'Mude apenas a precondição do chamado. Verifique por outra via se o efeito persistiu.'
      : 'Compare a reprodução mínima do sintoma relatado com o controle vizinho.',
  }
}

function pivotRisk(
  cases: RiskCases,
  recent: RunRecord | undefined,
  flows: StrategyStatus['flows'],
) {
  const deferred = cases
    .filter((c) => c.priority === 'high' && c.status === 'open')
    .sort((a, b) => b.weight - a.weight)[0]
  const investigating = cases.find(
    (c) =>
      c.status === 'divergence' &&
      c.evidence?.some((e) => e.run === recent?.id && e.outcome === 'failed') &&
      new Set(c.evidence.filter((e) => e.outcome === 'failed').map((e) => e.run)).size >= 2,
  )

  return !flows && deferred && (cases.some((item) => item.status === 'repeated') || investigating)
    ? deferred
    : undefined
}

function nextAction(phase: string, deferred: RiskCases[number] | undefined, signalCount: number) {
  return deferred
    ? 'Confira se as divergências têm controle e regra independente. Se já isolou o efeito, retome ' +
        deferred.id +
        ' e teste a condição que separa as previsões.'
    : phase === 'survey'
      ? 'Comece pelas responsabilidades sem observação. Use controles com resultados diferentes.'
      : signalCount > 1
        ? 'Há várias divergências. Priorize a de regra mais clara. Para ampliar, varie uma dimensão ainda intocada.'
        : 'Se as duas explicações ainda cabem no resultado, varie a condição decisiva e confira o efeito. Se já isolou o sintoma, retome outra hipótese.'
}

function sampleCapacity(
  status: StrategyStatus,
  result: StrategyResult,
  steps: number,
  availableRuns: number,
) {
  const { flows, portfolio } = status
  if (
    flows ||
    !portfolio ||
    !result.observations?.some((o) => o.action === 'api') ||
    result.observations.some((o) => !['assert', 'api'].includes(o.action))
  )
    return undefined
  // Reserve one run and up to six steps for a minimal confirmation.
  const pairs = Math.min(20, Math.floor((steps - 6) / (2 * (availableRuns - 1))))
  if (pairs < 3) return undefined
  return {
    capacity: pairs,
    note:
      'Se forem cálculos independentes sem efeitos colaterais, cabem cerca de ' +
      pairs +
      ' casos de dois passos por execução antes da confirmação. Use samples, confira primeiro os controles. Evite variações redundantes.',
  }
}

function choosePhase(
  { steps = 0, runs: availableRuns = 0 }: StrategyStatus['left'],
  mode: string,
  portfolio: StrategyStatus['portfolio'],
  runs: number,
) {
  if (availableRuns === 1 || steps < 6) return 'confirm'
  if (mode === 'ticket') return 'reproduce'
  if (portfolio && portfolio.unprobed && runs * 3 <= runs + availableRuns) return 'survey'
  return 'contrast'
}

/** Suggest the next investigation phase and optional sample capacity. */
export function strategy(
  { state, mission }: Pick<RunContext, 'state' | 'mission'>,
  status: StrategyStatus,
  result: StrategyResult,
): StrategyAdvice | null {
  const { left, portfolio, flows, cases = [] } = status
  const { runs: availableRuns = 0, steps = 0 } = left
  if (left.stop || steps < 2) return null
  const runs: RunRecord[] = state.runs
  const recent = runs.at(-1)
  const signals = runs.filter((r) => r.failureKey && !r.incompleteNetwork && !r.replayOf)
  const phase = choosePhase(left, mission.mode, portfolio, runs.length)
  if (result.status === 'error' || recent?.incompleteNetwork)
    return {
      phase: 'recover',
      action:
        'Recupere a última leitura válida. Corrija a preparação e retome só a verificação afetada.',
    }
  if (phase === 'confirm' || phase === 'reproduce') return focusPhase(phase, signals.length > 0)
  const action = nextAction(phase, pivotRisk(cases, recent, flows), signals.length)
  const sample = sampleCapacity(status, result, steps, availableRuns)
  return sample ? { phase, action, ...sample } : { phase, action }
}

/** Offer a clue for the least checked eligible operation, retaining the original order on ties. */
export function offerLead(
  state: Pick<RunState, 'leads' | 'offeredLeads'>,
  operations: readonly Pick<OperationSummary, 'name' | 'checks'>[],
  left: Pick<BudgetRemaining, 'stop'>,
) {
  if (left.stop || !state.leads?.length) return undefined
  const checks = new Map(operations.map((operation) => [operation.name, operation.checks]))
  const offered = state.offeredLeads ?? []
  const unused = state.leads.filter(
    (lead) => checks.has(lead.operation) && !offered.includes(lead.operation),
  )
  const [lead] = unused.sort(
    (first, second) => (checks.get(first.operation) ?? 0) - (checks.get(second.operation) ?? 0),
  )
  if (lead) state.offeredLeads = [...offered, lead.operation]
  return lead
}
