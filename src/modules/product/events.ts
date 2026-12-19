import { isRecord } from '../../contracts/record.js'

/**
 * Event recommendations (phase B) and a bounded autonomy rehearsal (phase C).
 * Pure and I/O-free: nothing is written and no account is used. The only callback
 * invoked is the injected clock; getters on inputs may run while they are validated.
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

/** A task must point to a phase B recommendation through `eventId`. */
interface SimulatedTask extends ProductScope {
  id: string
  eventId: string
  mission: string
  operation: string
  target: string
  cost: number
}

/** Expected queue shape; items are still validated at runtime as `unknown`. */
export type QueueItem = { type: 'task'; task: unknown } | { type: 'shutdown'; reason: string }

type Decision =
  | 'started'
  | 'invalid-state'
  | 'no-policy'
  | 'invalid-policy'
  | 'invalid-task'
  | 'clock-invalid'
  | 'not-recommended'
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
  grantKey?: string
  mode: 'rehearsal' | 'recommend'
  shutdown: boolean
  spent: number
  started: readonly string[]
  history: readonly LogEntry[]
  scope: ProductScope
  recommended: readonly string[]
  costs: Readonly<Record<string, number>>
}

interface RehearsalSummary {
  matrix: Readonly<Partial<Record<Decision, number>>>
  started: number
  interruptions: readonly LogEntry[]
  triggered: 0
  externalWrites: 0
}

interface ReportBinding {
  scope: ProductScope
  ids: readonly string[]
  costs: Readonly<Record<string, number>>
}

/** Injected time source in epoch milliseconds; never read implicitly. */
type Clock = () => number

const kinds: readonly string[] = ['ticket', 'merge', 'failure']
const maxText = 200
const maxReason = 500
const maxAmount = 1_000_000
/** Money is compared in integer micro-units to avoid binary rounding (0.1 + 0.2). */
const unit = 1_000_000

/** Only reports built by `recommendEvents` can open a rehearsal (phase C after B). */
const reports = new WeakMap<object, ReportBinding>()
/** Only states built by this module are accepted, so callers cannot forge spent or history. */
const rehearsals = new WeakSet<RehearsalState>()

function text(value: unknown, max = maxText): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= max
}

function amount(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= maxAmount
}

function instant(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function units(value: number): number {
  return Math.round(value * unit)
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
  const { product, version } = value
  return { id, kind, product, version, sequence, change, reason, cost }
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

function sealReport(
  recommendations: Recommendation[],
  excluded: ExcludedEvent[],
  scope: ProductScope,
): RecommendationReport {
  const actions: ActionCount = {
    recommended: recommendations.length,
    excluded: excluded.length,
    triggered: 0,
    externalWrites: 0,
  }
  const report = Object.freeze({
    recommendations: Object.freeze(recommendations),
    excluded: Object.freeze(excluded),
    actions: Object.freeze(actions),
  })
  const bound = Object.freeze({ product: scope.product, version: scope.version })
  const ids = Object.freeze(recommendations.map((item) => item.eventId))
  const costs = Object.freeze(
    Object.fromEntries(recommendations.map((item) => [item.eventId, item.cost])),
  )
  reports.set(report, Object.freeze({ scope: bound, ids, costs }))
  return report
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
  return sealReport(recommendations, excluded, scope)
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
  const { id, eventId: source, mission, operation, target, cost } = value
  if (!text(id) || !text(source) || !text(mission) || !text(operation) || !text(target)) {
    return null
  }
  if (!amount(cost)) return null
  const { product, version } = value
  return { id, eventId: source, mission, operation, target, cost, product, version }
}

function readClock(clock: Clock, history: readonly LogEntry[]): number | null {
  if (typeof clock !== 'function') return null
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

function register(state: RehearsalState): RehearsalState {
  rehearsals.add(state)
  return state
}

function assertRehearsal(state: RehearsalState): void {
  if (!rehearsals.has(state)) throw new TypeError('state must come from createRehearsal')
}

/** Fresh rehearsal bound to a phase B report: nothing started, nothing spent, empty history. */
export function createRehearsal(report: unknown): RehearsalState {
  const binding = isRecord(report) ? reports.get(report) : undefined
  if (!binding) throw new TypeError('rehearsal requires a report from recommendEvents')
  const state: RehearsalState = Object.freeze({
    mode: 'rehearsal',
    shutdown: false,
    spent: 0,
    started: Object.freeze([]),
    history: Object.freeze([]),
    scope: binding.scope,
    recommended: binding.ids,
    costs: binding.costs,
  })
  return register(state)
}

function charge(state: RehearsalState, task: SimulatedTask) {
  return units(Math.max(task.cost, state.costs[task.eventId] ?? task.cost))
}

function authorize(
  state: RehearsalState,
  policy: AutonomyPolicy,
  task: SimulatedTask,
  at: number,
): Decision {
  if (at < policy.grantedAt) return 'not-yet-valid'
  if (at >= policy.expiresAt) return 'expired'
  const inScope = sameScope(task, policy) && sameScope(task, state.scope)
  if (!inScope || task.mission !== policy.mission) return 'out-of-scope'
  if (task.operation !== policy.operation || task.target !== policy.target) return 'not-permitted'
  if (state.started.includes(task.id)) return 'duplicate'
  if (units(state.spent) + charge(state, task) > units(policy.budget)) return 'budget-exhausted'
  return 'started'
}

/**
 * Decide one simulated task without side effects. Order: state, mode, shutdown,
 * policy presence, policy shape, clock, task shape, recommendation, then the grant.
 */
export function decide(
  state: RehearsalState,
  policy: unknown,
  task: unknown,
  at: number | null,
): Decision {
  if (!rehearsals.has(state)) return 'invalid-state'
  if (state.mode === 'recommend') return 'recommend-only'
  if (state.shutdown) return 'shut-down'
  if (policy === undefined || policy === null) return 'no-policy'
  const grant = parsePolicy(policy)
  if (!grant || (state.grantKey && state.grantKey !== JSON.stringify(grant)))
    return 'invalid-policy'
  if (!instant(at)) return 'clock-invalid'
  const parsed = parseTask(task)
  if (!parsed) return 'invalid-task'
  if (!state.recommended.includes(parsed.eventId)) return 'not-recommended'
  return authorize(state, grant, parsed, at)
}

type Entry = Omit<LogEntry, 'index'>

function append(
  state: RehearsalState,
  entry: Entry,
  patch: Partial<RehearsalState> = {},
): RehearsalState {
  const logged = Object.freeze({ ...entry, index: state.history.length })
  const next: RehearsalState = Object.freeze({
    ...state,
    ...patch,
    history: Object.freeze([...state.history, logged]),
  })
  assertRehearsal(state)
  rehearsals.delete(state)
  return register(next)
}

function taskId(task: unknown): string | null {
  return isRecord(task) && text(task.id) ? task.id : null
}

type ReadItem = { shutdown: true; reason: unknown } | { shutdown: false; task: unknown }

/** Unknown or malformed items become a task that fails validation; shutdown always wins. */
function readItem(item: unknown): ReadItem {
  if (!isRecord(item)) return { shutdown: false, task: null }
  const type = item.type
  if (type === 'shutdown') {
    try {
      return { shutdown: true, reason: item.reason }
    } catch {
      return { shutdown: true, reason: 'unreadable' }
    }
  }
  const task = type === 'task' ? item.task : null
  return { shutdown: false, task: isRecord(task) ? { ...task } : null }
}

/** Simulate one queue item. A start only records the decision; nothing is executed. */
export function submit(
  state: RehearsalState,
  policy: unknown,
  item: unknown,
  clock: Clock,
): RehearsalState {
  assertRehearsal(state)
  const at = readClock(clock, state.history)
  let read: ReadItem
  try {
    read = readItem(item)
  } catch {
    read = { shutdown: false, task: null }
  }
  if (read.shutdown) {
    const note = text(read.reason, maxReason) ? read.reason : 'unspecified'
    const entry: Entry = { at, taskId: null, kind: 'shutdown', spent: state.spent, note }
    return append(state, entry, { shutdown: true })
  }
  let grant: unknown
  try {
    grant = isRecord(policy) ? { ...policy } : policy
  } catch {
    grant = {}
  }
  return applyItem(state, grant, read.task, at)
}

function applyItem(
  state: RehearsalState,
  policy: unknown,
  snapshot: unknown,
  at: number | null,
): RehearsalState {
  const decision = decide(state, policy, snapshot, at)
  const task = parseTask(snapshot)
  const id = taskId(snapshot)
  if (decision !== 'started' || !task) {
    return append(state, { at, taskId: id, kind: decision, spent: state.spent, note: null })
  }
  const spent = (units(state.spent) + charge(state, task)) / unit
  const started = Object.freeze([...state.started, task.id])
  const entry: Entry = { at, taskId: task.id, kind: 'started', spent, note: null }
  return append(state, entry, { spent, started, grantKey: JSON.stringify(parsePolicy(policy)) })
}

/** Simulate a whole queue in order on a rehearsal opened from a phase B report. */
export function runQueue(
  policy: unknown,
  items: unknown,
  clock: Clock,
  state: RehearsalState,
): RehearsalState {
  assertRehearsal(state)
  if (!Array.isArray(items)) throw new TypeError('items must be an array')
  const list: readonly unknown[] = items
  const step = (current: RehearsalState, item: unknown) => submit(current, policy, item, clock)
  return list.reduce(step, state)
}

/** Fall back to recommendations: stop new starts and keep the full history. */
export function revertToRecommendations(state: RehearsalState, clock: Clock): RehearsalState {
  assertRehearsal(state)
  const at = readClock(clock, state.history)
  const entry: Entry = { at, taskId: null, kind: 'reverted', spent: state.spent, note: null }
  return append(state, entry, { mode: 'recommend', shutdown: true })
}

/** Permission matrix and interruption log derived from the history. */
export function summarize(state: RehearsalState): RehearsalSummary {
  assertRehearsal(state)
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
