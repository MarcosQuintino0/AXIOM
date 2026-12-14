import { type DispatchBatch, type ExperimentPlan, isRecord } from '../contracts/planning.js'
import { checkRunLimits } from '../core/run-limits.js'
import { requireThat as check } from '../core/shared/assertions.js'
import { now } from '../core/shared/clock.js'
import { digest } from '../core/shared/hash.js'
import type { RunContext } from '../core/types.js'
import { experiment } from './investigation.js'
import { remaining, schedule, validatePlan, verified } from './planning.js'
import { planEnvelope } from './planning/input.js'
import { linkReservation } from './team/reservation.js'

interface DispatchInput {
  plans?: ExperimentPlan[]
  template?: unknown
  cases?: unknown
  resume?: string
}
interface QueueItem {
  plan: ExperimentPlan
  index: number
  hash: string
  risk: string
}

const unavailable = 'Sessão fechada ou orçamento esgotado'

/** Substitute scalar parameters at entire JSON values in a plan template. */
export function expandMatrix(input: DispatchInput): ExperimentPlan[] {
  check(
    !input.plans &&
      Array.isArray(input.cases) &&
      input.cases.length >= 1 &&
      input.cases.length <= 30,
    'Use uma matriz com 1 a 30 exemplos',
  )
  const template = JSON.stringify(input.template)
  check(typeof template === 'string' && template.length <= 64000, 'Modelo de teste inválido')
  const cases: unknown[] = input.cases
  return cases.map((values) => {
    check(isRecord(values), 'Exemplo inválido')
    const used = new Set<string>()
    const plan: unknown = JSON.parse(template, (_: string, placeholder: unknown) => {
      if (
        !isRecord(placeholder) ||
        !Object.hasOwn(placeholder, 'param') ||
        Object.keys(placeholder).length !== 1
      )
        return placeholder
      check(
        typeof placeholder.param === 'string' && Object.hasOwn(values, placeholder.param),
        'Parâmetro ausente',
      )
      const value = values[placeholder.param]
      check(
        value === null ||
          typeof value === 'boolean' ||
          Number.isFinite(value) ||
          (typeof value === 'string' && value.length <= 500),
        'Utilize parâmetros escalares',
      )
      used.add(placeholder.param)
      return value
    })
    check(
      used.size > 0 && Object.keys(values).every((key) => used.has(key)),
      'Exemplo sem uso no modelo',
    )
    return planEnvelope(plan, 'Modelo de teste inv\u00e1lido')
  })
}

function validatedQueue(ctx: RunContext, plans: ExperimentPlan[], pending?: number[]) {
  const queue: QueueItem[] = plans.map((plan, i) => {
    check(!plan.replay && Array.isArray(plan.steps) && plan.steps.length > 0, 'Plano inválido')
    // Reconcile legacy attempts without reapplying newer admission rules to spent items.
    if (!pending || pending.includes(i + 1)) checkRunLimits(plan.steps)
    const risks = validatePlan(ctx, plan)
    const risk = risks[0]
    check(risk && risks.length === 1, 'Atribua um risco principal por plano')
    check(
      [plan.hypothesis, plan.expected, plan.source, plan.alternative].every(
        (value) => typeof value === 'string' && value.trim(),
      ),
      'Plano sem justificativa',
    )
    check(['always', 'divergence'].includes(plan.when ?? 'always'), 'Condição inválida')
    check(
      !plan.when ||
        plan.when === 'always' ||
        ctx.state.candidates?.find((candidate) => candidate.id === risk)?.after.length,
      'Vincule o risco ao seu antecedente',
    )
    return { plan, index: i + 1, hash: digest(JSON.stringify(plan.steps)), risk }
  })
  check(
    new Set(queue.map((item) => item.hash)).size === queue.length,
    'Experimentos idênticos no lote',
  )
  return queue
}

function attemptId(record: DispatchBatch, index: number) {
  return record.id + ':' + index
}

function reservedRun(ctx: RunContext, id: string, plan: ExperimentPlan) {
  const { runs, jobs, batches } = ctx.state
  const run = runs.find((candidate) => candidate.id === id)
  if (!run?.planHash || run.replayOf) return undefined
  if (jobs?.some((job) => job.run === id && job.status !== 'duplicate')) return undefined
  if (batches?.some((batch) => batch.executed.some((entry) => entry.id === id))) return undefined
  const saved = verified(ctx.dir, run, 'plan')
  return JSON.stringify(saved) === JSON.stringify(plan) ? run : undefined
}

function currentPlan(ctx: RunContext, plans: ExperimentPlan[], index: number) {
  check(Number.isSafeInteger(index) && index > 0, 'Índice de tentativa inválido')
  const plan = plans[index - 1]
  const risk = plan?.risks?.[0]
  check(
    plan && risk && ctx.state.candidates?.some((candidate) => candidate.id === risk),
    'Plano inválido',
  )
  return { plan, risk }
}

function reconcileAttempt(ctx: RunContext, record: DispatchBatch, plans: ExperimentPlan[]) {
  if (!record.current) return false
  const { index, id, reserved } = record.current
  const { plan, risk } = currentPlan(ctx, plans, index)
  check(
    !record.skipped.includes(index) && !record.executed.some((entry) => entry.index === index),
    'Tentativa inconsistente',
  )
  // A legacy prediction can point at an identical standalone plan or another
  // batch's reservation. Preserve the run separately and never retry the item.
  const run = reserved === true ? reservedRun(ctx, id, plan) : undefined
  record.executed.push({
    index,
    id: run?.id ?? attemptId(record, index),
    status: run?.status ?? 'interrupted',
    risk,
  })
  delete record.current
  return true
}

function resumeBatch(
  ctx: RunContext,
  record: DispatchBatch,
  plans: ExperimentPlan[],
  queue: QueueItem[],
) {
  // Never auto-retry an interrupted item. It may already have affected the product.
  const reconciled = reconcileAttempt(ctx, record, plans)
  const { skipped } = record
  const pending = queue.filter((item) => skipped.includes(item.index))
  check(reconciled || pending.length, 'Não há itens pendentes')
  delete record.finished
  return { record, queue: pending }
}

function prepareBatch(ctx: RunContext, input: DispatchInput) {
  const reconcileOnly = remaining(ctx).stop
  check(!ctx.state.closed && (!reconcileOnly || input.resume !== undefined), unavailable)
  const plans = input.template ? expandMatrix(input) : input.plans
  check(Array.isArray(plans) && plans.length > 0 && plans.length <= 30, 'Envie de 1 a 30 planos')
  // A matching signature proves these plans were validated on admission.
  // When the budget is spent, do not admit any items to the execution queue.
  const signature = digest(JSON.stringify(plans))
  const batches = ctx.state.batches ?? []
  const existing = batches.find((batch) => batch.signature === signature)
  if (input.resume !== undefined) {
    check(existing && input.resume === existing.id, 'O lote ou o conteúdo mudou')
    check(!reconcileOnly || existing.current, unavailable)
    const queue = reconcileOnly ? [] : validatedQueue(ctx, plans, existing.skipped)
    return resumeBatch(ctx, existing, plans, queue)
  }
  check(
    !existing,
    'Lote já registrado. Use resume com o ID do lote para executar somente pendências',
  )
  const queue = validatedQueue(ctx, plans)
  const record: DispatchBatch = {
    id: 'B' + (batches.length + 1),
    signature,
    started: now(),
    executed: [],
    skipped: queue.map((item) => item.index),
  }
  batches.push(record)
  ctx.state.batches = batches
  return { record, queue }
}

// Each result can change the remaining budget and trigger dependent cases.
function nextItem(ctx: RunContext, queue: QueueItem[]) {
  const { left, cases } = schedule(ctx)
  if (left.stop) return undefined
  const rank = (item: QueueItem) => {
    const risk = cases.find((candidate) => candidate.id === item.risk)
    if (
      !risk ||
      item.plan.steps.length > left.steps ||
      (item.plan.when === 'divergence' && !risk.triggered.length)
    )
      return -1
    return risk.weight - Math.min(9, risk.runs.length * 2)
  }
  queue.sort((a, b) => rank(b) - rank(a) || a.index - b.index)
  const selected = queue[0]
  if (!selected || rank(selected) < 0) return undefined
  const risk = cases.find((candidate) => candidate.id === selected.risk)
  check(risk, 'Risco desconhecido')
  queue.shift()
  return { item: selected, risk }
}

/** Run author-supplied experiments in priority order and persist resumable batches. */
export async function dispatch(
  ctx: RunContext,
  input: DispatchInput,
  runner: Parameters<typeof experiment>[2],
) {
  const { record, queue } = prepareBatch(ctx, input)
  const { executed } = record
  ctx.flush()
  while (queue.length) {
    const next = nextItem(ctx, queue)
    if (!next) break
    const {
      item: { plan, index },
      risk,
    } = next
    record.current = { index, id: attemptId(record, index) }
    record.skipped = queue.map((item) => item.index)
    ctx.flush()
    const execution = linkReservation(ctx, (id) => {
      record.current = { index, id, reserved: true }
    })
    const result = await experiment(execution, plan, runner)
    executed.push({
      index,
      id: result.id,
      status: result.status,
      risk: risk.id,
      priority: risk.priority,
      triggered: risk.triggered,
    })
    delete record.current
    ctx.flush()
    if (['error', 'interrupted'].includes(result.status)) break
  }
  record.finished = now()
  return { ...record, left: remaining(ctx) }
}
