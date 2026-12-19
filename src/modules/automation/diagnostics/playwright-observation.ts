import { isRecord } from '../../../core/shared/assertions.js'
import { strictJson } from '../json.js'
import type { Operand, Reference, Scalar, Scope, Subject, TraceEvent } from './types.js'

/** Scalar business values. `null` is never accepted as an observed or expected operand. */
type Value = string | number | boolean

/** One decoded `qa-observation` attachment, bound to its criterion, scope and delivery. */
export interface QaObservation {
  criterion: Reference
  scope: Scope
  delivery: string
  subject: Subject
  actual: Value | null
  expected: Value
  controlBefore?: Value
  controlAfter?: Value
}

/** An observation that can be replayed as hard comparisons without inventing operands. */
export type SufficientObservation = QaObservation & { actual: Value }

export type Decoded = { observation: QaObservation } | { gap: string }

type Row = Record<string, unknown>

const observationName = 'qa-observation'
const maxBodyLength = 64 * 1024
const base64 = /^[A-Za-z0-9+/]+={0,2}$/u
const requiredKeys = ['criterion', 'scope', 'delivery', 'channel', 'path', 'actual', 'expected']
const optionalKeys = ['controlBefore', 'controlAfter']
const scopeKeys = ['organization', 'product', 'environment', 'project', 'profile', 'testRevision']

/** Accept an object only when it holds every required key and nothing undeclared. */
export function exact(value: unknown, required: string[], optional: string[] = []): value is Row {
  if (!isRecord(value)) return false
  return (
    required.every((key) => Object.hasOwn(value, key)) &&
    Object.keys(value).every((key) => required.includes(key) || optional.includes(key))
  )
}

/** A trimmed, bounded identity label compatible with the Forensics manifest. */
export function label(value: unknown): value is string {
  return (
    typeof value === 'string' && value.length > 0 && value.length <= 500 && value.trim() === value
  )
}

function isValue(input: unknown): input is Value {
  if (typeof input === 'string') return input.length <= 2000
  return typeof input === 'boolean' || (typeof input === 'number' && Number.isFinite(input))
}

function readScope(input: unknown): Scope | undefined {
  if (!exact(input, scopeKeys)) return undefined
  const { organization, product, environment, project, profile, testRevision } = input
  if (
    label(organization) &&
    label(product) &&
    label(environment) &&
    label(project) &&
    label(profile) &&
    label(testRevision)
  )
    return { organization, product, environment, project, profile, testRevision }
  return undefined
}

function readCriterion(input: unknown): Reference | undefined {
  if (!exact(input, ['source', 'revision'])) return undefined
  const { source, revision } = input
  return label(source) && label(revision) ? { source, revision } : undefined
}

function segment(part: unknown) {
  if (typeof part === 'string') return part.length > 0 && part.length <= 100
  return typeof part === 'number' && Number.isSafeInteger(part) && part >= 0
}

/** Encode the JSON path losslessly, so `rows.0` and `rows[0]` never share a subject. */
function pathField(input: unknown): string | undefined {
  if (!Array.isArray(input) || input.length === 0 || input.length > 32) return undefined
  const parts: unknown[] = input
  if (!parts.every(segment)) return undefined
  const field = JSON.stringify(parts)
  return field.length <= 400 ? field : undefined
}

function stageOf(channel: unknown): 'api' | 'ui' | undefined {
  if (channel === 'api' || channel === 'ui') return channel
  return undefined
}

/** `undefined` when absent, `null` when present but not a scalar business value. */
function controlValue(input: unknown): Value | undefined | null {
  if (input === undefined) return undefined
  return isValue(input) ? input : null
}

/** The subject's target is the criterion source; its field is the encoded JSON path. */
function readIdentity(raw: Row) {
  const criterion = readCriterion(raw.criterion)
  const scope = readScope(raw.scope)
  const field = pathField(raw.path)
  const stage = stageOf(raw.channel)
  const { delivery } = raw
  if (!criterion || !scope || !field || !stage || !label(delivery)) return undefined
  return { criterion, scope, delivery, subject: { stage, target: criterion.source, field } }
}

/** Decode the closed observation contract. Missing operands are reported, never filled in. */
function parseObservation(raw: unknown): Decoded {
  if (!exact(raw, requiredKeys, optionalKeys)) return { gap: 'playwright-observation-shape' }
  const identity = readIdentity(raw)
  if (!identity) return { gap: 'playwright-observation-identity' }
  const { expected } = raw
  if (!isValue(expected)) return { gap: 'playwright-expected-missing' }
  const actual = raw.actual === null ? undefined : controlValue(raw.actual)
  const before = controlValue(raw.controlBefore)
  const after = controlValue(raw.controlAfter)
  if (actual === null || before === null || after === null)
    return { gap: 'playwright-observation-value' }
  return {
    observation: {
      ...identity,
      actual: actual ?? null,
      expected,
      ...(before !== undefined && { controlBefore: before }),
      ...(after !== undefined && { controlAfter: after }),
    },
  }
}

function decodeBody(body: unknown): unknown {
  if (
    typeof body !== 'string' ||
    body.length > maxBodyLength ||
    body.length % 4 !== 0 ||
    !base64.test(body)
  )
    return undefined
  try {
    return strictJson(Buffer.from(body, 'base64').toString('utf8'))
  } catch {
    return undefined
  }
}

function readAttachment(attachment: Row): Decoded {
  if (attachment.contentType !== 'application/json')
    return { gap: 'playwright-observation-content-type' }
  const decoded = decodeBody(attachment.body)
  if (decoded === undefined) return { gap: 'playwright-observation-body' }
  return parseObservation(decoded)
}

/** Read every `qa-observation` attachment of one result in report order; others are ignored. */
export function readAttachments(input: unknown): Decoded[] | undefined {
  if (input === undefined) return []
  if (!Array.isArray(input) || input.length > 100) return undefined
  const attachments: unknown[] = input
  if (!attachments.every(isRecord)) return undefined
  return attachments.filter((attachment) => attachment.name === observationName).map(readAttachment)
}

/** Name the first reason an observation cannot support a comparison. */
export function insufficiency(observation: QaObservation): string | undefined {
  if (observation.actual === null) return 'playwright-actual-missing'
  if ((observation.controlBefore === undefined) !== (observation.controlAfter === undefined))
    return 'playwright-control-incomplete'
  return undefined
}

/** Narrow observations only after checking all operands. */
export function isSufficient(observation: QaObservation): observation is SufficientObservation {
  return insufficiency(observation) === undefined
}

function observe(events: TraceEvent[], subject: Subject, value: Scalar) {
  const sequence = events.length + 1
  events.push({ kind: 'observation', sequence, subject, value })
  return sequence
}

function compare(events: TraceEvent[], actual: number, expected: Operand) {
  events.push({ kind: 'comparison', sequence: events.length + 1, actual, expected })
}

/**
 * Replay each observation as the runner's hard assertions: the control after the action must
 * equal the control before it, then the actual value must equal the criterion's expected value.
 */
export function eventsFor(observations: SufficientObservation[]): TraceEvent[] {
  const events: TraceEvent[] = []
  for (const entry of observations) {
    const { subject, controlBefore, controlAfter } = entry
    const control = (suffix: string) => ({
      ...subject,
      field: `${subject.field}#control-${suffix}`,
    })
    const before =
      controlBefore === undefined ? undefined : observe(events, control('before'), controlBefore)
    const actual = observe(events, subject, entry.actual)
    if (before !== undefined && controlAfter !== undefined) {
      const after = observe(events, control('after'), controlAfter)
      compare(events, after, { kind: 'observed', sequence: before })
    }
    compare(events, actual, { kind: 'literal', value: entry.expected })
  }
  return events
}
