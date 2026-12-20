import { isRecord } from '../../../src/contracts/record.js'

/** Physical channel through which an instruction document was requested. */
type ReceptionVia = 'skill' | 'manual'

/**
 * One opaque fact emitted by the client receiver, in event order. Every value is an opaque
 * identifier or a closed literal; free text is rejected.
 *
 * - `catalog`: a listing that names the document. It proves discovery only, never that the
 *   description was received or used.
 * - `request`: a document asked for on one via, keyed by `request` within that via. `expected`
 *   is the hash of the bytes the origin should deliver for `revision`.
 * - `return`: the answer to one request, matched by `via` and `request`, never by position.
 *   `received` is the hash of the delivered bytes. `origin: 'forwarded'` must name in `relay`
 *   a proven event between the request and the return; `direct` requires `relay: null`.
 * - `citation`: a rule cited on its own later child event, after the body arrived.
 */
type ReceptionFact =
  | { kind: 'catalog'; event: string; entity: string; revision: string }
  | {
      kind: 'request'
      event: string
      via: ReceptionVia
      request: string
      entity: string
      revision: string
      expected: string
    }
  | {
      kind: 'return'
      event: string
      via: ReceptionVia
      request: string
      revision: string
      decision: 'allow' | 'deny' | 'absent'
      received: string | null
      complete: boolean
      origin: 'direct' | 'forwarded'
      relay: string | null
    }
  | { kind: 'citation'; event: string; rule: string }

type RequestFact = Extract<ReceptionFact, { kind: 'request' }>
type ReturnFact = Extract<ReceptionFact, { kind: 'return' }>
type CitationFact = Extract<ReceptionFact, { kind: 'citation' }>

/** Observations accepted by `diagnose`; citations never become `conduct`. */
type ReceptionObservation =
  | { kind: 'discovery'; event: string; entity: string; revision: string }
  | { kind: 'body'; event: string; via: 'direct' | 'router'; entity: string; revision: string }
  | { kind: 'rule'; event: string; rule: string; basis: 'citation' }

/** Outcome of one request on one via. Only `received` can yield the body. */
type ViaState =
  | 'pending'
  | 'received'
  | 'denied'
  | 'absent'
  | 'out-of-order'
  | 'unproven'
  | 'version-mismatch'
  | 'partial'
  | 'hash-mismatch'
  | 'forward-unproven'
  | 'contradicted'

interface ViaReport {
  via: ReceptionVia
  request: string
  state: ViaState
  /** Event of the first return judged for this request, or `null` while pending. */
  event: string | null
  /** Identical redeliveries of the request or of its return, collapsed without new claims. */
  redeliveries: number
  /** Whether this return produced the single body observation. */
  body: boolean
}

type ReceptionIssueCode =
  | 'invalid-fact'
  | 'unknown-event'
  | 'unordered-fact'
  | 'orphan-return'
  | 'contradictory-replay'
  | 'citation-without-body'
  | 'citation-shared-event'
  | 'citation-on-root'
  | 'citation-early'

/** `fact` is the annex index; `event` is omitted when the fact failed validation. */
interface ReceptionIssue {
  code: ReceptionIssueCode
  fact: number | null
  event: string | null
}

export interface Reception {
  status: 'received' | 'rejected'
  observations: ReceptionObservation[]
  vias: ViaReport[]
  issues: ReceptionIssue[]
}

interface Trace {
  seq: number
  proven: boolean
  root: boolean
}

interface Entry {
  request: RequestFact
  answer: ReturnFact | null
  report: ViaReport
}

interface Ledger {
  traces: Map<string, Trace>
  entries: Map<string, Entry>
  issues: ReceptionIssue[]
  discovery: ReceptionObservation | null
  citations: { fact: CitationFact; index: number }[]
  used: Set<string>
}

type Test = (value: unknown) => boolean
const idPattern = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,79}$/
const id: Test = (value) => typeof value === 'string' && idPattern.test(value)
const maybeId: Test = (value) => value === null || id(value)
const among =
  (...allowed: unknown[]): Test =>
  (value) =>
    allowed.includes(value)
const via = among('skill', 'manual')

const shapes = new Map<string, Record<string, Test>>([
  ['catalog', { kind: among('catalog'), event: id, entity: id, revision: id }],
  [
    'request',
    {
      kind: among('request'),
      event: id,
      via,
      request: id,
      entity: id,
      revision: id,
      expected: id,
    },
  ],
  [
    'return',
    {
      kind: among('return'),
      event: id,
      via,
      request: id,
      revision: id,
      decision: among('allow', 'deny', 'absent'),
      received: maybeId,
      complete: among(true, false),
      origin: among('direct', 'forwarded'),
      relay: maybeId,
    },
  ],
  ['citation', { kind: among('citation'), event: id, rule: id }],
])

/** Closed shape: every declared key present and valid, and no other key. */
function isFact(value: unknown): value is ReceptionFact {
  if (!isRecord(value)) return false
  if (typeof value['kind'] !== 'string') return false
  const shape = shapes.get(value['kind'])
  if (shape === undefined) return false
  const declared = Object.entries(shape)
  if (Object.keys(value).length !== declared.length) return false
  return declared.every(([key, test]) => Object.hasOwn(value, key) && test(value[key]))
}

/** Index the events of an envelope that `auditEvents` already accepted. */
function indexEvents(envelope: unknown): Map<string, Trace> {
  const traces = new Map<string, Trace>()
  const events = isRecord(envelope) ? envelope['events'] : null
  if (!Array.isArray(events)) return traces
  const list: unknown[] = events
  for (const event of list) {
    if (!isRecord(event) || typeof event['id'] !== 'string') continue
    if (typeof event['seq'] !== 'number') continue
    traces.set(event['id'], {
      seq: event['seq'],
      proven: event['status'] === 'ok' && event['availability'] === 'available',
      root: event['parent'] === null,
    })
  }
  return traces
}

function issue(code: ReceptionIssueCode, fact: number | null, event: string | null) {
  return { code, fact, event }
}

/** Validate shape, event existence and non-decreasing event order of the whole annex. */
function checkFacts(raw: unknown, traces: Map<string, Trace>): ReceptionFact[] | ReceptionIssue {
  if (!Array.isArray(raw)) return issue('invalid-fact', null, null)
  const items: unknown[] = raw
  const facts: ReceptionFact[] = []
  let last = -1
  for (const [index, item] of items.entries()) {
    if (!isFact(item)) return issue('invalid-fact', index, null)
    const trace = traces.get(item.event)
    if (trace === undefined) return issue('unknown-event', index, item.event)
    if (trace.seq < last) return issue('unordered-fact', index, item.event)
    last = trace.seq
    facts.push(item)
  }
  return facts
}

/** Content of a fact apart from the event carrying it, used to compare replays. */
function signature(fact: ReceptionFact): string {
  const pairs = Object.entries(fact).filter(([key]) => key !== 'event')
  return JSON.stringify(pairs.sort(([a], [b]) => a.localeCompare(b)))
}

function keyOf(fact: RequestFact | ReturnFact) {
  return `${fact.via}/${fact.request}`
}

function contradict(ledger: Ledger, entry: Entry, index: number, event: string) {
  entry.report.state = 'contradicted'
  entry.report.body = false
  ledger.issues.push(issue('contradictory-replay', index, event))
}

function onRequest(ledger: Ledger, fact: RequestFact, index: number) {
  const entry = ledger.entries.get(keyOf(fact))
  if (entry === undefined) {
    const report: ViaReport = {
      via: fact.via,
      request: fact.request,
      state: 'pending',
      event: null,
      redeliveries: 0,
      body: false,
    }
    ledger.entries.set(keyOf(fact), { request: fact, answer: null, report })
  } else if (signature(entry.request) === signature(fact)) entry.report.redeliveries += 1
  else contradict(ledger, entry, index, fact.event)
}

function onReturn(ledger: Ledger, fact: ReturnFact, index: number) {
  const entry = ledger.entries.get(keyOf(fact))
  if (entry === undefined) {
    ledger.issues.push(issue('orphan-return', index, fact.event))
    return
  }
  if (entry.report.state === 'contradicted') return
  if (entry.answer !== null) {
    if (signature(entry.answer) !== signature(fact)) {
      contradict(ledger, entry, index, fact.event)
      return
    }
    entry.report.redeliveries += 1
    if (
      entry.report.state === 'received' ||
      judge(ledger.traces, entry.request, fact) !== 'received'
    )
      return
  }
  acceptReturn(ledger, entry, fact)
}
function acceptReturn(ledger: Ledger, entry: Entry, fact: ReturnFact) {
  entry.answer = fact
  entry.report.event = fact.event
  entry.report.state = judge(ledger.traces, entry.request, fact)
}

function seqOf(traces: Map<string, Trace>, event: string) {
  return traces.get(event)?.seq ?? -1
}

/** Classify one return against its request; checks run in a fixed, documented order. */
function judge(traces: Map<string, Trace>, request: RequestFact, answer: ReturnFact): ViaState {
  const asked = seqOf(traces, request.event)
  const back = traces.get(answer.event)
  if (back === undefined || back.seq <= asked) return 'out-of-order'
  if (answer.decision === 'deny') return 'denied'
  if (answer.decision === 'absent') return 'absent'
  if (!back.proven) return 'unproven'
  if (answer.revision !== request.revision) return 'version-mismatch'
  if (!answer.complete || answer.received === null) return 'partial'
  if (answer.received !== request.expected) return 'hash-mismatch'
  return relayed(traces, answer, asked, back.seq) ? 'received' : 'forward-unproven'
}

/** A forwarded body counts only with a proven relay strictly between request and return. */
function relayed(traces: Map<string, Trace>, answer: ReturnFact, asked: number, back: number) {
  if (answer.origin === 'direct') return answer.relay === null
  const relay = answer.relay === null ? undefined : traces.get(answer.relay)
  return relay !== undefined && relay.proven && relay.seq > asked && relay.seq < back
}

function record(ledger: Ledger, fact: ReceptionFact, index: number) {
  if (fact.kind === 'citation') {
    ledger.citations.push({ fact, index })
    return
  }
  ledger.used.add(fact.event)
  if (fact.kind === 'request') onRequest(ledger, fact, index)
  else if (fact.kind === 'return') onReturn(ledger, fact, index)
  else if (ledger.discovery === null) {
    const { event, entity, revision } = fact
    ledger.discovery = { kind: 'discovery', event, entity, revision }
  }
}

/** The earliest fully received return, across both vias, yields the only body claim. */
function firstBody(ledger: Ledger): ReceptionObservation | null {
  const received = [...ledger.entries.values()].filter((entry) => entry.report.state === 'received')
  const order = (entry: Entry) => seqOf(ledger.traces, entry.report.event ?? '')
  const [entry] = received.sort((a, b) => order(a) - order(b))
  if (entry === undefined || entry.answer === null) return null
  entry.report.body = true
  const { entity, revision } = entry.request
  const via = entry.answer.origin === 'direct' ? 'direct' : 'router'
  return { kind: 'body', event: entry.answer.event, via, entity, revision }
}

function citationFailure(
  ledger: Ledger,
  fact: CitationFact,
  body: ReceptionObservation | null,
): ReceptionIssueCode | null {
  if (body === null) return 'citation-without-body'
  if (ledger.used.has(fact.event)) return 'citation-shared-event'
  const trace = ledger.traces.get(fact.event)
  if (trace === undefined || trace.root) return 'citation-on-root'
  return trace.seq > seqOf(ledger.traces, body.event) ? null : 'citation-early'
}

/** One citation per rule, kept only on its own later child event; never `conduct`. */
function citations(ledger: Ledger, body: ReceptionObservation | null): ReceptionObservation[] {
  const cited = new Set<string>()
  return ledger.citations.flatMap(({ fact, index }) => {
    const failure = citationFailure(ledger, fact, body)
    if (failure !== null) ledger.issues.push(issue(failure, index, fact.event))
    if (failure !== null || cited.has(fact.rule)) return []
    cited.add(fact.rule)
    ledger.used.add(fact.event)
    const rule: ReceptionObservation = {
      kind: 'rule',
      event: fact.event,
      rule: fact.rule,
      basis: 'citation',
    }
    return [rule]
  })
}

/**
 * Turn the receiver annex of one attempt into observations for `diagnose`, without changing
 * the mission or event schemas (ADR 0050).
 *
 * Contract: `envelope` must already have passed `auditEvents`; this function only indexes its
 * events by id. `facts` must be an array of closed `ReceptionFact` objects in non-decreasing
 * event order, each naming an event of the envelope. Otherwise the whole annex is `rejected`
 * with one issue and no observation, and no value of the invalid fact is echoed.
 *
 * Skill and manual vias are kept apart; each return is matched to its request by via and id.
 * An identical replay is collapsed into `redeliveries`; a replay with different content marks
 * the request `contradicted` and withdraws it. The body is emitted once, for the earliest
 * return that is allowed, proven, of the requested revision, complete and hash-equal, also
 * when only the manual via was used. A forwarded body is `router` only with a proven relay.
 *
 * A catalog yields discovery only. A citation yields a `citation` rule only on its own child
 * event after the body; it never proves that the rule was applied. Receiving the body neither
 * authenticates the producer nor substitutes the origin's byte and authorization checks.
 */
export function receive(envelope: unknown, facts: unknown): Reception {
  const traces = indexEvents(envelope)
  const checked = checkFacts(facts, traces)
  if (!Array.isArray(checked))
    return { status: 'rejected', observations: [], vias: [], issues: [checked] }
  const ledger: Ledger = {
    traces,
    entries: new Map(),
    issues: [],
    discovery: null,
    citations: [],
    used: new Set(),
  }
  checked.forEach((fact, index) => record(ledger, fact, index))
  const body = firstBody(ledger)
  const rules = citations(ledger, body)
  const present = (item: ReceptionObservation | null): item is ReceptionObservation => item !== null
  const observations = [ledger.discovery, body, ...rules].filter(present)
  observations.sort((a, b) => seqOf(traces, a.event) - seqOf(traces, b.event))
  const vias = [...ledger.entries.values()].map((entry) => entry.report)
  return { status: 'received', observations, vias, issues: ledger.issues }
}
