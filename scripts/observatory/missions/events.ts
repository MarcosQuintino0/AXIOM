import { createHash } from 'node:crypto'

import { isRecord } from '../../../src/contracts/record.js'
import { type Metric, type MissionRecord, type Stage, stages, type Usage } from './types.js'

/**
 * Optional engineering contract for the events of one attempt, separate from `qa-mission/1`.
 * It carries opaque identifiers and measurements only, never prompts, outputs or file content.
 * See `auditEvents` for the rules. `MissionRecord` stays the source of identity.
 */
export const eventsSchema = 'qa-mission-events/1'

const counters = ['input', 'output', 'cacheRead', 'cacheWrite'] as const
type Counter = (typeof counters)[number]

/** Counters as reported by the client. `null` means the counter was not measured. */
type RawUsage = Record<Counter, number | null>

interface MissionEvent {
  id: string
  seq: number
  turn: number
  call: string | null
  parent: string | null
  stage: Stage
  clock: 'observed' | 'imported'
  origin: 'manual' | 'history' | 'query' | 'result' | 'summary' | 'detail' | 'answer' | 'unknown'
  at: string
  durationMs: number | null
  tool: string | null
  source: 'model' | 'tool' | 'client' | 'human'
  revision: string | null
  bytes: number | null
  repeat: number
  reason: string | null
  status: 'ok' | 'error' | 'cancelled' | 'timeout'
  exit: number | null
  proof: string | null
  availability: 'available' | 'withheld' | 'lost'
  reset: boolean
  usage: RawUsage | null
}

type UsageMode = 'incremental' | 'cumulative'

/** Bind the envelope to the closed mission identity, including its study arm and client. */
export function eventBinding(record: MissionRecord, environment: string): string {
  const identifiers = [
    record.schema,
    record.protocol,
    record.sha,
    record.package,
    record.client,
    record.model,
    record.effort.requested,
    record.effort.observed,
    record.configuration,
    record.product,
    record.delivery,
    record.family,
    record.mission,
    record.arm,
    record.pair,
    record.attempt,
    record.agent,
    record.role,
    record.date,
    environment,
  ]
  return createHash('sha256').update(JSON.stringify(identifiers)).digest('hex')
}

interface Header {
  binding: string
  schema: typeof eventsSchema
  mission: string
  attempt: number
  agent: string
  environment: string
  usageMode: UsageMode
  events: unknown[]
}

type EventCode =
  | 'invalid-format'
  | 'unknown-version'
  | 'unexpected-field'
  | 'missing-field'
  | 'invalid-field'
  | 'identity-mismatch'
  | 'empty-events'
  | 'conflicting-duplicate'
  | 'duplicate-seq'
  | 'sequence-gap'
  | 'missing-root'
  | 'out-of-order'
  | 'orphan-parent'
  | 'missing-reason'
  | 'proof-unavailable'
  | 'unexpected-reset'
  | 'counter-regression'
  | 'transport-loss'

/** First blocking problem. `id` is the event involved, or `null` at batch level. */
interface EventFailure {
  code: EventCode
  id: string | null
  field: string | null
}

interface TurnDelta {
  turn: number
  usage: Usage
}

type StageComparison = 'match' | 'mismatch' | 'partial' | 'not-compared'

interface StageDelta {
  stage: Stage
  events: number
  durationMs: Metric
  usage: Usage | 'not-measured'
  comparison: StageComparison
}

/**
 * `absent` keeps legacy records valid without events. `blocked` reports the first failure and
 * is never a QA fault. `ready` gives per-turn deltas of root events; child usage is counted
 * apart and never summed. Unmeasured values stay as gaps, never as zero.
 */
export type EventsResult =
  | { status: 'absent'; qaFault: false }
  | { status: 'blocked'; qaFault: false; failure: EventFailure }
  | {
      status: 'ready'
      qaFault: false
      mission: string
      attempt: number
      environment: string
      usageMode: UsageMode
      events: number
      duplicates: number
      childUsage: number
      turns: TurnDelta[]
      total: Usage
      stages: StageDelta[]
    }

type Check = (value: unknown) => boolean

const opaquePattern = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,79}$/
const instantPattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/

const opaque: Check = (v) => typeof v === 'string' && opaquePattern.test(v)
const text: Check = (v) => typeof v === 'string' && v.trim() !== ''
const integer: Check = (v) => typeof v === 'number' && Number.isSafeInteger(v)
const count: Check = (v) => integer(v) && Number(v) >= 0
const instant: Check = (v) =>
  typeof v === 'string' &&
  instantPattern.test(v) &&
  !Number.isNaN(Date.parse(v)) &&
  new Date(v).toISOString().slice(0, 19) === v.slice(0, 19)
const oneOf =
  (list: readonly string[]): Check =>
  (v) =>
    typeof v === 'string' && list.includes(v)
const nullable =
  (check: Check): Check =>
  (v) =>
    v === null || check(v)

const usageSpec: Record<Counter, Check> = {
  input: nullable(count),
  output: nullable(count),
  cacheRead: nullable(count),
  cacheWrite: nullable(count),
}

const eventSpec: Record<keyof MissionEvent, Check> = {
  id: opaque,
  seq: count,
  turn: (v) => count(v) && Number(v) >= 1,
  call: nullable(opaque),
  parent: nullable(opaque),
  stage: oneOf(stages),
  clock: oneOf(['observed', 'imported']),
  origin: oneOf(['manual', 'history', 'query', 'result', 'summary', 'detail', 'answer', 'unknown']),
  at: instant,
  durationMs: nullable(count),
  tool: nullable(opaque),
  source: oneOf(['model', 'tool', 'client', 'human']),
  revision: nullable(opaque),
  bytes: nullable(count),
  repeat: count,
  reason: nullable(opaque),
  status: oneOf(['ok', 'error', 'cancelled', 'timeout']),
  exit: nullable(integer),
  proof: nullable(opaque),
  availability: oneOf(['available', 'withheld', 'lost']),
  reset: (v) => typeof v === 'boolean',
  usage: nullable((v) => isRecord(v) && shapeFailure(v, usageSpec) === null),
}

const headerSpec: Record<keyof Header, Check> = {
  schema: (v) => v === eventsSchema,
  binding: opaque,
  mission: text,
  attempt: count,
  agent: text,
  environment: opaque,
  usageMode: oneOf(['incremental', 'cumulative']),
  events: Array.isArray,
}

const canonicalKeys = [...Object.keys(eventSpec), ...counters].sort()

function fail(code: EventCode, id: string | null = null, field: string | null = null) {
  return { code, id, field }
}

function isFailure(value: object): value is EventFailure {
  return 'code' in value
}

/** Closed schema: no unknown keys, every key present and valid. */
function shapeFailure(value: Record<string, unknown>, spec: Record<string, Check>) {
  const extra = Object.keys(value).find((key) => !Object.hasOwn(spec, key))
  if (extra !== undefined) return fail('unexpected-field', null, extra)
  for (const [key, check] of Object.entries(spec)) {
    if (!Object.hasOwn(value, key)) return fail('missing-field', null, key)
    if (!check(value[key])) return fail('invalid-field', null, key)
  }
  return null
}

function conforms<T extends object>(
  value: Record<string, unknown>,
  spec: Record<keyof T, Check>,
): value is T & Record<string, unknown> {
  return shapeFailure(value, spec) === null
}

function readHeader(record: MissionRecord, raw: unknown): Header | EventFailure {
  if (!isRecord(raw)) return fail('invalid-format')
  if (raw['schema'] !== eventsSchema) return fail('unknown-version', null, 'schema')
  if (!conforms<Header>(raw, headerSpec))
    return shapeFailure(raw, headerSpec) ?? fail('invalid-format')
  const header = raw
  for (const key of ['mission', 'attempt', 'agent'] as const)
    if (header[key] !== record[key]) return fail('identity-mismatch', null, key)
  if (header.binding !== eventBinding(record, header.environment))
    return fail('identity-mismatch', null, 'binding')
  if (header.events.length === 0) return fail('empty-events', null, 'events')
  return header
}

/** Identical redeliveries are dropped and counted; a reused id with other content blocks. */
interface Read {
  list: MissionEvent[]
  duplicates: number
}

function readEvents(items: unknown[]): Read | EventFailure {
  const seen = new Map<string, { event: MissionEvent; key: string }>()
  let duplicates = 0
  for (const item of items) {
    if (!isRecord(item)) return fail('invalid-format', null, 'events')
    if (!conforms<MissionEvent>(item, eventSpec)) {
      const shape = shapeFailure(item, eventSpec) ?? fail('invalid-format')
      return { ...shape, id: opaque(item['id']) ? String(item['id']) : null }
    }
    const event = item
    const key = JSON.stringify(event, canonicalKeys)
    const previous = seen.get(event.id)
    if (previous === undefined) seen.set(event.id, { event, key })
    else if (previous.key === key) duplicates += 1
    else return fail('conflicting-duplicate', event.id, null)
  }
  const list = [...seen.values()].map((entry) => entry.event).sort((a, b) => a.seq - b.seq)
  return { list, duplicates }
}

function orderFailure(event: MissionEvent, index: number, before: MissionEvent | undefined) {
  if (before?.seq === event.seq) return fail('duplicate-seq', event.id, 'seq')
  if (event.seq !== index) return fail('sequence-gap', event.id, 'seq')
  if (event.turn > (before?.turn ?? 0) + 1) return fail('sequence-gap', event.id, 'turn')
  if (!before) return null
  if (before.clock !== event.clock) return fail('out-of-order', event.id, 'clock')
  if (event.turn < before.turn) return fail('out-of-order', event.id, 'turn')
  if (Date.parse(event.at) < Date.parse(before.at)) return fail('out-of-order', event.id, 'at')
  return null
}

function relationFailure(event: MissionEvent, earlier: Set<string>) {
  if (event.parent !== null && !earlier.has(event.parent))
    return fail('orphan-parent', event.id, 'parent')
  if (event.parent === null && event.source !== 'model' && event.usage !== null)
    return fail('invalid-field', event.id, 'usage')
  if (event.availability === 'lost') return fail('transport-loss', event.id, 'availability')
  if (event.repeat > 0 && event.reason === null) return fail('missing-reason', event.id, 'reason')
  if ((event.proof !== null) !== (event.availability === 'available'))
    return fail('proof-unavailable', event.id, 'proof')
  return null
}

/** Sequence numbers start at zero with no holes; turn and instant never go back. */
function chainFailure(list: MissionEvent[]): EventFailure | null {
  const earlier = new Set<string>()
  for (const [index, event] of list.entries()) {
    if (event.turn !== list[index - 1]?.turn) earlier.clear()
    const failure = orderFailure(event, index, list[index - 1]) ?? relationFailure(event, earlier)
    if (failure) return failure
    earlier.add(event.id)
  }
  const covered = new Set(list.filter(counterOwner).map((event) => event.turn))
  const missing = list.find((event) => !covered.has(event.turn))
  return missing ? fail('missing-root', missing.id, 'turn') : null
}

function sum(left: Metric, right: Metric): Metric {
  if (typeof left !== 'number' || typeof right !== 'number') return 'not-measured'
  return Number.isSafeInteger(left + right) ? left + right : 'not-measured'
}

function addUsage(left: Usage | undefined, right: Usage): Usage {
  if (left === undefined) return { ...right }
  return {
    input: sum(left.input, right.input),
    output: sum(left.output, right.output),
    cacheRead: sum(left.cacheRead, right.cacheRead),
    cacheWrite: sum(left.cacheWrite, right.cacheWrite),
  }
}

interface Measured {
  event: MissionEvent
  delta: Usage | undefined
}

function zeros(): RawUsage {
  return { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }
}

function nextDelta(
  usage: RawUsage,
  previous: RawUsage,
  mode: UsageMode,
  id: string,
): Usage | EventFailure {
  const delta: Usage = { ...unmeasured }
  for (const counter of counters) {
    const value = usage[counter]
    if (mode === 'cumulative') {
      const before = previous[counter]
      if (value !== null && before !== null && value < before)
        return fail('counter-regression', id, counter)
      delta[counter] = value === null || before === null ? 'not-measured' : value - before
      previous[counter] = value
    } else delta[counter] = value ?? 'not-measured'
  }
  return delta
}

function counterOwner(event: MissionEvent) {
  return event.source === 'model' && event.parent === null
}

/**
 * Incremental values are deltas already. Cumulative values are running totals from zero; a
 * decrease needs `reset: true`, and an unmeasured counter leaves the next delta unknown.
 * Only root events count; child events must not reset and their usage is never added.
 */
function measure(list: MissionEvent[], mode: UsageMode): Measured[] | EventFailure {
  let previous: RawUsage = zeros()
  const measured: Measured[] = []
  for (const event of list) {
    if (event.reset && (mode === 'incremental' || !counterOwner(event)))
      return fail('unexpected-reset', event.id, 'reset')
    if (event.reset) previous = zeros()
    if (!counterOwner(event)) {
      measured.push({ event, delta: undefined })
      continue
    }
    if (event.usage === null) {
      previous = { input: null, output: null, cacheRead: null, cacheWrite: null }
      measured.push({ event, delta: unmeasured })
      continue
    }
    const delta = nextDelta(event.usage, previous, mode, event.id)
    if (isFailure(delta)) return delta
    measured.push({ event, delta })
  }
  return measured
}

function compare(measured: Usage | undefined, recorded: Usage | undefined): StageComparison {
  if (!measured || !recorded) return 'not-compared'
  const pairs = counters.filter(
    (counter) => typeof measured[counter] === 'number' && typeof recorded[counter] === 'number',
  )
  if (pairs.some((counter) => measured[counter] !== recorded[counter])) return 'mismatch'
  if (pairs.length === counters.length) return 'match'
  return pairs.length > 0 ? 'partial' : 'not-compared'
}

function stageDeltas(record: MissionRecord, measured: Measured[]): StageDelta[] {
  return stages.flatMap((stage) => {
    const recorded = record.stages.find((item) => item.stage === stage)
    const own = measured.filter(({ event }) => event.stage === stage && event.parent === null)
    if (!recorded && own.length === 0) return []
    let usage: Usage | undefined
    let durationMs: Metric = own.length > 0 ? 0 : 'not-measured'
    for (const { event, delta } of own) {
      if (delta) usage = addUsage(usage, delta)
      durationMs = sum(durationMs, event.durationMs ?? 'not-measured')
    }
    const comparison = compare(usage, recorded?.usage)
    return [{ stage, events: own.length, durationMs, usage: usage ?? 'not-measured', comparison }]
  })
}

const unmeasured: Usage = {
  input: 'not-measured',
  output: 'not-measured',
  cacheRead: 'not-measured',
  cacheWrite: 'not-measured',
}

/**
 * Validate the optional events of one attempt against its record and derive per-turn cost
 * deltas and per-stage comparisons. Missing events (`null` or `undefined`) are a legacy record,
 * not a failure. Any other problem blocks with the first failure, never attributed to the QA.
 */
export function auditEvents(record: MissionRecord, raw: unknown): EventsResult {
  if (raw === undefined || raw === null) return { status: 'absent', qaFault: false }
  const header = readHeader(record, raw)
  if (isFailure(header)) return { status: 'blocked', qaFault: false, failure: header }
  const read = readEvents(header.events)
  if (isFailure(read)) return { status: 'blocked', qaFault: false, failure: read }
  const chain = chainFailure(read.list)
  if (chain) return { status: 'blocked', qaFault: false, failure: chain }
  const checked = measure(read.list, header.usageMode)
  if (isFailure(checked)) return { status: 'blocked', qaFault: false, failure: checked }
  const turns = new Map<number, Usage>()
  for (const { event, delta } of checked)
    if (delta) turns.set(event.turn, addUsage(turns.get(event.turn), delta))
  let total: Usage | undefined
  for (const usage of turns.values()) total = addUsage(total, usage)
  return {
    status: 'ready',
    qaFault: false,
    mission: header.mission,
    attempt: header.attempt,
    environment: header.environment,
    usageMode: header.usageMode,
    events: read.list.length,
    duplicates: read.duplicates,
    childUsage: read.list.filter((event) => event.parent !== null && event.usage !== null).length,
    turns: [...turns].map(([turn, usage]) => ({ turn, usage })),
    total: total ?? { ...unmeasured },
    stages: stageDeltas(record, checked),
  }
}
