import { isRecord, requireThat } from '../../../core/shared/assertions.js'
import { scopeKey, subjectKey } from './identity.js'
import {
  type Decoded,
  eventsFor,
  exact,
  insufficiency,
  isSufficient,
  label,
  type QaObservation,
  readAttachments,
  type SufficientObservation,
} from './playwright-observation.js'
import type {
  Attempt,
  Checkpoint,
  ForensicsInput,
  Reference,
  Scope,
  Terminal,
  Trace,
  TraceEvent,
} from './types.js'
import { requireForensicsInput } from './validation.js'

/** Identity declared by the caller, independently of the report under analysis. */
export interface PlaywrightExpected {
  organization: string
  product: string
  version: string
  run: string
  reference: Reference
}

const playwrightLimits = { depth: 32, specs: 1000, tests: 1000, results: 100 } as const

const statuses = ['passed', 'failed', 'timedOut', 'skipped', 'interrupted'] as const
type Status = (typeof statuses)[number]

interface PlaywrightResult {
  repeat: number
  retry: number
  status: Status
  project: string
  decoded: Decoded[]
}

interface PlaywrightSpec {
  caseId: string
  tests: PlaywrightResult[][]
}

type Row = Record<string, unknown>

function isStatus(value: unknown): value is Status {
  return statuses.some((status) => status === value)
}

function requireExpected(expected: PlaywrightExpected) {
  const valid =
    exact(expected, ['organization', 'product', 'version', 'run', 'reference']) &&
    exact(expected.reference, ['source', 'revision'])
  requireThat(valid, 'Invalid Playwright import identity')
  const { organization, product, version, run, reference } = expected
  requireThat(
    [organization, product, version, run, reference.source, reference.revision].every(label),
    'Invalid Playwright import identity',
  )
}

function collectSpecs(suites: unknown, depth: number, found: Row[]) {
  requireThat(
    Array.isArray(suites) && depth <= playwrightLimits.depth,
    'Invalid Playwright report suites',
  )
  for (const suite of suites) {
    requireThat(isRecord(suite), 'Invalid Playwright report suite')
    const { specs } = suite
    requireThat(specs === undefined || Array.isArray(specs), 'Invalid Playwright report specs')
    for (const spec of specs ?? []) {
      requireThat(isRecord(spec), 'Invalid Playwright report spec')
      found.push(spec)
    }
    requireThat(found.length <= playwrightLimits.specs, 'Playwright report exceeds the local limit')
    if (suite.suites !== undefined) collectSpecs(suite.suites, depth + 1, found)
  }
}

/** The adapter reads exactly one spec, so every attempt shares one case identity. */
function singleSpec(report: unknown) {
  requireThat(isRecord(report), 'Invalid Playwright JSON report')
  const found: Row[] = []
  collectSpecs(report.suites, 0, found)
  const [spec] = found
  requireThat(spec && found.length === 1, 'Playwright import requires exactly one spec per report')
  return spec
}

function readResult(value: unknown, repeat: number, project: string): PlaywrightResult {
  requireThat(isRecord(value), 'Invalid Playwright test result')
  const { retry, status } = value
  requireThat(
    typeof retry === 'number' &&
      Number.isSafeInteger(retry) &&
      retry >= 0 &&
      retry < playwrightLimits.results &&
      isStatus(status),
    'Invalid Playwright test result',
  )
  const decoded = readAttachments(value.attachments)
  requireThat(decoded, 'Invalid Playwright result attachments')
  return { repeat, retry, status, project, decoded }
}

/** Results must keep Playwright's retry order. Repeated retry numbers stay visible as duplicates. */
function readTest(value: unknown, repeat: number): PlaywrightResult[] {
  requireThat(isRecord(value), 'Invalid Playwright test')
  const { projectName, results } = value
  requireThat(
    typeof projectName === 'string' &&
      label(projectName) &&
      Array.isArray(results) &&
      results.length <= playwrightLimits.results,
    'Invalid Playwright test',
  )
  const read = results.map((result: unknown) => readResult(result, repeat, projectName))
  requireThat(
    read.every((result, index) => index === 0 || (read[index - 1]?.retry ?? 0) <= result.retry),
    'Playwright results are out of retry order',
  )
  return read
}

function readSpec(spec: Row): PlaywrightSpec {
  const { file, title, tests } = spec
  requireThat(
    label(file) &&
      label(title) &&
      Array.isArray(tests) &&
      tests.length > 0 &&
      tests.length <= playwrightLimits.tests,
    'Invalid Playwright spec',
  )
  requireThat(label(spec.id), 'Missing Playwright spec identity')
  const caseId = JSON.stringify([spec.id, file, title])
  requireThat(label(caseId), 'Playwright spec identity exceeds the local limit')
  const read = tests.map((test: unknown, repeat) => readTest(test, repeat))
  const projects = new Set(read.flat().map((result) => result.project))
  requireThat(projects.size <= 1, 'Playwright import requires one project per report')
  return { caseId, tests: read }
}

function observationsOf(decoded: Decoded[]) {
  return decoded.flatMap((entry) => ('observation' in entry ? [entry.observation] : []))
}

function sameCriterion(observation: QaObservation, reference: Reference) {
  const { criterion } = observation
  return criterion.source === reference.source && criterion.revision === reference.revision
}

function eligible(observation: QaObservation, expected: PlaywrightExpected) {
  const { scope, delivery } = observation
  return (
    scope.organization === expected.organization &&
    scope.product === expected.product &&
    delivery === expected.version &&
    sameCriterion(observation, expected.reference)
  )
}

/** The batch scope comes only from observations of the expected product, delivery and criterion. */
function batchScope(observations: QaObservation[], expected: PlaywrightExpected): Scope {
  const scopes = new Map(
    observations
      .filter((observation) => eligible(observation, expected))
      .map((observation) => [scopeKey(observation.scope), observation.scope]),
  )
  const [scope] = scopes.values()
  requireThat(scope, 'Playwright report has no qa-observation for the expected identity')
  requireThat(scopes.size === 1, 'Playwright observations disagree on the test scope')
  return scope
}

/** Each subject is one checkpoint. Rival expected values for it are a contradictory criterion. */
function checkpointsOf(observations: QaObservation[], expected: PlaywrightExpected) {
  const found = new Map<string, Checkpoint>()
  for (const observation of observations) {
    if (!eligible(observation, expected)) continue
    const key = subjectKey(observation.subject)
    const known = found.get(key)
    requireThat(
      !known || known.expected === observation.expected,
      'Playwright observations disagree on the expected value',
    )
    found.set(key, { subject: observation.subject, expected: observation.expected })
  }
  return Array.from(found.values())
}

type Reading =
  { gap: string } | { scope: Scope; delivery: string; observations: SufficientObservation[] }

function identityGap(
  result: PlaywrightResult,
  observations: QaObservation[],
  reference: Reference,
) {
  const [first] = observations
  if (!first) return 'playwright-no-observation'
  const key = scopeKey(first.scope)
  const mixed = observations.some(
    (entry) => scopeKey(entry.scope) !== key || entry.delivery !== first.delivery,
  )
  if (mixed) return 'playwright-mixed-identity'
  if (!observations.every((entry) => sameCriterion(entry, reference)))
    return 'playwright-criterion-mismatch'
  if (first.scope.project !== result.project) return 'playwright-project-mismatch'
  return observations.map(insufficiency).find((code) => code !== undefined)
}

function readTrace(result: PlaywrightResult, reference: Reference): Reading {
  const invalid = result.decoded.find((entry) => 'gap' in entry)
  if (invalid && 'gap' in invalid) return invalid
  const observations = observationsOf(result.decoded)
  const gap = identityGap(result, observations, reference)
  const [first] = observations
  if (gap || !first) return { gap: gap ?? 'playwright-no-observation' }
  return {
    scope: first.scope,
    delivery: first.delivery,
    observations: observations.filter(isSufficient),
  }
}

function terminalFor(status: Status, events: TraceEvent[]): Terminal {
  switch (status) {
    case 'passed':
      return { kind: 'passed' }
    case 'skipped':
      return { kind: 'skipped', code: 'playwright-skipped' }
    case 'timedOut':
      return { kind: 'interrupted', code: 'playwright-timeout' }
    case 'interrupted':
      return { kind: 'interrupted', code: 'playwright-interrupted' }
    default: {
      const last = events.at(-1)
      return last
        ? { kind: 'failed', sequence: last.sequence }
        : { kind: 'interrupted', code: 'playwright-no-observation' }
    }
  }
}

interface TraceContext {
  caseId: string
  run: string
  scope: Scope
  delivery: string
  reference: Reference
}

/** Insufficient evidence keeps the attempt but carries no events, so it can only be inconclusive. */
function traceFor(result: PlaywrightResult, context: TraceContext): Trace {
  const { run, caseId, scope, delivery } = context
  const attempt = { run, caseId, repeat: result.repeat, retry: result.retry }
  const reading = readTrace(result, context.reference)
  if ('gap' in reading) {
    const terminal: Terminal =
      result.status === 'skipped'
        ? { kind: 'skipped', code: 'playwright-skipped' }
        : { kind: 'interrupted', code: reading.gap }
    return { scope, delivery, attempt, events: [], terminal }
  }
  const events = eventsFor(reading.observations)
  const terminal = terminalFor(result.status, events)
  return { scope: reading.scope, delivery: reading.delivery, attempt, events, terminal }
}

/** Declare every retry up to the highest reported one, so a missing retry stays unresolved. */
function declared(spec: PlaywrightSpec, run: string): Attempt[] {
  return spec.tests.flatMap((results, repeat) => {
    const last = Math.max(0, ...results.map((result) => result.retry))
    return Array.from({ length: last + 1 }, (_, retry) => ({
      run,
      caseId: spec.caseId,
      repeat,
      retry,
    }))
  })
}

/**
 * Convert one Playwright JSON report (one spec, one project) into a Forensics manifest.
 * Attempts come from `tests[]` (repeat) and `results[].retry`; evidence comes only from
 * `qa-observation` attachments, whose expected values become the ordered checkpoints.
 */
export function normalizePlaywright(report: unknown, expected: PlaywrightExpected): ForensicsInput {
  requireExpected(expected)
  const spec = readSpec(singleSpec(report))
  const results = spec.tests.flat()
  const observations = observationsOf(results.flatMap((result) => result.decoded))
  const scope = batchScope(observations, expected)
  const context = { ...expected, caseId: spec.caseId, scope, delivery: expected.version }
  const manifest = {
    schema: 1,
    reference: expected.reference,
    checkpoints: checkpointsOf(observations, expected),
    batch: {
      scope,
      delivery: expected.version,
      expected: declared(spec, expected.run),
      traces: results.map((result) => traceFor(result, context)),
    },
  }
  requireForensicsInput(manifest)
  return manifest
}
