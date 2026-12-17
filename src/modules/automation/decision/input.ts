import { isRecord, requireThat as check } from '../../../core/shared/assertions.js'
import { canonicalDigest } from '../../scenario.js'

function record(value: unknown, properties: string) {
  check(isRecord(value), 'Expected an automation record')
  const names = new Set(properties.split(' '))
  check(
    Object.keys(value).every((key) => names.has(key)),
    'Unexpected automation field',
  )
  return value
}

const maxLabelLength = 240
const layers = ['frontend', 'backend'] as const
type Layer = (typeof layers)[number]

const automationValues = ['recurring', 'critical', 'one-off', 'duplicate', 'unknown'] as const
const feasibilityOptions = [
  'repeatable',
  'subjective',
  'uncontrolled',
  'unavailable',
  'unknown',
] as const

function text(value: unknown, field: string) {
  check(
    typeof value === 'string' &&
      value.trim() === value &&
      value.length > 0 &&
      value.length <= maxLabelLength &&
      !/[\r\n\t]/u.test(value),
    'Expected an exact single-line label for ' + field,
  )
  return value
}

function choice<const T extends string>(value: unknown, field: string, choices: readonly T[]): T {
  const result = choices.find((candidate) => candidate === value)
  check(result !== undefined, 'Expected one of ' + choices.join(', ') + ' for ' + field)
  return result
}

/** Read a non-null scalar without losing numeric precision in JSON. */
function assertionValue(value: unknown) {
  check(
    typeof value === 'boolean' ||
      (typeof value === 'number' &&
        Number.isFinite(value) &&
        !Object.is(value, -0) &&
        Math.abs(value) <= Number.MAX_SAFE_INTEGER) ||
      (typeof value === 'string' && value.length <= 2000),
    'Expected a scalar assertion value',
  )
  return value
}

/** Keep backend expectations and independent reviews in the same scalar domain. */
export function expectedValue(value: unknown, layer: Layer) {
  return layer === 'backend' && value === null ? null : assertionValue(value)
}

function observation(value: unknown) {
  return value === null ? null : assertionValue(value)
}

function readbackResource(value: unknown) {
  check(
    typeof value === 'string' && value.length <= maxLabelLength,
    'Expected a readback resource path',
  )
  const [root, ...segments] = value.split('/')
  check(
    root === '' && segments.length >= 2 && segments.every(isResourceSegment),
    'Expected a canonical readback resource path',
  )
  return value
}

function isResourceSegment(segment: string) {
  return (
    segment.length > 0 && segment !== '.' && segment !== '..' && !/[^A-Za-z0-9_.~-]/u.test(segment)
  )
}

function parseEntity(value: unknown, layer: unknown, effect: string) {
  if (value === undefined) return undefined
  check(layer === 'backend', 'Entity verification requires the backend layer')
  const row = record(value, 'field value')
  const field = text(row.field, 'entity.field')
  check(
    field !== effect && !field.startsWith(effect + '.') && !effect.startsWith(field + '.'),
    'Entity field must be separate from the business field',
  )
  check(
    field
      .split('.')
      .every(
        (part) =>
          /^[\w-]+$/.test(part) && !['__proto__', 'constructor', 'prototype'].includes(part),
      ),
    'Expected a dotted entity field path',
  )
  const id = typeof row.value === 'number' ? row.value : text(row.value, 'entity.value')
  check(
    typeof id === 'string' || (Number.isSafeInteger(id) && !Object.is(id, -0)),
    'Invalid entity identifier',
  )
  return { field, value: id }
}

function parseReadback(value: unknown, layer: unknown, pending: Gap[]) {
  if (value === undefined) return undefined
  check(layer === 'backend', 'Readback requires the backend layer')
  check(
    value !== null,
    'readback cannot be null. Supply resource and initial for stored state or omit readback for a response only',
  )
  const row = record(value, 'resource initial initialFrom')
  const resource = readbackResource(row.resource)
  if ('initialFrom' in row) {
    check(
      !('initial' in row) && pending.includes('precondition'),
      'Expected one pending readback precondition',
    )
    return {
      resource,
      initialFrom: choice(row.initialFrom, 'readback.initialFrom', ['precondition']),
    }
  }
  return { resource, initial: assertionValue(row.initial) }
}

function reviewer(value: unknown, field: string) {
  if (value === undefined) return undefined
  if (
    typeof value === 'string' &&
    value.length <= maxLabelLength &&
    !/[\r\n\t]/u.test(value) &&
    value.trim() === ''
  )
    return undefined
  return text(value, field)
}

function source(value: unknown, layer: Layer, index: number) {
  const prefix = 'sources[' + index + '].'
  const row = record(value, 'kind ref revision status reviewer expected expectedOrigin')
  const item = {
    kind: choice(row.kind, prefix + 'kind', [
      'requirement',
      'contract',
      'decision',
      'implementation',
      'snapshot',
      'response',
    ]),
    ref: text(row.ref, prefix + 'ref'),
    revision: text(row.revision, prefix + 'revision'),
    status: choice(row.status, prefix + 'status', ['approved', 'conflict', 'draft', 'obsolete']),
    reviewer: reviewer(row.reviewer, prefix + 'reviewer'),
    expected: row.expected === undefined ? undefined : expectedValue(row.expected, layer),
  }
  const expectedOrigin =
    row.expectedOrigin === undefined
      ? undefined
      : choice(row.expectedOrigin, prefix + 'expectedOrigin', [
          'explicit',
          'derived',
          'after-reply',
        ])
  check(
    !expectedOrigin ||
      (isNormative(item) && (expectedOrigin === 'after-reply') === (item.expected === undefined)),
    'Expectation origin requires a normative source and a compatible expected value',
  )
  return { ...item, ...(expectedOrigin && { expectedOrigin }) }
}

const gapNames = ['rule', 'input', 'precondition', 'observation'] as const
type Gap = (typeof gapNames)[number]

function gaps(value: unknown) {
  if (value === undefined) return []
  check(Array.isArray(value) && value.length <= 4, 'Expected a list of unresolved conditions')
  const result = value.map((item: unknown, index) => choice(item, 'gaps[' + index + ']', gapNames))
  check(new Set(result).size === result.length, 'Repeated unresolved condition')
  return result
}

function gapText(value: unknown): Partial<Record<Gap, string>> {
  const row = record(value, gapNames.join(' '))
  return Object.fromEntries(
    Object.entries(row).map(([gap, value]) => {
      check(typeof value === 'string' && value.length <= 2000, 'Expected written clarification')
      return [gap, value]
    }),
  )
}

function reviewDetails(row: Record<string, unknown>, branch: 'reply' | 'ruling') {
  const path = 'followUp.' + branch + '.'
  return {
    ref: text(row.ref, path + 'ref'),
    revision: row.revision === undefined ? undefined : text(row.revision, path + 'revision'),
    reviewer: reviewer(row.reviewer, path + 'reviewer'),
    status: choice(row.status, path + 'status', ['approved', 'draft']),
  }
}

function replyAnswers(value: unknown, deferred: boolean) {
  if (!deferred) return gapText(value)
  const { precondition, ...others } = record(value, gapNames.join(' '))
  const answers = gapText(others)
  if (precondition === undefined) return answers
  const row = record(precondition, 'readbackInitial')
  return { ...answers, precondition: { readbackInitial: assertionValue(row.readbackInitial) } }
}

function clarificationReply(value: unknown, deferred: boolean) {
  const row = record(value, 'requestToken ref revision reviewer status answers')
  return {
    requestToken: text(row.requestToken, 'followUp.reply.requestToken'),
    ...reviewDetails(row, 'reply'),
    answers: replyAnswers(row.answers, deferred),
  }
}

function normativeRuling(value: unknown, layer: Layer) {
  const row = record(value, 'replyToken kind ref revision reviewer status expected')
  return {
    replyToken: text(row.replyToken, 'followUp.ruling.replyToken'),
    kind: choice(row.kind, 'followUp.ruling.kind', ['decision', 'contract', 'requirement']),
    ...reviewDetails(row, 'ruling'),
    expected: row.expected === undefined ? undefined : expectedValue(row.expected, layer),
  }
}

function parseMeasurement(value: unknown) {
  const row = record(value, 'requestToken ref revision observed')
  check(Object.keys(row).length === 4, 'Expected all measurement fields')
  return {
    requestToken: text(row.requestToken, 'followUp.measurement.requestToken'),
    ref: text(row.ref, 'followUp.measurement.ref'),
    revision: text(row.revision, 'followUp.measurement.revision'),
    observed: observation(row.observed),
  }
}

function followUp(
  value: unknown,
  request: Record<string, unknown>,
  layer: Layer,
  deferred: boolean,
) {
  if (value === undefined) return undefined
  const row = record(value, 'questions reply ruling measurement')
  const questions = gapText(row.questions)
  return {
    requestToken: 'question1-' + canonicalDigest({ ...request, followUp: { questions } }),
    questions,
    reply: row.reply === undefined ? undefined : clarificationReply(row.reply, deferred),
    ruling: row.ruling === undefined ? undefined : normativeRuling(row.ruling, layer),
    measurement: row.measurement === undefined ? undefined : parseMeasurement(row.measurement),
  }
}

/** Parse the evidence attached to one scoped effect. A malformed record cannot authorize generation. */
export function parseFacts(input: unknown) {
  const raw = record(
    input,
    'id product criterion revision layer subject authorization feasibility value sources observed duplicateOf gaps followUp readback entity',
  )
  const { followUp: continuation, ...request } = raw
  check(
    Array.isArray(raw.sources) && raw.sources.length <= 40,
    'Expected up to 40 evidence sources',
  )
  const layer = choice(raw.layer, 'layer', layers)
  const subject = text(raw.subject, 'subject')
  const sources = raw.sources.map((item: unknown, index) => source(item, layer, index))
  const pending = gaps(raw.gaps)
  const readback = parseReadback(raw.readback, layer, pending)
  const duplicateOf =
    raw.duplicateOf === undefined ? undefined : text(raw.duplicateOf, 'duplicateOf')
  const value = choice(raw.value, 'value', automationValues)
  check(
    (value === 'duplicate') === (duplicateOf !== undefined) &&
      duplicateOf?.toLowerCase() !== text(raw.id, 'id').toLowerCase(),
    'Duplicate needs an existing distinct case',
  )
  return {
    identity: {
      id: text(raw.id, 'id'),
      product: text(raw.product, 'product'),
      criterion: text(raw.criterion, 'criterion'),
      revision: text(raw.revision, 'revision'),
      layer,
      subject,
    },
    authorization: choice(raw.authorization, 'authorization', ['lab', 'unknown', 'denied']),
    feasibility: choice(raw.feasibility, 'feasibility', feasibilityOptions),
    value,
    duplicateOf,
    gaps: pending,
    sources,
    observed: raw.observed === undefined ? undefined : observation(raw.observed),
    entity: parseEntity(raw.entity, layer, subject),
    readback,
    followUp: followUp(continuation, request, layer, readback?.initialFrom === 'precondition'),
  }
}

export type Facts = ReturnType<typeof parseFacts>
export type RuleSource = Facts['sources'][number]
export type FollowUp = NonNullable<Facts['followUp']>

/** Identify the kinds of evidence that can establish an expected effect. */
export function isNormative(source: { kind: string }) {
  return source.kind === 'contract' || source.kind === 'requirement' || source.kind === 'decision'
}
