import { isRecord, requireThat as check } from '../../core/shared/assertions.js'
import { redact } from '../safety.js'
import {
  kinds,
  type KnowledgeBatch,
  type KnowledgeItem,
  type KnowledgeKind,
  type KnowledgeReview,
  type KnowledgeScope,
} from './types.js'

/** Validate a closed set of plain object fields. */
export function object(value: unknown, keys: string[]) {
  check(
    isRecord(value) &&
      Object.getPrototypeOf(value) === Object.prototype &&
      Object.keys(value).every((key) => keys.includes(key)),
    'Invalid knowledge fields',
  )
  return value
}

/** Reject empty, oversized or unsanitized source material. */
export function text(value: unknown, limit: number) {
  check(
    typeof value === 'string' &&
      value.trim().length &&
      value.length <= limit &&
      redact(value) === value,
    'Expected bounded, sanitized knowledge text',
  )
  return value
}

/** Recognize a bounded catalog or evidence identifier. */
export function identifier(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^[\p{L}\p{N}][\p{L}\p{N}._:-]{0,99}$/u.test(value) &&
    redact(value) === value
  )
}

/** Validate and canonicalize a finite set before using it as an authorization list. */
export function identifiers(value: unknown): string[] {
  check(Array.isArray(value) && value.length <= 10000, 'Expected a bounded knowledge ID list')
  const ids: unknown[] = Array.from(value)
  check(ids.every(identifier) && new Set(ids).size === ids.length, 'Expected unique knowledge IDs')
  return ids.sort()
}

/** Accept only real UTC calendar dates, not automatically normalized overflows. */
export function day(value: unknown) {
  check(typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value), 'Expected YYYY-MM-DD')
  const date = new Date(value)
  check(
    Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value,
    'Invalid calendar date',
  )
  return value
}

/** Preserve exact version labels across scopes and catalogs. */
export function versionLabel(value: unknown) {
  const label = text(value, 100)
  check(label === label.trim() && !/[\r\n]/.test(label), 'Invalid knowledge version')
  return label
}

/** Fail closed for blind missions or incomplete permissions before touching the filesystem. */
export function parseScope(input: unknown): KnowledgeScope {
  const raw = object(input, ['organization', 'product', 'version', 'asOf', 'sources', 'blind'])
  check(raw.blind === false, 'Blind or unspecified missions cannot use product knowledge')
  check(
    identifier(raw.organization) && identifier(raw.product),
    'Invalid organization or product ID',
  )
  return {
    organization: raw.organization,
    product: raw.product,
    version: versionLabel(raw.version),
    asOf: day(raw.asOf),
    sources: identifiers(raw.sources),
    blind: false,
  }
}

function isKind(value: unknown): value is KnowledgeKind {
  return kinds.some((kind) => kind === value)
}

function claim(value: unknown) {
  const raw = object(value, ['key', 'value'])
  return { key: text(raw.key, 240).trim(), value: text(raw.value, 1000).trim() }
}

function validity(raw: Record<string, unknown>) {
  const validFrom = raw.validFrom === undefined ? undefined : day(raw.validFrom)
  const validTo = raw.validTo === undefined ? undefined : day(raw.validTo)
  check(!validFrom || !validTo || validFrom <= validTo, 'Inverted validity interval')
  return { ...(validFrom && { validFrom }), ...(validTo && { validTo }) }
}

function reference(value: unknown) {
  const { id, digest } = object(value, ['id', 'digest'])
  check(
    identifier(id) && typeof digest === 'string' && /^[a-f0-9]{64}$/.test(digest),
    'Invalid review citation',
  )
  return { id, digest }
}

function citations(input: unknown) {
  check(
    Array.isArray(input) && input.length > 0 && input.length <= 10000,
    'Expected review citations',
  )
  const entries = Array.from(input, reference)
  const byId = new Map(entries.map((entry) => [entry.id, entry]))
  check(byId.size === entries.length, 'Duplicate review citation')
  return entries.sort((left, right) => (left.id < right.id ? -1 : 1))
}

/** An absent target stays absent, so the fingerprint of an earlier review never changes. */
function reviewTarget(value: unknown, references: KnowledgeReview['references']) {
  if (value === undefined) return {}
  check(
    identifier(value) && references.some(({ id }) => id === value),
    'Review target must be a cited record',
  )
  return { target: value }
}

function parseReview(input: unknown): KnowledgeReview {
  const raw = object(input, [
    'organization',
    'product',
    'revision',
    'reviewedOn',
    'author',
    'reviewer',
    'verdict',
    'reason',
    'references',
    'target',
  ])
  const { organization, product, revision, author, reviewer, verdict } = raw
  check(identifier(organization) && identifier(product), 'Expected product identity')
  check(
    typeof revision === 'number' && Number.isSafeInteger(revision) && revision > 0,
    'Invalid reviewed revision',
  )
  check(
    identifier(author) &&
      identifier(reviewer) &&
      author.normalize('NFKC').toLowerCase() !== reviewer.normalize('NFKC').toLowerCase(),
    'Expected an independent reviewer',
  )
  check(verdict === 'confirmed' || verdict === 'refuted', 'Expected an explicit verdict')
  const references = citations(raw.references)
  return {
    organization,
    product,
    revision,
    reviewedOn: day(raw.reviewedOn),
    author,
    reviewer,
    verdict,
    reason: text(raw.reason, 4000).trim(),
    references,
    ...reviewTarget(raw.target, references),
  }
}

function assessment(raw: Record<string, unknown>, parents: string[]) {
  if (raw.kind !== 'decision') {
    check(raw.review === undefined, 'Only decisions can carry a review')
    return raw.claim === undefined ? {} : { claim: claim(raw.claim) }
  }
  check(
    raw.claim === undefined && parents.length > 0,
    'Decisions require dependencies and cannot assert claims',
  )
  const review = parseReview(raw.review)
  check(
    review.target === undefined || parents.includes(review.target),
    'Review target must be a direct dependency',
  )
  check(
    day(raw.validFrom) >= review.reviewedOn && day(raw.validTo) >= review.reviewedOn,
    'Decision validity cannot precede its review',
  )
  return { review }
}

/** Decode persisted and incoming items through the same closed contract. */
export function parseItem(input: unknown): KnowledgeItem {
  const raw = object(input, [
    'id',
    'source',
    'kind',
    'origin',
    'line',
    'version',
    'text',
    'validFrom',
    'validTo',
    'claim',
    'derivedFrom',
    'review',
  ])
  check(
    identifier(raw.id) && identifier(raw.source) && isKind(raw.kind),
    'Invalid knowledge identity or kind',
  )
  check(
    typeof raw.line === 'number' && Number.isSafeInteger(raw.line) && raw.line >= 1,
    'Expected a positive source line',
  )
  const parents = identifiers(raw.derivedFrom === undefined ? [] : raw.derivedFrom)
  return {
    id: raw.id,
    source: raw.source,
    kind: raw.kind,
    origin: text(raw.origin, 500),
    line: raw.line,
    version: versionLabel(raw.version),
    text: text(raw.text, 32000),
    ...validity(raw),
    ...assessment(raw, parents),
    ...(parents.length && { derivedFrom: parents }),
  }
}

/** Reject contradictory declarations and any data outside the mission's source grant. */
export function parseBatch(scope: KnowledgeScope, input: unknown): Required<KnowledgeBatch> {
  const raw = object(input, ['items', 'removed', 'unavailable', 'revoked'])
  check(Array.isArray(raw.items) && raw.items.length <= 10000, 'Expected a bounded knowledge batch')
  const items = Array.from(raw.items, parseItem)
  for (const { review } of items) {
    if (review)
      check(
        review.organization === scope.organization && review.product === scope.product,
        'Review belongs to another product',
      )
  }
  const removed = identifiers(raw.removed === undefined ? [] : raw.removed)
  const unavailable = identifiers(raw.unavailable === undefined ? [] : raw.unavailable)
  const revoked = identifiers(raw.revoked === undefined ? [] : raw.revoked)
  const touched = identifiers([
    ...new Set(items.map((item) => item.source)),
    ...removed,
    ...unavailable,
    ...revoked,
  ])
  const allowed = new Set(scope.sources)
  check(
    touched.every((source) => allowed.has(source)),
    'Source outside the authorization list',
  )
  check(
    items.every((item) => item.version === scope.version),
    'Knowledge version mismatch',
  )
  return { items, removed, unavailable, revoked }
}

/** An export identifies its producer independently of the caller's source grant. */
export function parseExport(scope: KnowledgeScope, value: unknown) {
  const raw = object(value, [
    'organization',
    'product',
    'version',
    'items',
    'removed',
    'unavailable',
    'revoked',
  ])
  const { organization, product, version, ...changes } = raw
  check(
    organization === scope.organization && product === scope.product && version === scope.version,
    'Export belongs to another product or version',
  )
  return parseBatch(scope, changes)
}
