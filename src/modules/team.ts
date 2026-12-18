import { safeLabel } from '../context/safety.js'
import {
  type ExperimentPlan,
  isRecord,
  type RunRecord,
  type TeamJob,
  type UsageSample,
} from '../contracts/planning.js'
import { requireThat as check } from '../core/shared/assertions.js'
import { now } from '../core/shared/clock.js'
import { digest } from '../core/shared/hash.js'
import type { RunContext } from '../core/types.js'
import { inspectPending, interruptedChecks } from '../tools/browser.js'
import { assertionGaps, experiment, verified } from './investigation.js'
import { account, remaining } from './planning.js'
import { pendingCases } from './portfolio.js'
import { refusedSamples } from './portfolio/refusals.js'
import { active, assignments } from './team/assignments.js'
import { prerequisiteBlocks } from './team/requirements.js'
import { linkReservation } from './team/reservation.js'

type Runner = Parameters<typeof experiment>[2]
interface TeamInput {
  action: string
  agent: string
  risk?: string
  refreshPrerequisite?: boolean
  id?: string
  note?: unknown
  plan?: ExperimentPlan
}
type ClaimedJob = TeamJob & {
  shared: ReturnType<typeof pulse>['shared']
  prior: ReturnType<typeof pulse>['recent']
  limits: string
}
interface Proposal {
  usage?: Omit<UsageSample, 'agent'>
  plan?: ExperimentPlan
  note?: unknown
}
type TeamEvent =
  | ReturnType<typeof pulse>
  | ReturnType<typeof evidenceSummary>
  | {
      status: 'duplicate' | 'blocked'
      id: string
      action?: string
      reason?: string
    }

// Object key order does not distinguish otherwise identical experiment steps.
function normalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(normalize)
  if (!isRecord(value)) return value
  const keys = Object.keys(value).sort()
  return Object.fromEntries(keys.map((key) => [key, normalize(value[key])]))
}

const signature = (steps: unknown) => digest(JSON.stringify(normalize(steps)))
const note = (value: unknown) => safeLabel(value, 440).trim()
const validAgent = (value: unknown) =>
  typeof value === 'string' && /^[a-zA-Z0-9_-]{1,48}$/.test(value)

function refusalHints(...args: Parameters<typeof refusedSamples>) {
  const refusals = refusedSamples(...args)
  return refusals ? { refusedSamples: refusals } : {}
}

/** Summarize a sealed experiment's observable evidence and pending checks. */
export function evidenceSummary(ctx: RunContext, id: string) {
  const run = ctx.state.runs.find((item) => item.id === id)
  check(run?.resultHash, 'Execução incompleta ou ausente')
  const result = verified(ctx.dir, run, 'result')
  const plan = verified(ctx.dir, run, 'plan')
  const offline = inspectPending(plan, result)
  const pending = pendingCases(plan, result, offline)
  const hints = interruptedChecks(plan, result)
  const assertions =
    result.observations?.filter((observation) => observation.action === 'assert') ?? []
  const error = result.error
  const fields = (result.observations ?? []).filter(
    (observation) => observation.action !== 'assert' && observation.value !== undefined,
  )
  return {
    id,
    status: run.status,
    risks: run.risks,
    hypothesis: note(run.statement),
    ...assertionGaps(plan, result),
    ...(run.riskEvidence?.length ? { riskEvidence: run.riskEvidence } : {}),
    ...(offline.length ? { offline } : {}),
    ...refusalHints(plan, result),
    ...(pending.length ? { pendingCases: pending } : {}),
    ...(hints.length ? { unverifiedStatusHints: hints } : {}),
    verifiedAssertions: assertions.length,
    steps: fields.map((observation) => [
      observation.step,
      observation.saveAs ?? observation.action,
    ]),
    failure: error
      ? {
          step: error.step,
          action: error.action,
          operator: error.operator,
          message: note(error.message),
          actual: note(JSON.stringify(error.actual)),
          expected: note(JSON.stringify(error.expected)),
        }
      : note(result.message) || undefined,
    durationMs: result.durationMs,
    read: 'evidence ' + id + ' N',
  }
}

/** Show active assignments, available work, and recent evidence. */
export function pulse(ctx: RunContext) {
  return teamBoard(ctx)
}

function teamBoard(ctx: RunContext, attempted?: ReadonlySet<string>) {
  const { state } = ctx
  const board = assignments(ctx, attempted)
  return {
    ...board,
    shared: (state.jobs ?? [])
      .filter((job) => job.note)
      .slice(-8)
      .map(({ id, risk, agent, note, run }) => ({ id, risk, agent, note, run })),
    recent: state.runs.slice(-5).map((run) => ({
      id: run.id,
      status: run.status,
      risks: run.risks,
      riskEvidence: run.riskEvidence ?? [],
    })),
  }
}

function claim(ctx: RunContext, input: TeamInput, jobs: TeamJob[], board = pulse(ctx)): ClaimedJob {
  const { agent } = input
  for (const job of jobs) if (job.status === 'assigned' && !active(job)) job.status = 'expired'
  check(!jobs.some((job) => active(job) && job.agent === agent), 'Agente já tem uma atribuição')
  check(jobs.length < 500, 'Limite de atribuições')
  const choice = board.available.find((job) => !input.risk || input.risk === job.risk)
  check(choice, 'Sem atribuição disponível para o risco')
  const task: TeamJob = {
    ...choice,
    id: 'T' + (jobs.length + 1),
    agent,
    status: 'assigned',
    at: now(),
    until: new Date(Date.now() + Math.min(board.left.seconds, 300) * 1000).toISOString(),
  }
  jobs.push(task)
  return {
    ...task,
    shared: board.shared,
    prior: board.recent,
    limits:
      'Frontend e backend somente leitura. Use apenas a área de QA. Sem commit ou push sem autorização explícita do usuário para cada operação. Repassar estes limites ao delegar.',
  }
}

function validateExperiment(
  plan: ExperimentPlan | undefined,
  task: TeamJob,
): asserts plan is ExperimentPlan {
  check(
    Array.isArray(plan?.steps) &&
      plan.steps.length > 0 &&
      plan.steps.length <= task.steps &&
      !plan.replay,
    'Plano fora da cota',
  )
  check(
    [plan.hypothesis, plan.expected, plan.source, plan.alternative].every((value) => note(value)),
    'Justifique o experimento',
  )
}

async function executeAssignment(
  ctx: RunContext,
  task: TeamJob,
  { plan, reason, refresh }: { plan: ExperimentPlan; reason: string; refresh: boolean },
  runner?: Runner,
): Promise<TeamEvent> {
  const { runs } = ctx.state
  const key = signature(plan.steps)
  const existing = runs.find(
    (run: RunRecord) => run.planHash && signature(verified(ctx.dir, run, 'plan').steps) === key,
  )
  if (existing && !refresh) {
    Object.assign(task, { status: 'duplicate', note: reason, run: existing.id, finished: now() })
    return {
      status: 'duplicate',
      id: existing.id,
      action: 'Consulte digest ou solicite replay explícito',
    }
  }
  check(
    !remaining(ctx).stop && plan.steps.length <= remaining(ctx).steps,
    'Sem orçamento para esta execução',
  )
  const execution = linkReservation(ctx, (run) => {
    Object.assign(task, { status: 'started', run, note: reason })
  })
  const result = await experiment(
    execution,
    { ...plan, risks: [task.risk] },
    runner ??
      (() => {
        throw new TypeError('runner is not a function')
      }),
  )
  Object.assign(task, { status: result.status, finished: now() })
  ctx.flush()
  return evidenceSummary(ctx, result.id)
}

/** Claim, release, or execute an assignment within the shared budget. */
export function team(
  ctx: RunContext,
  input: TeamInput & { action: 'claim' },
  runner?: Runner,
): Promise<ClaimedJob>
export function team(
  ctx: RunContext,
  input: TeamInput & { action: 'execute' | 'release' },
  runner?: Runner,
): Promise<TeamEvent>
export function team(
  ctx: RunContext,
  input: TeamInput,
  runner?: Runner,
): Promise<ClaimedJob | TeamEvent>
export async function team(
  ctx: RunContext,
  input: TeamInput,
  runner?: Runner,
): Promise<ClaimedJob | TeamEvent> {
  const { state } = ctx
  const { action, agent } = input
  check(!state.closed && validAgent(agent), 'Sessão encerrada ou agente inválido')
  const jobs = (state.jobs ??= [])

  if (action === 'claim') return claim(ctx, input, jobs)
  const task = jobs.find((job) => job.id === input.id)
  check(task && task.agent === agent && active(task), 'Atribuição inválida ou expirada')
  const reason = note(input.note)
  check(reason, 'Informe o motivo da decisão')
  if (action === 'release') {
    Object.assign(task, { status: 'released', note: reason, finished: now() })
    return pulse(ctx)
  }
  check(action === 'execute', 'Ação desconhecida')
  const blocks = prerequisiteBlocks(
    ctx,
    jobs.filter((job) => job !== task && active(job)),
  )
  check(!blocks.has(task.risk), 'Pré-requisito sem comprovação atual')

  const plan = input.plan
  validateExperiment(plan, task)
  check(
    input.refreshPrerequisite === undefined || typeof input.refreshPrerequisite === 'boolean',
    'refreshPrerequisite deve ser booleano',
  )
  const refresh = input.refreshPrerequisite === true
  if (refresh) validateRefresh(ctx, task, plan, blocks)
  return executeAssignment(ctx, task, { plan, reason, refresh }, runner)
}

function validateRefresh(
  ctx: RunContext,
  task: TeamJob,
  plan: ExperimentPlan,
  blocks: ReturnType<typeof prerequisiteBlocks>,
) {
  const links = [...(plan.riskChecks ?? []), ...(plan.probes ?? [])]
  const supports = (position: number) =>
    (!links.length && !plan.riskChecks) ||
    links.some((link) => link.risk === task.risk && link.step === position)
  check(
    ctx.mission.requirements?.some(
      (edge) =>
        edge.parent === task.risk &&
        blocks.get(edge.child)?.id === task.risk &&
        edge.source === plan.source &&
        signature(edge.steps) === signature(plan.steps) &&
        supports(edge.position),
    ),
    'Repetição exige o plano de um pré-requisito pendente',
  )
}

type ProposalResult = PromiseSettledResult<Proposal>

function claimRound(ctx: RunContext, attempted: Set<string>) {
  const board = teamBoard(ctx, attempted)
  const tasks: ClaimedJob[] = []
  if (!board.available.length) return tasks
  const jobs = (ctx.state.jobs ??= [])
  check(jobs.length + board.available.length <= 500, 'Limite de atribuições')
  for (const item of board.available) {
    const agent = 'worker-' + (jobs.length + 1)
    tasks.push(claim(ctx, { action: 'claim', agent, risk: item.risk }, jobs, board))
  }
  // A strict prerequisite gets one proposal per invocation. A retry needs a fresh decision.
  for (const { risk } of tasks)
    if (ctx.mission.requirements?.some(({ parent }) => parent === risk)) attempted.add(risk)
  ctx.flush()
  return tasks
}

function chargeRound(ctx: RunContext, tasks: ClaimedJob[], answers: ProposalResult[]) {
  // All model calls have already happened. Debit the entire round before
  // permitting the first action so a slower reply cannot bypass the limit.
  for (const [i, result] of answers.entries()) {
    const task = tasks[i]
    if (!task || result.status !== 'fulfilled' || !result.value?.usage) continue
    try {
      account(ctx, { ...result.value.usage, agent: task.agent })
    } catch (reason) {
      answers[i] = { status: 'rejected', reason }
    }
  }
  ctx.flush()
}

async function applyProposal(
  ctx: RunContext,
  task: ClaimedJob,
  result: ProposalResult,
  runner: Runner,
): Promise<TeamEvent> {
  try {
    check(result.status === 'fulfilled', 'Especialista indisponível')
    const { usage, plan, note: proposalNote } = result.value
    if (task.tokens !== null)
      check(
        usage && usage.input + usage.output <= task.tokens,
        'Telemetria ausente ou cota de tokens excedida',
      )
    return await team(
      ctx,
      {
        agent: task.agent,
        id: task.id,
        action: 'execute',
        ...(plan === undefined ? {} : { plan }),
        note: proposalNote,
      },
      runner,
    )
  } catch (error) {
    const reason = note(error instanceof Error ? error.message : String(error))
    // A claim is a snapshot. Only its still-assigned ledger entry may transition to blocked.
    const stored = ctx.state.jobs?.find((job) => job.id === task.id && job.agent === task.agent)
    if (stored?.status === 'assigned')
      Object.assign(stored, { status: 'blocked', note: reason, finished: now() })
    return { id: task.id, status: 'blocked', reason }
  }
}

function isCompletedExperiment(event: TeamEvent) {
  return 'status' in event && ['passed', 'failed'].includes(event.status)
}

/** Generate independent proposals in parallel and execute the accepted plans serially. */
export async function orchestrate(
  ctx: RunContext,
  {
    propose,
    runner,
    rounds = 3,
  }: {
    propose: (task: ClaimedJob) => Proposal | Promise<Proposal>
    runner: Runner
    rounds?: number
  },
) {
  check(
    typeof propose === 'function' &&
      typeof runner === 'function' &&
      Number.isInteger(rounds) &&
      rounds > 0 &&
      rounds <= 30,
    'Configuração de equipe inválida',
  )
  const events: TeamEvent[] = []
  const attempted = new Set<string>()
  for (let round = 0; round < rounds; round++) {
    const tasks = claimRound(ctx, attempted)
    if (!tasks.length) break
    const answers = await Promise.allSettled(
      tasks.map((task) => Promise.resolve().then(() => propose(structuredClone(task)))),
    )
    chargeRound(ctx, tasks, answers)
    for (const [index, result] of answers.entries()) {
      const task = tasks[index]
      if (!task) continue
      events.push(await applyProposal(ctx, task, result, runner))
      ctx.flush()
    }
    const recent = events.slice(-tasks.length)
    if (!recent.some(isCompletedExperiment)) break
  }
  return { events, board: pulse(ctx) }
}
