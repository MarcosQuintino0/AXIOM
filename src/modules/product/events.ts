import { isRecord } from '../../contracts/record.js'

/**
 * Event recommendations (phase B) and a bounded autonomy rehearsal (phase C).
 * Pure and I/O-free: no callbacks run, nothing is written, no account is used.
 */

type EventKind = 'ticket' | 'merge' | 'failure'

/** Product slice that bounds every event, policy and task. */
interface ProductScope {
  product: string
  version: string
}

interface ProductEvent extends ProductScope {
  id: string
  kind: EventKind
  sequence: number
  change: string
  reason: string
  cost: number
}

/** Advice only; `execution` is always `none`. */
interface Recommendation {
  eventId: string
  origin: EventKind
  change: string
  reason: string
  cost: number
  execution: 'none'
}

type Exclusion = 'invalid' | 'out-of-scope' | 'duplicate' | 'out-of-order'

interface ExcludedEvent {
  eventId: string | null
  reason: Exclusion
}

interface ActionCount {
  recommended: number
  excluded: number
  triggered: 0
  externalWrites: 0
}

interface RecommendationReport {
  recommendations: readonly Recommendation[]
  excluded: readonly ExcludedEvent[]
  actions: ActionCount
}

/** The only grant the rehearsal accepts: reading the local lab for one mission. */
interface AutonomyPolicy extends ProductScope {
  mission: string
  operation: 'lab-read'
  target: 'lab'
  grantedAt: number
  expiresAt: number
  budget: number
}

interface SimulatedTask extends ProductScope {
  id: string
  mission: string
  operation: string
  target: string
  cost: number
}

export type QueueItem = { type: 'task'; task: unknown } | { type: 'shutdown'; reason: string }

type Decision =
  | 'started'
  | 'no-policy'
  | 'invalid-policy'
  | 'invalid-task'
  | 'clock-invalid'
  | 'not-yet-valid'
  | 'expired'
  | 'out-of-scope'
  | 'not-permitted'
  | 'duplicate'
  | 'budget-exhausted'
  | 'shut-down'
  | 'recommend-only'

type LogKind = Decision | 'shutdown' | 'reverted'

interface LogEntry {
  index: number
  at: number | null
  taskId: string | null
  kind: LogKind
  spent: number
  note: string | null
}

interface RehearsalState {
  mode: 'rehearsal' | 'recommend'
  shutdown: boolean
  spent: number
  started: readonly string[]
  history: readonly LogEntry[]
}

interface RehearsalSummary {
  matrix: Readonly<Partial<Record<Decision, number>>>
  started: number
  interruptions: readonly LogEntry[]
  triggered: 0
  externalWrites: 0
}

/** Injected time source in epoch milliseconds; never read implicitly. */
type Clock = () => number

const kinds: readonly string[] = ['ticket', 'merge', 'failure']
const maxText = 200
const maxReason = 500

function text(value: unknown, max = maxText): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= max
}

function amount(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
}

function instant(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function validScope(value: unknown): value is ProductScope {
  return isRecord(value) && text(value.product) && text(value.version)
}

function sameScope(left: ProductScope, right: ProductScope): boolean {
  return left.product === right.product && left.version === right.version
}

function isKind(kind: string): kind is EventKind {
  return kinds.includes(kind)
}

function parseEvent(value: unknown): ProductEvent | null {
  if (!isRecord(value) || !validScope(value)) return null
  const { id, kind, sequence, change, reason, cost } = value
  if (!text(id) || typeof kind !== 'string' || !isKind(kind)) return null
  if (!instant(sequence) || !text(change) || !text(reason, maxReason) || !amount(cost)) return null
  return {
    id,
    kind,
    product: value.product,
    version: value.version,
    sequence,
    change,
    reason,
    cost,
  }
}

function eventId(value: unknown): string | null {
  return isRecord(value) && text(value.id) ? value.id : null
}

interface Seen {
  ids: Set<string>
  changes: Set<string>
  last: number
}

function classify(event: ProductEvent | null, scope: ProductScope, seen: Seen): Exclusion | null {
  if (!event) return 'invalid'
  if (!sameScope(event, scope)) return 'out-of-scope'
  if (seen.ids.has(event.id) || seen.changes.has(event.change)) return 'duplicate'
  if (event.sequence <= seen.last) return 'out-of-order'
  return null
}

function toRecommendation(event: ProductEvent): Recommendation {
  const { id, kind, change, reason, cost } = event
  return Object.freeze({ eventId: id, origin: kind, change, reason, cost, execution: 'none' })
}

/**
 * Turn tickets, merges and failures into at most one recommendation per valid change.
 * Arrival order is authoritative; nothing is executed or written.
 */
export function recommendEvents(events: unknown, scope: unknown): RecommendationReport {
  if (!Array.isArray(events)) throw new TypeError('events must be an array')
  if (!validScope(scope)) throw new TypeError('scope requires product and version')
  const seen: Seen = { ids: new Set(), changes: new Set(), last: -1 }
  const recommendations: Recommendation[] = []
  const excluded: ExcludedEvent[] = []
  for (const raw of events) {
    const event = parseEvent(raw)
    const reason = classify(event, scope, seen)
    if (reason || !event) {
      excluded.push(Object.freeze({ eventId: eventId(raw), reason: reason ?? 'invalid' }))
      continue
    }
    seen.ids.add(event.id)
    seen.changes.add(event.change)
    seen.last = event.sequence
    recommendations.push(toRecommendation(event))
  }
  const actions: ActionCount = {
    recommended: recommendations.length,
    excluded: excluded.length,
    triggered: 0,
    externalWrites: 0,
  }
  return Object.freeze({
    recommendations: Object.freeze(recommendations),
    excluded: Object.freeze(excluded),
    actions: Object.freeze(actions),
  })
}

/** Accept only an explicit, well-formed, lab-read grant with a positive window. */
export function parsePolicy(value: unknown): AutonomyPolicy | null {
  if (!isRecord(value) || !validScope(value) || !text(value.mission)) return null
  const { operation, target, grantedAt, expiresAt, budget } = value
  if (operation !== 'lab-read' || target !== 'lab') return null
  if (!instant(grantedAt) || !instant(expiresAt) || expiresAt <= grantedAt) return null
  if (!amount(budget)) return null
  const { product, version, mission } = value
  return { product, version, mission, operation, target, grantedAt, expiresAt, budget }
}

function parseTask(value: unknown): SimulatedTask | null {
  if (!isRecord(value) || !validScope(value)) return null
  const { id, mission, operation, target, cost } = value
  if (!text(id) || !text(mission) || !text(operation) || !text(target) || !amount(cost)) {
    return null
  }
  return { id, mission, operation, target, cost, product: value.product, version: value.version }
}

function readClock(clock: Clock, history: readonly LogEntry[]): number | null {
  let at: unknown
  try {
    at = clock()
  } catch {
    return null
  }
  if (!instant(at)) return null
  const previous = history.findLast((entry) => entry.at !== null)?.at ?? 0
  return at >= previous ? at : null
}

/** Fresh rehearsal: no task started, nothing spent, empty history. */
export function createRehearsal(): RehearsalState {
  return Object.freeze({
    mode: 'rehearsal',
    shutdown: false,
    spent: 0,
    started: Object.freeze([]),
    history: Object.freeze([]),
  })
}

function gate(state: RehearsalState, policy: unknown, at: number | null): Decision | null {
  if (state.mode === 'recommend') return 'recommend-only'
  if (state.shutdown) return 'shut-down'
  if (policy === undefined || policy === null) return 'no-policy'

  if (at === null) return 'clock-invalid'
  return null
}

function authorize(
  state: RehearsalState,
  policy: AutonomyPolicy,
  task: SimulatedTask,
  at: number,
): Decision {
  if (at < policy.grantedAt) return 'not-yet-valid'
  if (at >= policy.expiresAt) return 'expired'
  if (!sameScope(task, policy) || task.mission !== policy.mission) return 'out-of-scope'
  if (task.operation !== policy.operation || task.target !== policy.target) return 'not-permitted'
  if (state.started.includes(task.id)) return 'duplicate'
  if (state.spent + task.cost > policy.budget) return 'budget-exhausted'
  return 'started'
}

/** Decide one simulated task without side effects. */
export function decide(
  state: RehearsalState,
  policy: unknown,
  task: unknown,
  at: number | null,
): Decision {
  const blocked = gate(state, policy, at)
  if (blocked) return blocked
  const parsed = parseTask(task)
  if (!parsed) return 'invalid-task'
  const grant = parsePolicy(policy)
  if (!grant) return 'invalid-policy'
  if (at === null) return 'clock-invalid'
  return authorize(state, grant, parsed, at)
}

function append(
  state: RehearsalState,
  entry: Omit<LogEntry, 'index'>,
  patch: Partial<RehearsalState> = {},
): RehearsalState {
  const logged = Object.freeze({ ...entry, index: state.history.length })
  return Object.freeze({
    ...state,
    ...patch,
    history: Object.freeze([...state.history, logged]),
  })
}

function taskId(task: unknown): string | null {
  return isRecord(task) && text(task.id) ? task.id : null
}

/** Simulate one queue item. A start only records the decision; no callback runs. */
export function submit(
  state: RehearsalState,
  policy: unknown,
  item: QueueItem,
  clock: Clock,
): RehearsalState {
  const at = readClock(clock, state.history)
  if (item.type === 'shutdown') {
    const note = text(item.reason, maxReason) ? item.reason : 'unspecified'
    const entry = { at, taskId: null, kind: 'shutdown' as const, spent: state.spent, note }
    return append(state, entry, { shutdown: true })
  }
  const task = parseTask(item.task)
  const decision = decide(state, policy, task, at)
  const id = taskId(item.task)
  if (decision !== 'started' || id === null || !task) {
    return append(state, { at, taskId: id, kind: decision, spent: state.spent, note: null })
  }
  const spent = state.spent + task.cost
  const started = Object.freeze([...state.started, id])
  return append(state, { at, taskId: id, kind: 'started', spent, note: null }, { spent, started })
}

/** Simulate a whole queue in order, starting from a fresh or existing rehearsal. */
export function runQueue(
  policy: unknown,
  items: readonly QueueItem[],
  clock: Clock,
  state: RehearsalState = createRehearsal(),
): RehearsalState {
  return items.reduce((current, item) => submit(current, policy, item, clock), state)
}

/** Fall back to recommendations: stop new starts and keep the full history. */
export function revertToRecommendations(state: RehearsalState, clock: Clock): RehearsalState {
  const at = readClock(clock, state.history)
  const entry = { at, taskId: null, kind: 'reverted' as const, spent: state.spent, note: null }
  return append(state, entry, { mode: 'recommend', shutdown: true })
}

/** Permission matrix and interruption log derived from the history. */
export function summarize(state: RehearsalState): RehearsalSummary {
  const matrix: Partial<Record<Decision, number>> = {}
  for (const entry of state.history) {
    if (entry.kind === 'shutdown' || entry.kind === 'reverted') continue
    matrix[entry.kind] = (matrix[entry.kind] ?? 0) + 1
  }
  const interruptions = state.history.filter(
    (entry) => entry.kind === 'shutdown' || entry.kind === 'reverted',
  )
  return Object.freeze({
    matrix: Object.freeze(matrix),
    started: state.started.length,
    interruptions: Object.freeze(interruptions),
    triggered: 0,
    externalWrites: 0,
  })
}
