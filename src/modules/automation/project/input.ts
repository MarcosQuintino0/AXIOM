import { isRecord, requireThat as check } from '../../../core/shared/assertions.js'
import { CASE_ID, FINAL_CASE_BRACKETS } from '../case-id.js'

export type Profile = 'playwright' | 'cypress' | 'api'
type Json = null | string | number | boolean | Json[] | { [key: string]: Json }

interface SpecDetails {
  domain: string
  behavior: string
  title: string
  suite: string
  scope: string
  limit: string
}

type WebAction =
  | { action: 'visit'; path: string }
  | { action: 'fill'; testId: string; value: string }
  | { action: 'click'; testId: string }

export interface WebScript extends SpecDetails {
  layer: 'frontend'
  actions: WebAction[]
}

type ApiRequest =
  | { method: 'GET'; path: string; status: number }
  | { method: 'POST' | 'PATCH' | 'PUT'; path: string; status: number; data: Json }

export interface ApiScript extends SpecDetails {
  layer: 'backend'
  request: ApiRequest
  setup: ApiRequest[]
}

/** Accept only the three built-in, separately configured profile choices. */
export function profileOf(value: unknown): Profile {
  check(
    value === 'playwright' || value === 'cypress' || value === 'api',
    'Expected playwright, cypress or api profile',
  )
  return value
}

/** Prevent path traversal and ambiguous or reserved directory and file names. */
export function slug(value: unknown, label: string) {
  const reserved = /^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])$/
  check(
    typeof value === 'string' &&
      /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value) &&
      value.length <= 64 &&
      !reserved.test(value),
    'Expected a safe lowercase slug for ' + label,
  )
  return value
}

function record(value: unknown, allowed: string) {
  check(isRecord(value), 'Expected a script object')
  const fields = allowed.split(' ')
  check(
    Object.keys(value).every((key) => fields.includes(key)),
    'Unexpected script field',
  )
  return value
}

function line(value: unknown, label: string) {
  check(
    typeof value === 'string' &&
      value.length <= 300 &&
      value.trim() &&
      !/[\r\n\u2028\u2029]/u.test(value),
    'Expected one line for ' + label,
  )
  return value.trim()
}

function details(value: Record<string, unknown>): SpecDetails {
  const title = line(value.title, 'title')
  const suffix = FINAL_CASE_BRACKETS.exec(title)?.[1]
  check(
    !suffix || !CASE_ID.test(suffix),
    'Case ID is added to the title automatically. Reserve the [ID] suffix.',
  )
  return {
    domain: slug(value.domain, 'domain'),
    behavior: slug(value.behavior, 'behavior'),
    title,
    suite: line(value.suite, 'suite'),
    scope: line(value.scope, 'scope'),
    limit: line(value.limit, 'limit'),
  }
}

function localPath(value: unknown) {
  check(
    typeof value === 'string' && /^\/(?!\/)[^\\\s#]*$/u.test(value),
    'Expected an origin-relative path',
  )
  const origin = 'http://localhost'
  check(new URL(value, origin).origin === origin, 'Path must stay on the configured origin')
  return value
}

/** Restrict locator expressions to literal test IDs that both browser runners can read. */
export function testId(value: unknown) {
  check(
    typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$/.test(value),
    'Expected a literal data-testid',
  )
  return value
}

/** Parse a JSON field path, allowing array indices and rejecting prototype keys. */
export function fieldPath(value: unknown) {
  const path = line(value, 'JSON field path').split('.')
  check(
    path.every(
      (key) => /^[\w-]+$/.test(key) && !['__proto__', 'constructor', 'prototype'].includes(key),
    ),
    'Expected a dotted JSON field path',
  )
  return path
}

function webAction(value: unknown): WebAction {
  check(isRecord(value), 'Expected a browser action')
  switch (value.action) {
    case 'visit':
      return { action: 'visit', path: localPath(record(value, 'action path').path) }
    case 'click':
      return { action: 'click', testId: testId(record(value, 'action testId').testId) }
    case 'fill': {
      const input = record(value, 'action testId value')
      check(typeof input.value === 'string', 'Fill value must be text')
      return { action: 'fill', testId: testId(input.testId), value: input.value }
    }
    default:
      throw new Error('Expected visit, click or fill action')
  }
}

function isJson(value: unknown): value is Json {
  if (Array.isArray(value)) return value.every(isJson)
  if (isRecord(value)) return Object.values(value).every(isJson)
  return (
    value === null ||
    ['string', 'boolean'].includes(typeof value) ||
    (typeof value === 'number' && Number.isFinite(value))
  )
}

function apiRequest(value: unknown): ApiRequest {
  const base = record(value, 'method path status data')
  const { method, status, data } = base
  check(
    typeof status === 'number' && Number.isInteger(status) && status >= 200 && status <= 599,
    'Expected an HTTP status from 200 to 599',
  )
  const path = localPath(base.path)
  if (method === 'GET') {
    check(!Object.hasOwn(base, 'data'), 'GET must not include request data')
    return { method, path, status }
  }
  check(
    (method === 'POST' || method === 'PATCH' || method === 'PUT') && isJson(data),
    'Expected GET, POST, PATCH or PUT, with JSON data for writes',
  )
  return { method, path, status, data }
}

/** Read only declarative operations. The script cannot define the expected effect or its target. */
export function parseScript(value: unknown, profile: Profile): ApiScript | WebScript {
  const common = 'domain behavior title suite scope limit'
  if (profile === 'api') {
    const base = record(value, common + ' request setup')
    const setup = base.setup === undefined ? [] : base.setup
    check(Array.isArray(setup) && setup.length <= 20, 'Expected up to 20 preparatory API requests')
    return {
      ...details(base),
      layer: 'backend',
      request: apiRequest(base.request),
      setup: setup.map(apiRequest),
    }
  }
  const base = record(value, common + ' actions')
  check(
    Array.isArray(base.actions) && base.actions.length <= 50,
    'Expected up to 50 browser actions',
  )
  const actions = base.actions.map(webAction)
  check(actions[0]?.action === 'visit', 'The first browser action must be visit')
  return { ...details(base), layer: 'frontend', actions }
}
