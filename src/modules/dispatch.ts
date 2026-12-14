import { type DispatchBatch, type ExperimentPlan, isRecord } from '../contracts/planning.js'
import { requireThat as check } from '../core/shared/assertions.js'
import { now } from '../core/shared/clock.js'
import { digest } from '../core/shared/hash.js'
import type { RunContext } from '../core/types.js'
import { experiment } from './investigation.js'
import { remaining, schedule, validatePlan, verified } from './planning.js'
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
    check(isRecord(plan) && Array.isArray(plan.steps), 'Modelo de teste inv\u00e1lido')
    return plan as ExperimentPlan
  })
}

function validatedQueue(ctx: RunContext, plans: ExperimentPlan[]) {
  const queue: QueueItem[] = plans.map((plan, i) => {
    check(
      !plan.replay &&
        Array.isArray(plan.steps) &&
        plan.steps.length > 0 &&
        plan.steps.length <= 100,
      'Plano inválido',
    )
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
  // Older sessions predicted the next run ID. A different experiment may have
  // claimed it after a crash, even for the same risk and plan.
  const { runs, jobs, batches } = ctx.state
  const run = runs.find((candidate) => candidate.id === id)
  if (!run?.planHash || run.replayOf) return undefined
  if (jobs?.some((job) => job.run === id && job.status !== 'duplicate')) return undefined
  if (batches?.some((batch) => batch.executed.some((entry) => entry.id === id))) return undefined
  const saved = verified(ctx.dir, run, 'plan')
  return JSON.stringify(saved) === JSON.stringify(plan) ? run : undefined
}

function reconcileAttempt(ctx: RunContext, record: DispatchBatch, queue: QueueItem[]) {
  if (!record.current) return false
  const { index, id } = record.current
  const item = queue.find((item) => item.index === index)
  check(item, 'Plano inválido')
  const run = reservedRun(ctx, id, item.plan)
  record.executed.push({
    index,
    id: run?.id ?? attemptId(record, index),
    status: run?.status ?? 'interrupted',
    risk: item.risk,
  })
  delete record.current
  return true
}

function resumeBatch(ctx: RunContext, record: DispatchBatch, queue: QueueItem[]) {
  // Never auto-retry an interrupted item. It may already have affected the product.
  const reconciled = reconcileAttempt(ctx, record, queue)
  const { skipped } = record
  const pending = queue.filter((item) => skipped.includes(item.index))
  check(reconciled || pending.length, 'Não há itens pendentes')
  delete record.finished
  return { record, queue: pending }
}

function prepareBatch(ctx: RunContext, input: DispatchInput) {
  const plans = input.template ? expandMatrix(input) : input.plans
  check(Array.isArray(plans) && plans.length > 0 && plans.length <= 30, 'Envie de 1 a 30 planos')
  const queue = validatedQueue(ctx, plans)
  const signature = digest(JSON.stringify(plans))
  const batches = (ctx.state.batches ??= [])
  const existing = batches.find((batch) => batch.signature === signature)
  if (input.resume !== undefined) {
    check(existing && input.resume === existing.id, 'O lote ou o conteúdo mudou')
    return resumeBatch(ctx, existing, queue)
  }
  check(
    !existing,
    'Lote já registrado. Use resume com o ID do lote para executar somente pendências',
  )
  const record: DispatchBatch = {
    id: 'B' + (batches.length + 1),
    signature,
    started: now(),
    executed: [],
    skipped: queue.map((item) => item.index),
  }
  batches.push(record)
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
  check(!remaining(ctx).stop, 'Sessão fechada ou orçamento esgotado')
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
    const attempt = { index, id: attemptId(record, index) }
    record.current = attempt
    record.skipped = queue.map((item) => item.index)
    ctx.flush()
    const execution = linkReservation(ctx, (id) => {
      attempt.id = id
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
