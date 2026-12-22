// Synthetic simulation for development tests only. Its traces come from an in-memory model,
// so they grant no coverage credit and no promotion credit to any real test or product.
import { diagnoseDoctor } from '../../src/modules/automation/diagnostics/doctor.js'
import { evaluateTrace } from '../../src/modules/automation/diagnostics/evidence.js'
import type {
  Batch,
  Scalar,
  Subject,
  Trace,
  TraceEvent,
} from '../../src/modules/automation/diagnostics/types.js'

export const items = ['A', 'B'] as const
type Item = (typeof items)[number]
const initialStock = 5

/** A cancel names its reservation by creation order, starting at one. */
export type Operation = { kind: 'create'; item: Item } | { kind: 'cancel'; reservation: number }

export const defects = ['unsaved-stock', 'double-release', 'neighbor-write', 'lost-update'] as const
export type Variant = 'correct' | (typeof defects)[number]

export const proofs = ['response', 'first-step', 'target-read', 'all-read'] as const
export type Proof = (typeof proofs)[number]

interface Response {
  httpStatus: number
  remaining: number | null
}

function createService(variant: Variant) {
  const stock: Record<Item, number> = { A: initialStock, B: initialStock }
  const stale: Partial<Record<Item, number>> = {}
  const reservations: { item: Item; active: boolean }[] = []

  function write(item: Item, delta: number) {
    const base = variant === 'lost-update' ? (stale[item] ?? stock[item]) : stock[item]
    stale[item] = stock[item]
    stock[item] = base + delta
  }

  function create(item: Item): Response {
    reservations.push({ item, active: true })
    if (variant === 'unsaved-stock') return { httpStatus: 201, remaining: stock[item] - 1 }
    write(item, -1)
    if (variant === 'neighbor-write') write(item === 'A' ? 'B' : 'A', -1)
    return { httpStatus: 201, remaining: stock[item] }
  }

  function cancel(position: number): Response {
    const reservation = reservations[position - 1]
    if (!reservation) return { httpStatus: 404, remaining: null }
    if (reservation.active || variant === 'double-release') write(reservation.item, 1)
    reservation.active = false
    return { httpStatus: 200, remaining: null }
  }

  return {
    apply: (operation: Operation) =>
      operation.kind === 'create' ? create(operation.item) : cancel(operation.reservation),
    read: (item: Item) => stock[item],
  }
}

/** Independent rule: available = initial minus reservations never cancelled, derived from history. */
export function referenceStock(history: readonly Operation[], item: Item) {
  const created: { item: Item; at: number }[] = []
  history.forEach((operation, at) => {
    if (operation.kind === 'create') created.push({ item: operation.item, at })
  })
  const held = created.filter(
    (reservation, index) =>
      reservation.item === item &&
      !history.some(
        (operation, at) =>
          at > reservation.at && operation.kind === 'cancel' && operation.reservation === index + 1,
      ),
  )
  return initialStock - held.length
}

function referenceResponse(history: readonly Operation[]): Response {
  const last = history.at(-1)
  if (last?.kind === 'create')
    return { httpStatus: 201, remaining: referenceStock(history, last.item) }
  const created = history.slice(0, -1).filter(({ kind }) => kind === 'create').length
  const known = last !== undefined && last.reservation <= created
  return { httpStatus: known ? 200 : 404, remaining: null }
}

const stockSubject = (item: Item): Subject => ({
  stage: 'persistence',
  target: '/stock/' + item,
  field: 'quantity',
})

function recorder() {
  const events: TraceEvent[] = []
  let failed: number | undefined
  const observe = (subject: Subject, value: Scalar) => {
    const sequence = events.length + 1
    events.push({ kind: 'observation', sequence, subject, value })
    return { sequence, value }
  }
  /** A hard assertion: the first mismatch ends the trace, as a real runner would. */
  const assertEqual = (actual: ReturnType<typeof observe>, expected: Scalar) => {
    const sequence = events.length + 1
    events.push({
      kind: 'comparison',
      sequence,
      actual: actual.sequence,
      expected: { kind: 'literal', value: expected },
    })
    if (actual.value !== expected) failed = sequence
  }
  return { events, observe, assertEqual, failure: () => failed }
}

/** The operations a proof design actually runs. */
export const executed = (proof: Proof, operations: readonly Operation[]) =>
  proof === 'first-step' ? operations.slice(0, 1) : operations

function assertedItems(proof: Proof, history: readonly Operation[]): readonly Item[] {
  if (proof === 'response') return []
  if (proof === 'all-read') return items
  return items.filter((item) => history.some((op) => op.kind === 'create' && op.item === item))
}

const scope = {
  organization: 'synthetic',
  product: 'stock-simulation',
  environment: 'memory',
  project: 'sensitivity',
  profile: 'unit',
  testRevision: 'rehearsal',
}

/**
 * Run one proof design against one variant. `readBack: false` removes the persisted observation,
 * modelling a test that never looks at the store.
 */
export function run(
  variant: Variant,
  proof: Proof,
  operations: readonly Operation[],
  { readBack = true } = {},
): Trace {
  const service = createService(variant)
  const history = executed(proof, operations)
  const { events, observe, assertEqual, failure } = recorder()
  for (const [index, operation] of history.entries()) {
    const response = service.apply(operation)
    if (proof !== 'response') continue
    const expected = referenceResponse(history.slice(0, index + 1))
    for (const field of ['httpStatus', 'remaining'] as const) {
      if (failure() !== undefined || (field === 'remaining' && expected.remaining === null)) break
      const subject: Subject = { stage: 'api', target: 'response#' + (index + 1), field }
      assertEqual(observe(subject, response[field]), expected[field])
    }
    if (failure() !== undefined) break
  }
  if (readBack && failure() === undefined) {
    const reads = items.map((item) => ({
      item,
      observed: observe(stockSubject(item), service.read(item)),
    }))
    for (const { item, observed } of reads) {
      if (failure() === undefined && assertedItems(proof, history).includes(item))
        assertEqual(observed, referenceStock(history, item))
    }
  }
  const sequence = failure()
  return {
    scope,
    delivery: variant === 'correct' ? 'build-control' : 'build-' + variant,
    attempt: { run: 'R1', caseId: proof, repeat: 0, retry: 0 },
    events,
    terminal: sequence === undefined ? { kind: 'passed' } : { kind: 'failed', sequence },
  }
}

const batch = (trace: Trace, delivery = trace.delivery): Batch => ({
  scope,
  delivery,
  expected: [{ run: 'R1', caseId: trace.attempt.caseId, repeat: 0, retry: 0 }],
  traces: [trace],
})

/** Judge the persisted quantity of one item with the production Test Doctor. */
export function diagnose(
  item: Item,
  history: readonly Operation[],
  baseline: Trace,
  contrast: Trace | Batch,
) {
  return diagnoseDoctor({
    schema: 1,
    reference: { source: 'synthetic-stock-rule', revision: '1' },
    effect: { subject: stockSubject(item), expected: referenceStock(history, item) },
    baseline: batch(baseline),
    // The doctor requires two distinct deliveries, even when both run the correct model.
    contrast:
      'traces' in contrast
        ? contrast
        : batch(
            { ...contrast, delivery: contrast.delivery + '-contrast' },
            contrast.delivery + '-contrast',
          ),
  })
}

/** Summarize what the runner and the doctor saw across the persisted quantities of both items. */
export function judge(
  variant: Variant,
  proof: Proof,
  operations: readonly Operation[],
  options?: { readBack?: boolean },
) {
  const baseline = run('correct', proof, operations, options)
  const contrast = run(variant, proof, operations, options)
  if (!evaluateTrace(baseline) || !evaluateTrace(contrast)) throw new Error('Malformed trace')
  const history = executed(proof, operations)
  const reports = items.map((item) => diagnose(item, history, baseline, contrast))
  const verdict =
    (['demonstrated', 'weakened'] as const).find((wanted) =>
      reports.some((report) => report.verdict === wanted),
    ) ?? 'inconclusive'
  return { baseline, contrast, reports, verdict }
}
