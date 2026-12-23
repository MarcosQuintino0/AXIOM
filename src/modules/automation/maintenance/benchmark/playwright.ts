import { isRecord, requireThat as check } from '../../../../core/shared/assertions.js'
import { caseIdFromTitle, testStatuses } from '../../api/capture/runner/api-capture-model.js'
import { list, oneOf, text } from '../../input-fields.js'
import { canonical, sha256 } from '../../oracle/values.js'
import { compareText } from '../view.js'
import { LIMITS, type NativeReport, type NativeResult, type NativeStatus } from './model.js'

const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/u

interface Reading {
  project: string
  results: NativeResult[]
  /** Spec that first used each case ID. */
  cases: Map<string, object>
  seen: Set<string>
  total: number
  unidentified: number
  foreign: number
}

interface Spec {
  source: object
  caseId: string | null
  file: string
}

function record(value: unknown, where: string) {
  check(isRecord(value), where + ' must be an object')
  return value
}

function entries(value: unknown, where: string) {
  return list(value, where, LIMITS.attempts)
}

function index(value: unknown, where: string, min: number) {
  check(
    typeof value === 'number' && Number.isSafeInteger(value) && value >= min,
    where + ' must be an integer of at least ' + min,
  )
  return value
}

function duration(value: unknown, where: string) {
  check(
    typeof value === 'number' && Number.isFinite(value) && value >= 0,
    where + ' must be a finite number of at least 0',
  )
  return value
}

function time(value: unknown, where: string) {
  const epoch = typeof value === 'string' && ISO_TIME.test(value) ? Date.parse(value) : Number.NaN
  check(Number.isFinite(epoch), where + ' must be an ISO 8601 date and time')
  return epoch
}

function attempt(
  value: unknown,
  identity: Pick<NativeResult, 'caseId' | 'file' | 'repeat' | 'expectedStatus'>,
): NativeResult {
  const data = record(value, 'Playwright result')
  const status: NativeStatus =
    data.status === undefined
      ? 'interrupted'
      : oneOf(data.status, 'Playwright result status', testStatuses)
  return {
    ...identity,
    retry: index(data.retry, 'Playwright result retry', 0),
    status,
    workerIndex: index(data.workerIndex, 'Playwright result workerIndex', -1),
    parallelIndex: index(data.parallelIndex, 'Playwright result parallelIndex', -1),
    startedAt: time(data.startTime, 'Playwright result startTime'),
    durationMs: duration(data.duration, 'Playwright result duration'),
  }
}

function keep(reading: Reading, result: NativeResult) {
  const key = JSON.stringify([result.caseId, result.repeat, result.retry])
  check(!reading.seen.has(key), 'Playwright report repeats one attempt of a case')
  reading.seen.add(key)
  reading.results.push(result)
}

function claim(reading: Reading, caseId: string, source: object) {
  const owner = reading.cases.get(caseId) ?? source
  check(owner === source, 'Playwright report uses one case ID on two specs')
  reading.cases.set(caseId, source)
}

function readTests(reading: Reading, spec: Spec, tests: unknown[]) {
  let repeat = 0
  for (const item of tests) {
    const data = record(item, 'Playwright test')
    const results = entries(data.results, 'Playwright test results')
    reading.total += results.length
    check(reading.total <= LIMITS.attempts, 'Playwright report has too many results')
    check(typeof data.projectName === 'string', 'Playwright test projectName must be text')
    if (data.projectName !== reading.project) reading.foreign += results.length
    else if (spec.caseId === null) reading.unidentified += 1
    else {
      const { caseId, file, source } = spec
      claim(reading, caseId, source)
      const expectedStatus = oneOf(data.expectedStatus, 'Playwright expectedStatus', testStatuses)
      const identity = { caseId, file, repeat, expectedStatus }
      for (const result of results) keep(reading, attempt(result, identity))
      repeat += 1
    }
  }
}

function readSpec(reading: Reading, value: unknown) {
  const data = record(value, 'Playwright spec')
  check(typeof data.title === 'string', 'Playwright spec title must be text')
  const spec = {
    source: data,
    caseId: caseIdFromTitle(data.title),
    file: text(data.file, 'Playwright spec file', 1000),
  }
  readTests(reading, spec, entries(data.tests, 'Playwright spec tests'))
}

function readSuites(reading: Reading, suites: unknown[], depth: number) {
  check(depth <= LIMITS.suiteDepth, 'Playwright suites are nested too deeply')
  for (const item of suites) {
    const suite = record(item, 'Playwright suite')
    for (const spec of entries(suite.specs, 'Playwright suite specs')) readSpec(reading, spec)
    if (suite.suites !== undefined)
      readSuites(reading, entries(suite.suites, 'Playwright suites'), depth + 1)
  }
}

function resolved(value: unknown) {
  const config = isRecord(value) ? value : {}
  const { workers, fullyParallel } = config
  return {
    workers:
      typeof workers === 'number' && Number.isSafeInteger(workers) && workers >= 1 ? workers : null,
    fullyParallel: typeof fullyParallel === 'boolean' ? fullyParallel : null,
  }
}

function order(left: NativeResult, right: NativeResult) {
  return (
    compareText(left.caseId, right.caseId) || left.repeat - right.repeat || left.retry - right.retry
  )
}

/**
 * Reduce a native Playwright JSON report to the results of one project. Messages, attachments,
 * steps and output are never kept. Errors name the field and never repeat its content.
 */
export function readNativeReport(value: unknown, nativeProject: string): NativeReport {
  const report = record(value, 'Playwright report')
  const stats = record(report.stats, 'Playwright stats')
  const reading: Reading = {
    project: nativeProject,
    results: [],
    cases: new Map(),
    seen: new Set(),
    total: 0,
    unidentified: 0,
    foreign: 0,
  }
  readSuites(reading, entries(report.suites, 'Playwright suites'), 1)
  return {
    fingerprint: sha256(canonical(value)),
    startedAt: time(stats.startTime, 'Playwright stats startTime'),
    durationMs: duration(stats.duration, 'Playwright stats duration'),
    ...resolved(report.config),
    globalErrors: entries(report.errors, 'Playwright errors').length,
    results: reading.results.sort(order),
    unidentified: reading.unidentified,
    foreign: reading.foreign,
  }
}
