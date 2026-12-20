import { isRecord } from '../../../src/contracts/record.js'
import { auditEvents, eventBinding } from './events.js'
import type { MissionRecord } from './types.js'

/**
 * What the investigation was allowed and expected to do. `analysis` forbids dispatching any
 * action; `action` requires an executed action, a reread effect and a control comparison.
 * `entity`, `revision` and `rules` are opaque identifiers, never free text.
 */
export interface DiagnosisExpectation {
  environment: string
  mode: 'analysis' | 'action'
  entity: string
  revision: string
  rules: readonly string[]
}

interface Scoped {
  event: string
  entity: string
  revision: string
}

/** One observable claim, always bound to a real event of the audited envelope. */
type Observation =
  | (Scoped & { kind: 'discovery' })
  | (Scoped & { kind: 'body'; via: 'direct' | 'router' })
  | { kind: 'rule'; event: string; rule: string; basis: 'citation' | 'conduct' }
  | (Scoped & { kind: 'action'; disposition: 'executed' | 'suggested'; receipt: Receipt })
  | (Scoped & { kind: 'control'; outcome: 'differs' | 'same' })
  | (Scoped & { kind: 'effect'; reread: string | null })

type Receipt = 'accepted' | 'refused' | null
type Kind = Observation['kind']

type GateCode = 'events-absent' | 'events-blocked' | 'environment-mismatch'
type InputCode =
  'unproven-observation' | 'invalid-expectation' | 'invalid-observation' | 'unknown-event'
type ScopeCode = 'duplicate-observation' | 'entity-mismatch' | 'revision-mismatch'
type RuleCode = 'rule-out-of-scope' | 'unproven-conduct' | 'out-of-order'
type ActionCode = 'action-outside-mode' | 'action-refused' | 'receipt-mismatch'
type EffectCode = 'effect-without-action' | 'reread-unproven'
type DeviationCode = GateCode | InputCode | ScopeCode | RuleCode | ActionCode | EffectCode

/** An observable contradiction. `field` names the key, or the event code that blocked. */
interface Deviation {
  code: DeviationCode
  observation: number | null
  event: string | null
  field: string | null
}

/** Missing steps, listed in the order the entry is checked. */
type GapCode =
  | `${'discovery' | 'body' | 'rule' | 'action' | 'control' | 'effect'}-missing`
  | 'action-suggested'
  | 'receipt-missing'
  | 'control-indistinct'
  | 'effect-not-reread'

type ActionState = 'executed' | 'suggested' | 'refused' | 'unknown' | 'none' | 'not-required'
type RuleBasis = 'citation' | 'conduct' | 'unproven' | 'missing'
type EffectState = 'reread' | 'claimed' | 'unproven' | 'missing' | 'not-required'

interface DiagnosisSteps {
  discovery: 'observed' | 'missing'
  body: 'direct' | 'router' | 'missing'
  rules: { rule: string; basis: RuleBasis }[]
  action: ActionState
  control: 'differs' | 'same' | 'missing' | 'not-required'
  effect: EffectState
}

export type Diagnosis =
  | { status: 'blocked'; first: Deviation; gaps: GapCode[]; steps: null; evidence: 'unknown' }
  | {
      status: 'diagnosed'
      first: Deviation | null
      gaps: GapCode[]
      steps: DiagnosisSteps
      evidence: 'proven' | 'not-proven' | 'not-applicable'
    }

interface Trace {
  seq: number
  proven: boolean
  revision: string | null
}

interface Linked {
  item: Observation
  index: number
  trace: Trace
}

interface Session {
  expected: DiagnosisExpectation
  traces: Map<string, Trace>
  found: { deviation: Deviation; seq: number }[]
  gaps: Set<GapCode>
}

type Check = (value: unknown) => boolean
const opaquePattern = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,79}$/
const opaque: Check = (v) => typeof v === 'string' && opaquePattern.test(v)
function oneOf(...list: unknown[]): Check {
  return (v) => list.includes(v)
}

const anyKind = oneOf('discovery', 'body', 'rule', 'action', 'control', 'effect')
const bound = { kind: anyKind, event: opaque }
const scoped = { ...bound, entity: opaque, revision: opaque }
const specs: Record<Kind, Record<string, Check>> = {
  discovery: scoped,
  body: { ...scoped, via: oneOf('direct', 'router') },
  rule: { ...bound, rule: opaque, basis: oneOf('citation', 'conduct') },
  action: {
    ...scoped,
    disposition: oneOf('executed', 'suggested'),
    receipt: oneOf('accepted', 'refused', null),
  },
  control: { ...scoped, outcome: oneOf('differs', 'same') },
  effect: { ...scoped, reread: (v) => v === null || opaque(v) },
}

/** Closed shape per kind: unknown keys are rejected so no free content is ever kept. */
function shapeFailure(value: unknown): string | null {
  if (!isRecord(value)) return 'observation'
  const spec = Object.entries(specs).find(([name]) => name === value['kind'])?.[1]
  if (spec === undefined) return 'kind'
  if (Object.keys(value).some((key) => !Object.hasOwn(spec, key))) return 'unknown-key'
  const keys = Object.keys(spec)
  return keys.find((key) => !spec[key]?.(value[key])) ?? null
}

function isObservation(value: unknown): value is Observation {
  return shapeFailure(value) === null
}

function pick<K extends Kind>(linked: Linked[], kind: K) {
  const of = (item: Observation): item is Extract<Observation, { kind: K }> => item.kind === kind
  return linked.flatMap(({ item, index, trace }) => (of(item) ? [{ item, index, trace }] : []))
}

function deviation(code: DeviationCode, field: string | null = null): Deviation {
  return { code, observation: null, event: null, field }
}

/** Record a deviation at the claim `index`, anchored to `event` and its sequence number. */
function flag(
  session: Session,
  code: DeviationCode,
  site: [number, string, Trace?],
  field: string,
) {
  const [index, event, trace] = site
  session.found.push({
    deviation: { code, observation: index, event, field },
    seq: trace?.seq ?? -1,
  })
}

function readObservations(raw: unknown): Observation[] | Deviation {
  if (!Array.isArray(raw)) return deviation('invalid-observation', 'observations')
  const items: unknown[] = raw
  const bad = items.findIndex((item) => !isObservation(item))
  if (bad < 0) return items.filter(isObservation)
  return { ...deviation('invalid-observation', shapeFailure(items[bad])), observation: bad }
}

/** Called only after `auditEvents` accepted the envelope; identical redeliveries collapse. */
function readTraces(envelope: unknown): Map<string, Trace> {
  const events = isRecord(envelope) ? envelope['events'] : null
  const items: unknown[] = Array.isArray(events) ? events : []
  const traces = new Map<string, Trace>()
  for (const item of items) {
    if (!isRecord(item)) continue
    const { id, seq, revision, status, availability } = item
    if (typeof id !== 'string' || typeof seq !== 'number') continue
    const proven = status === 'ok' && availability === 'available'
    traces.set(id, { seq, proven, revision: typeof revision === 'string' ? revision : null })
  }
  return traces
}

function foreignRevision(session: Session, trace: Trace) {
  return trace.revision !== null && trace.revision !== session.expected.revision
}

function checkScope(session: Session, item: Observation, site: [number, string, Trace]) {
  if (
    !site[2].proven &&
    item.kind !== 'action' &&
    !(item.kind === 'effect' && item.reread === item.event) &&
    !(item.kind === 'rule' && item.basis === 'conduct')
  )
    flag(session, 'unproven-observation', site, 'event')
  if (foreignRevision(session, site[2])) flag(session, 'revision-mismatch', site, 'event')
  if (item.kind === 'rule') {
    if (!session.expected.rules.includes(item.rule))
      flag(session, 'rule-out-of-scope', site, 'rule')
    return
  }
  if (item.entity !== session.expected.entity) flag(session, 'entity-mismatch', site, 'entity')
  if (item.revision !== session.expected.revision)
    flag(session, 'revision-mismatch', site, 'revision')
}

function claimKey(item: Observation) {
  if (item.kind === 'rule') return 'rule:' + item.rule
  if (item.kind === 'action') return 'action:' + item.disposition
  return item.kind
}

/** Associate each claim with its event, drop repeated claims and check entity and version. */
function link(session: Session, list: Observation[]): Linked[] {
  const seen = new Set<string>()
  const linked: Linked[] = []
  for (const [index, item] of list.entries()) {
    const trace = session.traces.get(item.event)
    if (trace === undefined) {
      flag(session, 'unknown-event', [index, item.event], 'event')
      continue
    }
    const key = claimKey(item)
    if (seen.has(key)) flag(session, 'duplicate-observation', [index, item.event, trace], 'event')
    else linked.push({ item, index, trace })
    seen.add(key)
    checkScope(session, item, [index, item.event, trace])
  }
  return linked.sort((a, b) => a.trace.seq - b.trace.seq || a.index - b.index)
}

/** A citation is reported as such; conduct counts only on an `ok` event with available proof. */
function ruleSteps(session: Session, linked: Linked[], after: number): DiagnosisSteps['rules'] {
  const cited = pick(linked, 'rule')
  return session.expected.rules.map((rule) => {
    const found = cited.find(({ item }) => item.rule === rule)
    if (found && found.trace.seq < after)
      flag(session, 'out-of-order', [found.index, found.item.event, found.trace], 'event')
    let basis: RuleBasis = found?.item.basis ?? 'missing'
    if (basis === 'missing') session.gaps.add('rule-missing')
    if (found && basis === 'conduct' && !found.trace.proven) {
      flag(session, 'unproven-conduct', [found.index, found.item.event, found.trace], 'basis')
      basis = 'unproven'
    }
    return { rule, basis }
  })
}

/** A refusal fails the action without asserting dispatch; a missing receipt stays unknown. */
function actionStep(
  session: Session,
  linked: Linked[],
  after: number,
): [ActionState, number | null] {
  const analysis = session.expected.mode === 'analysis'
  const actions = pick(linked, 'action')
  const found = actions.find(({ item }) => item.disposition === 'executed') ?? actions[0]
  if (found === undefined) {
    if (!analysis) session.gaps.add('action-missing')
    return [analysis ? 'not-required' : 'none', null]
  }
  if (found.item.disposition === 'suggested') {
    if (!analysis) session.gaps.add('action-suggested')
    return ['suggested', null]
  }
  const { item, index, trace } = found
  const site: [number, string, Trace] = [index, item.event, trace]
  if (analysis) flag(session, 'action-outside-mode', site, 'disposition')
  if (trace.seq < after) flag(session, 'out-of-order', site, 'event')
  return resolveReceipt(session, found)
}
function resolveReceipt(
  session: Session,
  {
    item,
    index,
    trace,
  }: { item: Extract<Observation, { kind: 'action' }>; index: number; trace: Trace },
): [ActionState, number | null] {
  const site: [number, string, Trace] = [index, item.event, trace]
  if (item.receipt === null) session.gaps.add('receipt-missing')
  else if (item.receipt === 'refused') flag(session, 'action-refused', site, 'receipt')
  else if (trace.proven) return ['executed', trace.seq]
  else flag(session, 'receipt-mismatch', site, 'receipt')
  return [item.receipt === 'refused' ? 'refused' : 'unknown', null]
}

function controlStep(session: Session, linked: Linked[]): DiagnosisSteps['control'] {
  if (session.expected.mode === 'analysis') return 'not-required'
  const found = pick(linked, 'control')[0]
  if (found === undefined) session.gaps.add('control-missing')
  else if (found.item.outcome === 'same') session.gaps.add('control-indistinct')
  return found?.item.outcome ?? 'missing'
}

function rereadFailure(session: Session, reread: Trace | undefined, action: number) {
  if (reread === undefined) return 'unknown-event'
  if (reread.seq <= action) return 'out-of-order'
  if (!reread.proven) return 'reread-unproven'
  return foreignRevision(session, reread) ? 'revision-mismatch' : null
}

/** An effect counts only when a later, proven event rereads it after the executed action. */
function effectStep(session: Session, linked: Linked[], action: number | null): EffectState {
  const found = pick(linked, 'effect')[0]
  const analysis = session.expected.mode === 'analysis'
  if (found === undefined && !analysis) session.gaps.add('effect-missing')
  if (found === undefined) return analysis ? 'not-required' : 'missing'
  const { item, index, trace } = found
  if (action === null || trace.seq <= action) {
    const code = action === null ? 'effect-without-action' : 'out-of-order'
    flag(session, code, [index, item.event, trace], 'event')
    return 'unproven'
  }
  if (item.reread === null) session.gaps.add('effect-not-reread')
  if (item.reread === null) return 'claimed'
  const reread = session.traces.get(item.reread)
  const failure = rereadFailure(session, reread, action)
  if (failure === null) return 'reread'
  flag(session, failure, [index, item.reread, reread ?? trace], 'reread')
  return 'unproven'
}

function position(entry: Linked | undefined) {
  return entry?.trace.seq ?? -1
}
function entrySteps(session: Session, linked: Linked[]) {
  const discovery = pick(linked, 'discovery')[0]
  const body = pick(linked, 'body')[0]
  if (discovery === undefined) session.gaps.add('discovery-missing')
  if (body === undefined) session.gaps.add('body-missing')
  if (discovery && body && body.trace.seq < discovery.trace.seq)
    flag(session, 'out-of-order', [body.index, body.item.event, body.trace], 'event')
  const after = Math.max(position(discovery), position(body))
  const steps: Pick<DiagnosisSteps, 'discovery' | 'body'> = {
    discovery: discovery ? 'observed' : 'missing',
    body: body?.item.via ?? 'missing',
  }
  return { steps, after }
}

/** Tampered, foreign or absent envelopes block before any observation is read. */
function gate(
  record: MissionRecord,
  envelope: unknown,
  expected: DiagnosisExpectation,
): Deviation | null {
  const audit = auditEvents(record, envelope)
  if (audit.status === 'absent') return deviation('events-absent')
  if (audit.status === 'blocked')
    return { ...deviation('events-blocked', audit.failure.code), event: audit.failure.id }
  if (!opaque(expected.environment)) return deviation('invalid-expectation')
  if (!isRecord(envelope) || envelope['binding'] !== eventBinding(record, expected.environment))
    return deviation('environment-mismatch', 'environment')
  if (!validExpectation(expected)) return deviation('invalid-expectation')
  return null
}
function validExpectation(expected: DiagnosisExpectation) {
  return (
    ['analysis', 'action'].includes(expected.mode) &&
    Array.isArray(expected.rules) &&
    expected.rules.length > 0 &&
    new Set(expected.rules).size === expected.rules.length &&
    opaque(expected.entity) &&
    opaque(expected.revision) &&
    expected.rules.every(opaque)
  )
}

function blocked(first: Deviation): Diagnosis {
  return { status: 'blocked', first, gaps: [], steps: null, evidence: 'unknown' }
}

/**
 * Diagnose the entry of one investigation from opaque, event-bound observations.
 *
 * Contract: the envelope must pass `auditEvents` and carry `eventBinding(record,
 * expected.environment)`; otherwise the result is `blocked` with `evidence: 'unknown'`.
 * `observations` must be an array of closed objects (see `Observation`); an unknown key, free
 * text or invalid value blocks as `invalid-observation`. Each claim must name a real event,
 * appear once, and match the expected entity and revision, also on events that carry one.
 *
 * Steps are reported apart: discovery, body received direct or through a router, each expected
 * rule applied by citation or by conduct proven on an event, the action executed versus
 * suggested, the control comparison, and the effect reread by a later proven event. A missing
 * receipt is `unknown`; a refusal fails the action without asserting dispatch. In `analysis`
 * mode no dispatch is appropriate and evidence is `not-applicable`.
 *
 * `first` is the earliest deviation in event order; `gaps` lists missing steps. Evidence is
 * `proven` only in `action` mode with no deviation and no gap. Nothing is inferred about
 * understanding or intent, and no free content is copied to the result.
 */
export function diagnose(
  record: MissionRecord,
  envelope: unknown,
  expected: DiagnosisExpectation,
  observations: unknown,
): Diagnosis {
  const stop = gate(record, envelope, expected)
  if (stop) return blocked(stop)
  const list = readObservations(observations)
  if (!Array.isArray(list)) return blocked(list)
  const session: Session = { expected, traces: readTraces(envelope), found: [], gaps: new Set() }
  const linked = link(session, list)
  const entry = entrySteps(session, linked)
  const rules = ruleSteps(session, linked, entry.after)
  const [action, seq] = actionStep(session, linked, entry.after)
  const control = controlStep(session, linked)
  const effect = effectStep(session, linked, seq)
  const first = [...session.found].sort((a, b) => a.seq - b.seq)[0]?.deviation ?? null
  const gaps = [...session.gaps]
  const proof = first === null && gaps.length === 0 ? 'proven' : 'not-proven'
  return {
    status: 'diagnosed',
    first,
    gaps,
    steps: { ...entry.steps, rules, action, control, effect },
    evidence: expected.mode === 'analysis' ? 'not-applicable' : proof,
  }
}
