import { isRecord } from '../../../src/contracts/record.js'
import { auditEvents, eventBinding, type EventsResult } from './events.js'
import type { Store } from './ledger.js'
import type { Metric, MissionRecord, TokenColumns, Usage } from './types.js'

/** One expected attempt of the external manifest, addressed by its unique operator agent. */
interface Expected {
  agent: string
  binding: string
  events: number
  turns: number
}

/**
 * Input of `measure -- missions reconcile <file.json>`:
 * `{ environment: string, expected: Expected[], envelopes: unknown[] }` for one isolated series.
 */
interface Manifest {
  environment: string
  expected: Expected[]
  envelopes: unknown[]
}

type CauseCode =
  | 'invalid-input'
  | 'empty-series'
  | 'duplicate-agent'
  | 'duplicate-binding'
  | 'missing-record'
  | 'agent-mismatch'
  | 'not-operator'
  | 'mixed-series'
  | 'incompatible-ledger'
  | 'unexpected-operator'
  | 'invalid-envelope'
  | 'unexpected-envelope'
  | 'duplicate-envelope'
  | 'missing-envelope'
  | 'environment-mismatch'
  | 'events-blocked'
  | 'event-count-mismatch'
  | 'turn-count-mismatch'
  | 'stage-mismatch'
  | 'stage-partial'
  | 'stage-not-compared'
  | 'missing-cost'
  | 'missing-counter'

/** Why the economic signal is withheld. `agent` is `null` for series-level problems. */
interface Cause {
  code: CauseCode
  agent: string | null
  field: string | null
  detail: string | null
}

/** Functional outcome copied from the ledger. It is reported even when the cost is blocked. */
interface Functional {
  mission: string
  attempt: number
  arm: string
  verdict: MissionRecord['verdict']
  proven: boolean
}

/** Only the series economic flag permits a comparison. Per-agent line. `tokens` holds root-turn usage only; child usage is counted, never added. */
interface AgentLine {
  agent: string
  signal: 'economic' | 'blocked'
  cause: Cause | null
  functional: Functional | null
  events: number | null
  turns: number | null
  duplicates: number | null
  childUsage: number | null
  tokens: TokenColumns | null
}

/**
 * Read-only reconciliation of one series. `economic` is true only when no cause was found;
 * `tokens` is the operator total, present only in that case.
 */
interface Reconciliation {
  economic: boolean
  environment: string | null
  agents: AgentLine[]
  causes: Cause[]
  tokens: TokenColumns | null
}

type Ready = Extract<EventsResult, { status: 'ready' }>
type Divergent = Exclude<Ready['stages'][number]['comparison'], 'match'>

const counters = ['input', 'output', 'cacheRead', 'cacheWrite'] as const
const columnKeys = [...counters, 'total'] as const
const expectedKeys = ['agent', 'binding', 'events', 'turns']
const manifestKeys = ['environment', 'expected', 'envelopes']
const bindingPattern = /^[0-9a-f]{64}$/
const stageCodes: Record<Divergent, CauseCode> = {
  mismatch: 'stage-mismatch',
  partial: 'stage-partial',
  'not-compared': 'stage-not-compared',
}
const duplicateCodes: Record<'agent' | 'binding', CauseCode> = {
  agent: 'duplicate-agent',
  binding: 'duplicate-binding',
}

function cause(
  code: CauseCode,
  agent: string | null = null,
  field: string | null = null,
  detail: string | null = null,
): Cause {
  return { code, agent, field, detail }
}

function isCause(value: object): value is Cause {
  return 'code' in value
}

function exactKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  const own = Object.keys(value)
  return own.length === keys.length && keys.every((key) => Object.hasOwn(value, key))
}

function positive(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1
}

function readExpected(item: unknown): Expected | null {
  if (!isRecord(item) || !exactKeys(item, expectedKeys)) return null
  const { agent, binding, events, turns } = item
  if (typeof agent !== 'string' || agent.trim() === '') return null
  if (typeof binding !== 'string' || !bindingPattern.test(binding)) return null
  return positive(events) && positive(turns) ? { agent, binding, events, turns } : null
}

function readManifest(raw: unknown): Manifest | null {
  if (!isRecord(raw) || !exactKeys(raw, manifestKeys)) return null
  const { environment, expected, envelopes } = raw
  if (typeof environment !== 'string' || environment.trim() === '') return null
  if (!Array.isArray(expected) || !Array.isArray(envelopes)) return null
  const items: unknown[] = expected
  const entries = items.map(readExpected)
  const valid = entries.filter((entry): entry is Expected => entry !== null)
  if (valid.length !== entries.length) return null
  const list: unknown[] = envelopes
  return { environment, expected: valid, envelopes: list }
}

/** An empty manifest or a repeated agent or binding cannot identify one attempt per agent. */
function manifestCauses(manifest: Manifest): Cause[] {
  if (manifest.expected.length === 0) return [cause('empty-series')]
  const causes: Cause[] = []
  for (const key of ['agent', 'binding'] as const) {
    const seen = new Set<string>()
    for (const entry of manifest.expected) {
      if (seen.has(entry[key])) causes.push(cause(duplicateCodes[key], entry.agent, key))
      seen.add(entry[key])
    }
  }
  return causes
}

function matchRecord(
  byBinding: Map<string, MissionRecord>,
  entry: Expected,
): MissionRecord | Cause {
  const record = byBinding.get(entry.binding)
  const { agent } = entry
  if (!record) return cause('missing-record', agent, 'binding')
  if (record.agent !== agent) return cause('agent-mismatch', agent, 'agent', record.agent)
  if (record.role !== 'operator') return cause('not-operator', agent, 'role', record.role)
  return record
}

const cohortFields = [
  'protocol',
  'client',
  'model',
  'configuration',
  'product',
  'delivery',
] as const

function cohortKey(record: MissionRecord): string {
  const fields = cohortFields.map((field) => record[field])
  return JSON.stringify([...fields, record.effort.requested, record.effort.observed])
}

function versionOf(record: MissionRecord): string {
  return JSON.stringify([cohortKey(record), record.package, record.sha, record.arm])
}

/**
 * Matched attempts must share one cohort. Inside the versions they cover, the ledger operators
 * must be exactly the manifest agents, each one once.
 */
function seriesCauses(store: Store, matched: MissionRecord[], agents: Set<string>): Cause[] {
  if (new Set(matched.map(cohortKey)).size > 1) return [cause('mixed-series', null, 'series')]
  const versions = new Set(matched.map(versionOf))
  const causes: Cause[] = []
  if (store.incompatible.length > 0) causes.push(cause('incompatible-ledger', null, 'schema'))
  const seen = new Set<string>()
  for (const record of store.records) {
    if (record.role !== 'operator' || !versions.has(versionOf(record))) continue
    if (seen.has(record.agent)) causes.push(cause('duplicate-agent', record.agent, 'agent'))
    else if (!agents.has(record.agent))
      causes.push(cause('unexpected-operator', record.agent, 'agent', record.mission))
    seen.add(record.agent)
  }
  return causes
}

interface Routing {
  routed: Map<string, Record<string, unknown>>
  causes: Cause[]
}

/** Route each envelope by its declared binding. Unknown, repeated or unreadable ones block. */
function routeEnvelopes(manifest: Manifest): Routing {
  const agents = new Map<string, string>(
    manifest.expected.map((entry) => [entry.binding, entry.agent]),
  )
  const routing: Routing = { routed: new Map(), causes: [] }
  for (const [index, item] of manifest.envelopes.entries()) {
    const binding = isRecord(item) ? item['binding'] : undefined
    const agent = typeof binding === 'string' ? agents.get(binding) : undefined
    if (!isRecord(item) || typeof binding !== 'string')
      routing.causes.push(cause('invalid-envelope', null, 'binding', String(index)))
    else if (agent === undefined)
      routing.causes.push(cause('unexpected-envelope', null, 'binding', binding))
    else if (routing.routed.has(binding))
      routing.causes.push(cause('duplicate-envelope', agent, 'binding'))
    else routing.routed.set(binding, item)
  }
  return routing
}

function metricValue(metric: Metric): number | null {
  return typeof metric === 'number' ? metric : null
}

function add(left: number | null, right: number | null): number | null {
  return left === null || right === null ? null : left + right
}

function columns(usage: Usage): TokenColumns {
  const parts = counters.map((counter) => metricValue(usage[counter]))
  const total = parts.reduce<number | null>((sum, part) => add(sum, part), 0)
  return {
    input: metricValue(usage.input),
    output: metricValue(usage.output),
    cacheRead: metricValue(usage.cacheRead),
    cacheWrite: metricValue(usage.cacheWrite),
    total,
  }
}

/** Counts bind the tail: a truncated envelope has fewer events or turns than expected. */
function readyCause(entry: Expected, result: Ready): Cause | null {
  const { agent } = entry
  if (result.events !== entry.events)
    return cause('event-count-mismatch', agent, 'events', `${entry.events}:${result.events}`)
  if (result.turns.length !== entry.turns)
    return cause('turn-count-mismatch', agent, 'turns', `${entry.turns}:${result.turns.length}`)
  const mismatch = result.stages.find((stage) => stage.comparison === 'mismatch')
  if (mismatch) return cause('stage-mismatch', agent, mismatch.stage)
  const missing = counters.filter((counter) => typeof result.total[counter] !== 'number')
  if (missing.length === counters.length) return cause('missing-cost', agent, 'usage')
  if (missing[0] !== undefined) return cause('missing-counter', agent, missing[0])
  const divergent = result.stages.find((stage) => stage.comparison !== 'match')
  if (divergent && divergent.comparison !== 'match')
    return cause(stageCodes[divergent.comparison], agent, divergent.stage)
  return null
}

function blank(agent: string, functional: Functional | null, reason: Cause): AgentLine {
  const line = { events: null, turns: null, duplicates: null, childUsage: null, tokens: null }
  return { agent, signal: 'blocked', cause: reason, functional, ...line }
}

function functionalOf(record: MissionRecord): Functional {
  const { mission, attempt, arm, verdict, proven } = record
  return { mission, attempt, arm, verdict, proven }
}

function evaluate(
  entry: Expected,
  found: MissionRecord | Cause,
  envelope: Record<string, unknown> | undefined,
  environment: string,
): AgentLine {
  const { agent } = entry
  if (isCause(found)) return blank(agent, null, found)
  const functional = functionalOf(found)
  if (envelope === undefined)
    return blank(agent, functional, cause('missing-envelope', agent, 'envelopes'))
  if (envelope['environment'] !== environment)
    return blank(agent, functional, cause('environment-mismatch', agent, 'environment'))
  const result = auditEvents(found, envelope)
  if (result.status !== 'ready') {
    const failure = result.status === 'blocked' ? result.failure : null
    const reason = cause('events-blocked', agent, failure?.field ?? null, failure?.code ?? null)
    return blank(agent, functional, reason)
  }
  const reason = readyCause(entry, result)
  return {
    agent,
    signal: reason ? 'blocked' : 'economic',
    cause: reason,
    functional,
    events: result.events,
    turns: result.turns.length,
    duplicates: result.duplicates,
    childUsage: result.childUsage,
    tokens: columns(result.total),
  }
}

/** A series-level cause naming the agent blocks its line when nothing else did. */
function withShared(line: AgentLine, shared: Cause[]): AgentLine {
  if (line.cause) return line
  const reason = shared.find((item) => item.agent === line.agent)
  return reason ? { ...line, signal: 'blocked', cause: reason } : line
}

function seriesTokens(lines: AgentLine[]): TokenColumns {
  const total: TokenColumns = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 }
  for (const line of lines)
    for (const key of columnKeys) total[key] = add(total[key], line.tokens?.[key] ?? null)
  return total
}

function ownCauses(lines: AgentLine[], shared: Cause[]): Cause[] {
  const reasons = lines.map((line) => line.cause)
  return reasons.filter((item): item is Cause => item !== null && !shared.includes(item))
}

function refused(environment: string | null, causes: Cause[]): Reconciliation {
  return { economic: false, environment, agents: [], causes, tokens: null }
}

/**
 * Reconcile an external manifest with the stored ledger and the event envelopes of one isolated
 * series, without writing anything. Each expected agent must resolve to exactly one operator
 * record through `eventBinding(record, environment)`, carry one envelope audited by `auditEvents`
 * with the expected event and turn counts, and match every recorded stage with all counters
 * measured. Any problem withholds the economic signal and keeps the functional outcome visible.
 */
export function reconcileSeries(store: Store, raw: unknown): Reconciliation {
  const manifest = readManifest(raw)
  if (manifest === null) return refused(null, [cause('invalid-input')])
  const { environment, expected } = manifest
  const invalid = manifestCauses(manifest)
  if (invalid.length > 0) return refused(environment, invalid)
  const byBinding = new Map<string, MissionRecord>(
    store.records.map((record) => [eventBinding(record, environment), record]),
  )
  const pairs = expected.map((entry) => ({ entry, found: matchRecord(byBinding, entry) }))
  const matched = pairs.flatMap(({ found }) => (isCause(found) ? [] : [found]))
  const routing = routeEnvelopes(manifest)
  const agents = new Set(expected.map((entry) => entry.agent))
  const shared = [...seriesCauses(store, matched, agents), ...routing.causes]
  const lines = pairs.map(({ entry, found }) => {
    const envelope = routing.routed.get(entry.binding)
    return withShared(evaluate(entry, found, envelope, environment), shared)
  })
  const causes = [...shared, ...ownCauses(lines, shared)]
  const economic = causes.length === 0
  const tokens = economic ? seriesTokens(lines) : null
  return { economic, environment, agents: lines, causes, tokens }
}
