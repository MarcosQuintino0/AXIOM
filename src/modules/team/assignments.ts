import { safeLabel } from '../../context/safety.js'
import type { TeamJob } from '../../contracts/planning.js'
import type { RunContext } from '../../core/types.js'
import { schedule } from '../planning.js'
import { prerequisiteBlocks } from './requirements.js'

type Schedule = ReturnType<typeof schedule>
type Candidate = Schedule['cases'][number]
type Choice = Omit<TeamJob, 'id' | 'steps' | 'tokens' | 'agent' | 'status' | 'at' | 'until'>

const specialties: [string, RegExp][] = [
  ['concorrência', /concorr|simult|ass[ií]ncron|sess[oã]|fila|race|reenvio/],
  ['persistência', /banco|sql|persist|tabela|schema/],
  ['experiência', /acessib|teclado|leitor|contraste|experi[eê]ncia/],
  ['interface', /tela|front|formul|visual|layout|modal|\.vue|\.tsx/],
  ['serviço', /api|back|contrato|endpoint|servi[çc]o/],
]
const roleOf = (candidate: Candidate) =>
  specialties.find(([, pattern]) =>
    pattern.test((candidate.area + ' ' + candidate.title).toLowerCase()),
  )?.[0] ?? 'negócio'

/** Keep only assignments whose lease has not yet expired. */
export function active(job: TeamJob) {
  return job.status === 'assigned' && Date.parse(job.until) > Date.now()
}

function waitingCases(
  cases: Candidate[],
  taken: TeamJob[],
  blocks: ReturnType<typeof prerequisiteBlocks>,
) {
  const needed = new Set<string>()
  for (const candidate of cases) {
    const block = blocks.get(candidate.id)
    if (block && !['checked', 'repeated'].includes(candidate.status)) needed.add(block.id)
  }
  return cases
    .filter(
      (candidate) =>
        (needed.has(candidate.id) || !['checked', 'repeated'].includes(candidate.status)) &&
        candidate.linkedRuns.length < 3 &&
        !taken.some((job) => job.risk === candidate.id),
    )
    .sort((a, b) => b.weight - a.weight || a.linkedRuns.length - b.linkedRuns.length)
}

function availableSlots(ctx: RunContext, left: Schedule['left'], reserved: number) {
  return Math.max(
    0,
    Math.min(
      (ctx.mission.budget?.maxAgents ?? 1) - reserved,
      left.runs - reserved,
      Math.max(1, Math.floor(left.steps / 4)) - reserved,
      left.tokens ?? Infinity,
    ),
  )
}

// An earlier divergence can keep a now proven ancestor in the queue. Reserving it
// again would invalidate the dependent task between two claims in the same round.
function reservationConflicts(ctx: RunContext, taken: TeamJob[]) {
  const parents = new Map<string, string[]>()
  const children = new Map<string, string[]>()
  for (const { parent, child } of ctx.mission.requirements ?? []) {
    parents.set(child, [...(parents.get(child) ?? []), parent])
    children.set(parent, [...(children.get(parent) ?? []), child])
  }
  const excluded = new Set<string>()
  function reserve(risk: string) {
    for (const graph of [parents, children]) {
      const queue = new Set([risk])
      for (const current of queue) {
        excluded.add(current)
        for (const next of graph.get(current) ?? []) queue.add(next)
      }
    }
  }
  for (const job of taken) reserve(job.risk)
  return { excluded, reserve }
}

function needsSpecialist(candidate: Candidate, role: string) {
  return (
    candidate.triggered.length > 0 ||
    candidate.status === 'divergence' ||
    (candidate.priority === 'high' && role === 'concorrência')
  )
}

function chooseSpecialists(ctx: RunContext, waiting: Candidate[], taken: TeamJob[], slots: number) {
  const choices: Choice[] = []
  if (!waiting.length) return choices
  const { excluded, reserve } = reservationConflicts(ctx, taken)
  for (const candidate of waiting) {
    if (choices.length >= slots) break
    if (excluded.has(candidate.id)) continue
    const role = roleOf(candidate)
    if ([...taken, ...choices].some((job) => job.role === role)) continue
    reserve(candidate.id)
    const complex = needsSpecialist(candidate, role)
    const profile = complex ? 'deep' : 'standard'
    choices.push({
      risk: candidate.id,
      role,
      priority: candidate.priority,
      reason: candidate.reason,
      action: candidate.action,
      model: safeLabel(ctx.mission.models?.[profile], 80) || 'gpt-6.2-sol',
      effort: complex ? 'xhigh' : 'high',
      triggered: candidate.triggered,
      title: candidate.title,
      source: candidate.source,
    })
  }
  return choices
}

// Reserve active leases first, then distribute the remainder in priority order.
function allocateBudget(left: Schedule['left'], taken: TeamJob[], choices: Choice[]) {
  const room = left.steps - taken.reduce((total, job) => total + job.steps, 0)
  const tokenRoom =
    left.tokens === null
      ? null
      : left.tokens - taken.reduce((total, job) => total + (job.tokens ?? 0), 0)
  const granted = choices.slice(0, Math.max(0, Math.min(room, tokenRoom ?? Infinity)))
  const share = (n: number, i: number) =>
    Math.floor(n / granted.length) + (i < n % granted.length ? 1 : 0)
  return granted.map((job, i) => ({
    ...job,
    steps: Math.min(100, share(room, i)),
    tokens: tokenRoom === null ? null : share(tokenRoom, i),
  }))
}

function stopReason(
  stopped: boolean,
  activeCount: number,
  available: number,
  pending: number,
): string | null {
  if (stopped) return 'sessão encerrada ou limite atingido'
  if (activeCount && !available) return 'aguardar especialistas'
  if (!pending) return 'fila esgotada, revisar evidências e lacunas'
  return available ? null : 'saldo reservado'
}

/** Allocate a single specialist per role while respecting all session budgets. */
export function assignments(ctx: RunContext, attempted?: ReadonlySet<string>) {
  const { left, cases } = schedule(ctx)
  const taken = (ctx.state.jobs ?? []).filter(active)
  const blocks = prerequisiteBlocks(ctx, taken)
  const waiting = waitingCases(cases, taken, blocks)
  const ready = waiting.filter(({ id }) => !blocks.has(id) && !attempted?.has(id))
  const deferred = waiting.flatMap(({ id: risk }) => {
    const block = blocks.get(risk)
    if (!block) return []
    const exhausted = cases.some((item) => item.id === block.id && item.linkedRuns.length >= 3)
    return [{ risk, prerequisite: block.id, reason: exhausted ? 'attempt-limit' : block.reason }]
  })
  const slots = availableSlots(ctx, left, taken.length)
  const choices = left.stop ? [] : chooseSpecialists(ctx, ready, taken, slots)
  const available = allocateBudget(left, taken, choices)
  const waitingReason = deferred.some((item) => item.reason === 'attempt-limit')
    ? 'limite de tentativas do pré-requisito atingido, revisar a lacuna'
    : 'aguardar comprovação dos pré-requisitos'
  return {
    left,
    active: taken.map(({ id, risk, agent, role, until }) => ({ id, risk, agent, role, until })),
    available,
    pending: waiting.length,
    ...(deferred.length ? { deferred } : {}),
    stopReason:
      !left.stop && deferred.length && !ready.length
        ? waitingReason
        : stopReason(left.stop, taken.length, available.length, waiting.length),
  }
}
