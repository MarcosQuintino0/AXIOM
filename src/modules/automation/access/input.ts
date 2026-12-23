import { redact } from '../../../context/safety.js'
import { isRecord, requireThat as check } from '../../../core/shared/assertions.js'
import { fields, list, oneOf, text } from '../input-fields.js'
import {
  type AccessDecision,
  type AccessExclusion,
  type AccessMatrix,
  type AccessOperation,
  type AccessProfile,
  cookieAttributeNames,
  csrfConditions,
  type ExpectedObservation,
  ownershipKinds,
  sessionKinds,
} from './model.js'

const ID = /^[a-z0-9][a-z0-9-]{0,39}$/
const ENDPOINT = /^(?:GET|HEAD|POST|PUT|PATCH|DELETE|OPTIONS) \/[\w.~{}/:-]{0,200}$/
const OPAQUE =
  /(?<![A-Za-z0-9])(?=[A-Za-z0-9]*\d)(?=[A-Za-z0-9]*[A-Za-z])[A-Za-z0-9]{32,}(?![A-Za-z0-9])/
const ASSIGNED_SECRET = /\b(?:senha|password|token|secret|cookie|session(?:id)?)\s*[:=]\s*\S/i

/** Refuse credential-looking text anywhere in the input, without repeating it. */
function refuseSecrets(value: unknown, depth = 0): void {
  check(depth <= 8, 'Access matrix is nested too deeply')
  if (typeof value === 'string') {
    const unsafe = redact(value) !== value || OPAQUE.test(value) || ASSIGNED_SECRET.test(value)
    check(!unsafe, 'Access matrix holds text that looks like a secret; use condition names only')
  } else if (Array.isArray(value)) {
    for (const item of value) refuseSecrets(item, depth + 1)
  } else if (isRecord(value)) {
    for (const [key, item] of Object.entries(value)) {
      refuseSecrets(key, depth + 1)
      refuseSecrets(item, depth + 1)
    }
  }
}

function identifier(value: unknown, where: string) {
  const id = text(value, where, 40)
  check(ID.test(id), where + ' must use lowercase letters, digits and hyphens')
  return id
}

function unique(values: readonly string[], where: string) {
  check(new Set(values).size === values.length, where + ' has repeated entries')
}

/** Accept a non-empty list of distinct literals, returned in the canonical order. */
function choices<const T extends string>(value: unknown, where: string, options: readonly T[]) {
  const chosen = list(value, where, options.length).map((item) => oneOf(item, where, options))
  check(chosen.length, where + ' must not be empty')
  unique(chosen, where)
  return options.filter((option) => chosen.includes(option))
}

function cookieChecks(value: unknown, where: string) {
  const entry = fields(value, where, ['attributes', 'approvedBy'])
  return {
    attributes: choices(entry.attributes, where + '.attributes', cookieAttributeNames),
    approvedBy: text(entry.approvedBy, where + '.approvedBy', 100),
  }
}

function endpointText(value: unknown, where: string) {
  const endpoint = text(value, where, 210)
  check(ENDPOINT.test(endpoint), where + ' must be METHOD /path without a query')
  return endpoint
}

function operation(value: unknown): AccessOperation {
  const where = 'operation'
  const entry = fields(
    value,
    where,
    ['id', 'effect', 'credentials', 'csrf', 'ownerships'],
    ['endpoint', 'cookieAttributes'],
  )
  const credentials = oneOf(entry.credentials, where + '.credentials', ['none', 'header', 'cookie'])
  check(
    entry.cookieAttributes === undefined || credentials === 'cookie',
    'Cookie attribute checks require cookie credentials',
  )
  return {
    id: identifier(entry.id, where + '.id'),
    ...(entry.endpoint !== undefined && {
      endpoint: endpointText(entry.endpoint, where + '.endpoint'),
    }),
    effect: oneOf(entry.effect, where + '.effect', ['read', 'write']),
    credentials,
    csrf: oneOf(entry.csrf, where + '.csrf', ['yes', 'no', 'unknown']),
    ownerships: choices(entry.ownerships, where + '.ownerships', ownershipKinds),
    ...(entry.cookieAttributes !== undefined && {
      cookieAttributes: cookieChecks(entry.cookieAttributes, where + '.cookieAttributes'),
    }),
  }
}

function profile(value: unknown): AccessProfile {
  const entry = fields(value, 'profile', ['id'], ['anonymous'])
  const anonymous = entry.anonymous ?? false
  check(typeof anonymous === 'boolean', 'profile.anonymous must be true or false')
  return { id: identifier(entry.id, 'profile.id'), anonymous }
}

function approval(value: unknown): AccessDecision['approval'] {
  const entry = fields(value, 'approval', ['status'], ['approvedBy'])
  const status = oneOf(entry.status, 'approval.status', ['approved', 'pending'])
  if (status === 'approved') {
    return { status, approvedBy: text(entry.approvedBy, 'approval.approvedBy', 100) }
  }
  check(entry.approvedBy === undefined, 'A pending approval cannot name an approver')
  return { status }
}

function expectation(value: unknown): ExpectedObservation {
  const entry = fields(value, 'expected', ['observable'], ['status'])
  const observable = text(entry.observable, 'expected.observable', 300)
  const status = entry.status
  if (status === undefined) return { observable }
  check(
    typeof status === 'number' && Number.isInteger(status) && status >= 100 && status <= 599,
    'expected.status must be an integer from 100 to 599',
  )
  return { status, observable }
}

function decision(value: unknown): AccessDecision {
  const required = ['operation', 'profile', 'ownership', 'session', 'decision', 'rule', 'revision']
  const entry = fields(value, 'decision', [...required, 'source', 'approval'], ['csrf', 'expected'])
  return {
    operation: identifier(entry.operation, 'decision.operation'),
    profile: identifier(entry.profile, 'decision.profile'),
    ownership: oneOf(entry.ownership, 'decision.ownership', ownershipKinds),
    session: oneOf(entry.session, 'decision.session', sessionKinds),
    ...(entry.csrf !== undefined && {
      csrf: oneOf(entry.csrf, 'decision.csrf', csrfConditions),
    }),
    decision: oneOf(entry.decision, 'decision.decision', ['allow', 'deny', 'undecided']),
    rule: text(entry.rule, 'decision.rule', 80),
    revision: text(entry.revision, 'decision.revision', 40),
    source: text(entry.source, 'decision.source', 200),
    approval: approval(entry.approval),
    ...(entry.expected !== undefined && { expected: expectation(entry.expected) }),
  }
}

function exclusion(value: unknown): AccessExclusion {
  const where = 'notApplicable'
  const entry = fields(
    value,
    where,
    ['operation', 'profile', 'ownership', 'session', 'reason'],
    ['csrf'],
  )
  return {
    operation: identifier(entry.operation, where + '.operation'),
    profile: entry.profile === '*' ? '*' : identifier(entry.profile, where + '.profile'),
    ownership: oneOf(entry.ownership, where + '.ownership', [...ownershipKinds, '*']),
    session: oneOf(entry.session, where + '.session', [...sessionKinds, '*']),
    ...(entry.csrf !== undefined && {
      csrf: oneOf(entry.csrf, where + '.csrf', [...csrfConditions, '*']),
    }),
    reason: text(entry.reason, where + '.reason', 300),
  }
}

function declared<T extends { id: string }>(
  value: unknown,
  where: string,
  max: number,
  read: (item: unknown) => T,
) {
  const items = list(value, where, max).map(read)
  check(items.length, where + ' must not be empty')
  unique(
    items.map((item) => item.id),
    where,
  )
  return items.sort((a, b) => (a.id < b.id ? -1 : 1))
}

/** Validate a schema 1 access matrix; duplicated decisions are kept for the planner to report. */
export function parseAccessMatrix(value: unknown): AccessMatrix {
  refuseSecrets(value)
  const entry = fields(
    value,
    'access matrix',
    ['schema', 'revision', 'operations', 'profiles', 'sessions', 'decisions'],
    ['notApplicable'],
  )
  check(entry.schema === 1, 'Access matrix schema must be 1')
  return {
    schema: 1,
    revision: text(entry.revision, 'revision', 40),
    operations: declared(entry.operations, 'operations', 100, operation),
    profiles: declared(entry.profiles, 'profiles', 20, profile),
    sessions: choices(entry.sessions, 'sessions', sessionKinds),
    decisions: list(entry.decisions, 'decisions', 5000).map(decision),
    notApplicable: list(entry.notApplicable ?? [], 'notApplicable', 500).map(exclusion),
  }
}
