import assert from 'node:assert/strict'
import { test } from 'node:test'

import { readNativeReport } from '../../src/modules/automation/maintenance/benchmark/playwright.js'
import { canonical, sha256 } from '../../src/modules/automation/oracle/values.js'

const START = '2026-01-02T03:04:05.000Z'
const result = (extra: object = {}) => ({
  workerIndex: 0,
  parallelIndex: 0,
  status: 'passed',
  duration: 12.5,
  retry: 0,
  startTime: START,
  ...extra,
})
const entry = (extra: object = {}) => ({
  projectName: '',
  expectedStatus: 'passed',
  results: [result()],
  ...extra,
})
const spec = (title: string, tests: unknown[] = [entry()], extra: object = {}) => ({
  title,
  file: 'orders.spec.ts',
  tests,
  ...extra,
})
const report = (specs: unknown[], extra: object = {}) => ({
  config: { workers: 4, fullyParallel: true },
  suites: [{ title: 'orders.spec.ts', specs }],
  errors: [],
  stats: { startTime: START, duration: 1500 },
  ...extra,
})

test('reduces a report to identity, placement and time', () => {
  const value = report([spec('cancels an order [ORD-01]')])
  assert.deepEqual(readNativeReport(value, ''), {
    fingerprint: sha256(canonical(value)),
    startedAt: Date.UTC(2026, 0, 2, 3, 4, 5),
    durationMs: 1500,
    workers: 4,
    fullyParallel: true,
    globalErrors: 0,
    results: [
      {
        caseId: 'ORD-01',
        file: 'orders.spec.ts',
        repeat: 0,
        retry: 0,
        status: 'passed',
        expectedStatus: 'passed',
        workerIndex: 0,
        parallelIndex: 0,
        startedAt: Date.UTC(2026, 0, 2, 3, 4, 5),
        durationMs: 12.5,
      },
    ],
    unidentified: 0,
    foreign: 0,
  })
})

test('never retains messages, attachments, steps or output', () => {
  const noisy = result({
    status: 'failed',
    error: { message: 'PRIVATE-MESSAGE' },
    errors: [{ message: 'PRIVATE-MESSAGE' }],
    stdout: [{ text: 'PRIVATE-OUTPUT' }],
    attachments: [{ name: 'PRIVATE-FILE' }],
    steps: [{ title: 'PRIVATE-STEP' }],
  })
  const value = report([spec('order [ORD-01]', [entry({ results: [noisy] })])], {
    errors: [{ message: 'PRIVATE-GLOBAL' }, { message: 'PRIVATE-GLOBAL' }],
  })
  const read = readNativeReport(value, '')
  assert.equal(read.globalErrors, 2)
  assert.doesNotMatch(JSON.stringify(read), /PRIVATE/)
})

test('selects one project, numbers repeats and sorts by case, repeat and retry', () => {
  const retried = entry({
    projectName: 'api',
    results: [result({ retry: 1 }), result({ status: 'failed' })],
  })
  const other = entry({ projectName: 'web', results: [result(), result({ retry: 1 })] })
  const value = report([
    spec('second [ORD-02]', [other, retried, entry({ projectName: 'api' })]),
    spec('first [ORD-01]', [entry({ projectName: 'api' })]),
    spec('no identity', [entry({ projectName: 'api' }), other]),
    spec('foreign only [ORD-01]', [other]),
  ])
  const read = readNativeReport(value, 'api')
  assert.deepEqual(
    read.results.map(({ caseId, repeat, retry, status }) => [caseId, repeat, retry, status]),
    [
      ['ORD-01', 0, 0, 'passed'],
      ['ORD-02', 0, 0, 'failed'],
      ['ORD-02', 0, 1, 'passed'],
      ['ORD-02', 1, 0, 'passed'],
    ],
  )
  assert.equal(read.unidentified, 1)
  assert.equal(read.foreign, 6)
})

test('walks nested suites up to the depth limit', () => {
  const nest = (depth: number): object =>
    depth === 1 ? { specs: [spec('deep [ORD-09]')] } : { specs: [], suites: [nest(depth - 1)] }
  const read = readNativeReport(report([], { suites: [nest(32)] }), '')
  assert.equal(read.results[0]?.caseId, 'ORD-09')
  assert.throws(() => readNativeReport(report([], { suites: [nest(33)] }), ''), /nested too deeply/)
})

test('keeps unresolved settings as null instead of guessing', () => {
  const invalid: unknown[] = [
    undefined,
    null,
    {},
    { workers: 0, fullyParallel: 'true' },
    { workers: 1.5, fullyParallel: 1 },
    { workers: '4' },
  ]
  for (const config of invalid) {
    const read = readNativeReport(report([], { config }), '')
    assert.deepEqual([read.workers, read.fullyParallel], [null, null])
  }
})

test('reads a missing status as interrupted and a worker that never started', () => {
  const stopped = result({ status: undefined, workerIndex: -1, parallelIndex: -1, duration: 0 })
  const value = report([spec('order [ORD-01]', [entry({ results: [stopped] })])])
  const [first] = readNativeReport(value, '').results
  assert.deepEqual(
    [first?.status, first?.workerIndex, first?.parallelIndex, first?.durationMs],
    ['interrupted', -1, -1, 0],
  )
})

test('accepts a time with an offset', () => {
  const value = report([], { stats: { startTime: '2026-01-02T00:04:05-03:00', duration: 0 } })
  assert.equal(readNativeReport(value, '').startedAt, Date.UTC(2026, 0, 2, 3, 4, 5))
})

test('refuses a repeated attempt and a case ID shared by two specs', () => {
  const twice = entry({ results: [result(), result()] })
  assert.throws(
    () => readNativeReport(report([spec('a [ORD-01]', [twice])]), ''),
    /repeats one attempt/,
  )
  assert.throws(
    () => readNativeReport(report([spec('a [ORD-01]'), spec('b [ORD-01]')]), ''),
    /one case ID on two specs/,
  )
})

test('bounds the number of results', () => {
  const results = Array.from({ length: 25001 }, () => result())
  const other = entry({ projectName: 'web', results })
  assert.throws(() => readNativeReport(report([spec('a', [other, other])]), ''), /too many results/)
})

const withResult = (extra: object) =>
  report([spec('order [ORD-01]', [entry({ results: [result(extra)] })])])

const refused: [string, unknown, RegExp][] = [
  ['not an object', 'PRIVATE', /report must be an object/],
  ['no stats', report([], { stats: undefined }), /stats must be an object/],
  ['no suites', report([], { suites: undefined }), /suites must be a list/],
  ['no errors', report([], { errors: {} }), /errors must be a list/],
  ['bad suite', report([], { suites: [1] }), /suite must be an object/],
  ['no specs', report([], { suites: [{}] }), /specs must be a list/],
  ['bad nested suites', report([], { suites: [{ specs: [], suites: {} }] }), /suites must be/],
  ['bad spec', report([null]), /spec must be an object/],
  ['no title', report([{ tests: [], file: 'a.ts' }]), /title must be text/],
  ['no file', report([spec('a [ORD-01]', [], { file: undefined })]), /spec file/],
  ['no tests', report([{ title: 'a', file: 'a.ts' }]), /tests must be a list/],
  ['bad test', report([spec('a', [1])]), /test must be an object/],
  ['no results', report([spec('a', [{ projectName: '' }])]), /results must be a list/],
  ['no project', report([spec('a', [{ results: [] }])]), /projectName must be text/],
  [
    'bad expected status',
    report([spec('a [ORD-01]', [entry({ expectedStatus: 'PRIVATE' })])]),
    /expectedStatus must be one of/,
  ],
  ['bad result', report([spec('a [ORD-01]', [entry({ results: [3] })])]), /result must be/],
  ['bad status', withResult({ status: 'PRIVATE' }), /status must be one of/],
  ['negative retry', withResult({ retry: -1 }), /retry must be an integer of at least 0/],
  ['worker below -1', withResult({ workerIndex: -2 }), /workerIndex/],
  ['fractional parallel', withResult({ parallelIndex: 0.5 }), /parallelIndex/],
  ['negative duration', withResult({ duration: -1 }), /duration must be a finite number/],
  ['text duration', withResult({ duration: '1' }), /duration/],
  ['bad result time', withResult({ startTime: 'PRIVATE' }), /ISO 8601/],
  ['numeric result time', withResult({ startTime: 5 }), /ISO 8601/],
  [
    'impossible time',
    report([], { stats: { startTime: '2026-13-40T99:00:00Z', duration: 0 } }),
    /ISO 8601/,
  ],
  ['no duration', report([], { stats: { startTime: START } }), /stats duration/],
]

test('refuses malformed reports without repeating their content', () => {
  for (const [name, value, message] of refused)
    assert.throws(
      () => readNativeReport(value, ''),
      (error: unknown) => message.test(String(error)) && !String(error).includes('PRIVATE'),
      name,
    )
})
