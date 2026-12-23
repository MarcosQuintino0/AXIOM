import { requireThat as check } from '../../../core/shared/assertions.js'
import { fields, list, oneOf, relativePath, text } from '../input-fields.js'
import { type Constraint, declaredConstraint, outcomeConstraint } from './constraint.js'
import { type Json, jsonValue } from './values.js'

const PURPOSES = ['acceptance', 'characterization'] as const
const ORIGINS = ['approved-rule', 'observation', 'inference', 'implementation'] as const
const CHANGES = ['removed', 'changed', 'relaxed'] as const

export interface Assertion {
  id: string
  criterion: string
  case: string
  spec: string
  files: string[]
  rule: { id: string; revision: string }
  expectation: string
  target: string
  condition?: string
  purpose: (typeof PURPOSES)[number]
  origin: (typeof ORIGINS)[number]
  constraint: Constraint
  observed?: { value: Json | undefined }
  /** Declared content without observations, which arrive after the review. */
  declared: Record<string, unknown>
}

function unique<T>(items: T[], key: (item: T) => string, what: string) {
  check(new Set(items.map(key)).size === items.length, 'Repeated ' + what)
  return items
}

function optionalText(value: unknown, where: string, max: number) {
  return value === undefined ? undefined : text(value, where, max)
}

function observation(raw: Record<string, unknown>) {
  const { observed, observedAbsent } = raw
  check(observedAbsent === undefined || observedAbsent === true, 'observedAbsent must be true')
  check(observed === undefined || !observedAbsent, 'observed conflicts with observedAbsent')
  if (observedAbsent) return { value: undefined }
  return observed === undefined ? undefined : { value: jsonValue(observed, 'observed') }
}

function parseAssertion(value: unknown): Assertion {
  const required = 'id criterion case spec rule expectation target purpose origin comparison'
  const optional = ['files', 'condition', 'expected', 'observed', 'observedAbsent']
  const raw = fields(value, 'assertion', required.split(' '), optional)
  const rule = fields(raw.rule, 'assertion rule', ['id', 'revision'])
  const condition = optionalText(raw.condition, 'condition', 300)
  const observed = observation(raw)
  const declared = { ...raw }
  delete declared.observed
  delete declared.observedAbsent
  return {
    id: text(raw.id, 'assertion id', 120),
    criterion: text(raw.criterion, 'criterion', 120),
    case: text(raw.case, 'case', 120),
    spec: relativePath(raw.spec, 'spec'),
    files: list(raw.files ?? [], 'files', 50).map((item) => relativePath(item, 'files item')),
    rule: {
      id: text(rule.id, 'rule id', 120),
      revision: text(rule.revision, 'rule revision', 80),
    },
    expectation: text(raw.expectation, 'expectation', 120),
    target: text(raw.target, 'target', 300),
    ...(condition !== undefined && { condition }),
    purpose: oneOf(raw.purpose, 'purpose', PURPOSES),
    origin: oneOf(raw.origin, 'origin', ORIGINS),
    constraint: declaredConstraint(raw.comparison, raw.expected),
    ...(observed && { observed }),
    declared,
  }
}

/** Parse the suite author's manifest, also used for a preserved baseline. */
export function parseManifest(value: unknown) {
  const raw = fields(value, 'manifest', ['schema', 'author', 'assertions'])
  check(raw.schema === 1, 'Expected oracle manifest schema 1')
  const assertions = list(raw.assertions, 'assertions', 500).map(parseAssertion)
  check(assertions.length > 0, 'The manifest requires at least one assertion')
  unique(assertions, (item) => item.id, 'assertion id')
  return { author: text(raw.author, 'author', 120), assertions }
}

function parseExpectation(value: unknown) {
  const raw = fields(value, 'expectation', ['id', 'target', 'outcome'], ['condition'])
  const condition = optionalText(raw.condition, 'condition', 300)
  return {
    id: text(raw.id, 'expectation id', 120),
    target: text(raw.target, 'target', 300),
    ...(condition !== undefined && { condition }),
    constraint: outcomeConstraint(raw.outcome),
    declared: raw,
  }
}

function parseSource(value: unknown): { reference: string; path?: string; sha256?: string } {
  const raw = fields(value, 'source', ['reference'], ['path', 'sha256'])
  const reference = text(raw.reference, 'source reference', 500)
  check((raw.path === undefined) === (raw.sha256 === undefined), 'source needs path with sha256')
  if (raw.path === undefined) return { reference }
  const hash = text(raw.sha256, 'source sha256', 64)
  check(/^[0-9a-f]{64}$/u.test(hash), 'source sha256 must be 64 lowercase hex characters')
  return { reference, path: relativePath(raw.path, 'source path'), sha256: hash }
}

function parseRule(value: unknown) {
  const required = ['id', 'revision', 'status', 'source', 'expectations']
  const raw = fields(value, 'rule', required, ['approvedBy', 'criterion'])
  const id = text(raw.id, 'rule id', 120)
  const status = oneOf(raw.status, 'rule status', ['approved', 'superseded', 'draft'])
  const approvedBy = optionalText(raw.approvedBy, 'approvedBy', 120)
  check(status !== 'approved' || approvedBy, 'An approved rule requires approvedBy')
  const expectations = list(raw.expectations, 'expectations', 100).map(parseExpectation)
  return {
    id,
    /** Only criterion that assertions of this rule may claim. */
    criterion: optionalText(raw.criterion, 'rule criterion', 120) ?? id,
    revision: text(raw.revision, 'rule revision', 80),
    status,
    approvedBy,
    source: parseSource(raw.source),
    expectations: unique(expectations, (item) => item.id, 'expectation id'),
  }
}

export type Rule = ReturnType<typeof parseRule>

/** Parse the rules kept by whoever answers for them. */
export function parseAuthority(value: unknown) {
  const raw = fields(value, 'authority', ['schema', 'rules'])
  check(raw.schema === 1, 'Expected oracle authority schema 1')
  const rules = list(raw.rules, 'rules', 500).map(parseRule)
  return unique(rules, (item) => JSON.stringify([item.id, item.revision]), 'rule revision')
}

/** Execution that the reviewer approves. `project` is the name in the capture, not a folder. */
function parseExecution(value: unknown) {
  const raw = fields(value, 'execution', ['project', 'testRevision', 'subject'])
  const subject = fields(raw.subject, 'execution subject', ['stage', 'target', 'field'])
  return {
    project: text(raw.project, 'execution project', 240),
    testRevision: text(raw.testRevision, 'execution testRevision', 240),
    subject: {
      stage: oneOf(subject.stage, 'subject stage', ['request', 'api', 'persistence', 'ui']),
      target: text(subject.target, 'subject target', 500),
      field: text(subject.field, 'subject field', 500),
    },
  }
}

export type ReviewedExecution = ReturnType<typeof parseExecution>

function parseReview(value: unknown) {
  const required = ['assertion', 'reviewer', 'decision', 'digest', 'reason']
  const raw = fields(value, 'review', required, ['execution'])
  return {
    assertion: text(raw.assertion, 'review assertion', 120),
    reviewer: text(raw.reviewer, 'reviewer', 120),
    decision: oneOf(raw.decision, 'decision', ['approve', 'reject']),
    digest: text(raw.digest, 'digest', 80),
    reason: text(raw.reason, 'reason', 500),
    ...(raw.execution !== undefined && { execution: parseExecution(raw.execution) }),
  }
}

function parseChange(value: unknown) {
  const required = ['assertion', 'kind', 'reviewer', 'reason']
  const raw = fields(value, 'change', required, ['ruleRevision'])
  const ruleRevision = optionalText(raw.ruleRevision, 'ruleRevision', 80)
  return {
    assertion: text(raw.assertion, 'change assertion', 120),
    kind: oneOf(raw.kind, 'change kind', CHANGES),
    reviewer: text(raw.reviewer, 'reviewer', 120),
    reason: text(raw.reason, 'reason', 500),
    ...(ruleRevision !== undefined && { ruleRevision }),
  }
}

function parseInitial(value: unknown) {
  if (value === undefined) return undefined
  const raw = fields(value, 'initial', ['reviewer', 'reason'])
  text(raw.reason, 'reason', 500)
  return { reviewer: text(raw.reviewer, 'reviewer', 120) }
}

/** Parse the reviewer's decisions. */
export function parseReviews(value: unknown) {
  const raw = fields(value, 'reviews', ['schema', 'reviews'], ['changes', 'initial'])
  check(raw.schema === 1, 'Expected oracle reviews schema 1')
  const reviews = list(raw.reviews, 'reviews', 500).map(parseReview)
  const changes = list(raw.changes ?? [], 'changes', 500).map(parseChange)
  return {
    reviews: unique(reviews, (item) => item.assertion, 'review of one assertion'),
    changes,
    initial: parseInitial(raw.initial),
  }
}

export type Manifest = ReturnType<typeof parseManifest>
export type Reviews = ReturnType<typeof parseReviews>
