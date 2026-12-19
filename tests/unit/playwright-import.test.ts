import assert from 'node:assert/strict'
import { test } from 'node:test'

import { diagnoseForensics } from '../../src/modules/automation/diagnostics/forensics.js'
import {
  normalizePlaywright,
  type PlaywrightExpected,
} from '../../src/modules/automation/diagnostics/playwright.js'

const expected: PlaywrightExpected = {
  organization: 'example',
  product: 'billing',
  version: '2',
  run: 'local-run-1',
  reference: { source: 'rule', revision: 'r1' },
}
const scope = {
  organization: 'example',
  product: 'billing',
  environment: 'lab',
  project: 'suite',
  profile: 'web',
  testRevision: 's1',
}
const caseId = JSON.stringify(['a1b2c3', 'invoices.spec.ts', 'shows the paid status'])
const subject = { stage: 'api', target: 'rule', field: '["rows",0,"status"]' }

type Body = Record<string, unknown>

function observation(overrides: Body = {}): Body {
  return {
    criterion: { source: 'rule', revision: 'r1' },
    scope,
    delivery: '2',
    channel: 'api',
    path: ['rows', 0, 'status'],
    actual: 'X',
    expected: 'Y',
    ...overrides,
  }
}

const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64')

function attachment(body: unknown, contentType = 'application/json') {
  const encoded = typeof body === 'string' ? body : encode(body)
  return { name: 'qa-observation', contentType, body: encoded }
}

function result(retry: number, status: string, ...bodies: unknown[]) {
  const trace = { name: 'trace', contentType: 'application/zip', path: 'trace.zip' }
  return {
    workerIndex: 0,
    parallelIndex: 0,
    status,
    duration: 12,
    errors: [],
    stdout: [],
    stderr: [],
    retry,
    startTime: '2026-12-18T10:00:00.000Z',
    attachments: [trace, ...bodies.map((body) => attachment(body))],
  }
}

function playwrightTest(results: unknown[], projectName = 'suite') {
  return {
    timeout: 30000,
    annotations: [],
    expectedStatus: 'passed',
    projectId: projectName,
    projectName,
    results,
    status: 'unexpected',
  }
}

function spec(tests: unknown[], title = 'shows the paid status') {
  const location = { file: 'invoices.spec.ts', line: 4, column: 7 }
  return { title, ok: false, tags: [], id: 'a1b2c3', ...location, tests }
}

function report(...tests: unknown[]) {
  const describe = { title: 'invoices', file: 'invoices.spec.ts', line: 3, column: 6 }
  return {
    config: { version: '1.49.0' },
    suites: [
      {
        title: 'invoices.spec.ts',
        file: 'invoices.spec.ts',
        line: 0,
        column: 0,
        specs: [],
        suites: [{ ...describe, specs: [spec(tests)] }],
      },
    ],
    errors: [],
    stats: { expected: 0, unexpected: 1, flaky: 0, skipped: 0 },
  }
}

/** One spec, one project, one test whose results are the given retries. */
const run = (...results: unknown[]) => report(playwrightTest(results))
const diagnose = (value: unknown) => diagnoseForensics(normalizePlaywright(value, expected))

test('a failed attempt reports the first diverging checkpoint with its identity', () => {
  const manifest = normalizePlaywright(run(result(0, 'failed', observation())), expected)
  assert.deepEqual(manifest.checkpoints, [{ subject, expected: 'Y' }])
  assert.deepEqual(manifest.batch.expected, [{ run: 'local-run-1', caseId, repeat: 0, retry: 0 }])
  assert.equal(manifest.batch.delivery, '2')
  assert.deepEqual(manifest.batch.scope, scope)
  const output = diagnoseForensics(manifest)
  assert.equal(output.reconciliation.verdict, 'complete')
  const [attempt] = output.attempts
  assert.equal(attempt?.verdict, 'divergence')
  assert.equal(attempt?.verdict === 'divergence' && attempt.observed.value, 'X')
})

test('matching values pass and the user interface is a separate subject', () => {
  const ui = observation({ channel: 'ui', actual: 'Y' })
  const output = diagnose(run(result(0, 'passed', observation({ actual: 'Y' }), ui)))
  assert.equal(output.attempts[0]?.verdict, 'no-observed-divergence')
  assert.deepEqual(
    output.attempts[0]?.verified.map((entry) => entry.subject.stage),
    ['api', 'ui'],
  )
})

test('each retry is a separate attempt and a flaky case is reported', () => {
  const output = diagnose(
    run(result(0, 'failed', observation()), result(1, 'passed', observation({ actual: 'Y' }))),
  )
  assert.deepEqual(
    output.attempts.map(({ attempt, verdict }) => [attempt.retry, verdict]),
    [
      [0, 'divergence'],
      [1, 'no-observed-divergence'],
    ],
  )
  assert.deepEqual(output.reconciliation.unstableCases, [caseId])
})

test('repeated tests receive distinct repeat indexes', () => {
  const first = playwrightTest([result(0, 'passed', observation({ actual: 'Y' }))])
  const second = playwrightTest([result(0, 'failed', observation())])
  const manifest = normalizePlaywright(report(first, second), expected)
  assert.deepEqual(
    manifest.batch.expected.map((attempt) => attempt.repeat),
    [0, 1],
  )
})

test('insufficient observations are inconclusive and never invent operands', () => {
  const otherRule = { criterion: { source: 'rule', revision: 'r0' } }
  const cases: [unknown[], string][] = [
    [[observation({ actual: null })], 'playwright-actual-missing'],
    [[observation({ controlBefore: 'Z' })], 'playwright-control-incomplete'],
    [[], 'playwright-no-observation'],
    [[observation(otherRule)], 'playwright-criterion-mismatch'],
    [[observation({ path: [] })], 'playwright-observation-identity'],
    [[observation({ actual: { nested: true } })], 'playwright-observation-value'],
    [[{ actual: 'X' }], 'playwright-observation-shape'],
    [[observation({ expected: null })], 'playwright-expected-missing'],
    [[observation(), observation({ delivery: '1' })], 'playwright-mixed-identity'],
  ]
  for (const [bodies, code] of cases) {
    const output = diagnose(run(result(0, 'failed', observation()), result(1, 'failed', ...bodies)))
    assert.deepEqual(output.reconciliation.attempts[1]?.terminal, { kind: 'interrupted', code })
    const verdict = output.attempts.find((entry) => entry.attempt.retry === 1)
    assert.equal(verdict?.verdict, 'inconclusive', code)
    assert.equal(verdict?.verdict === 'inconclusive' && verdict.reason, 'checkpoint-missing', code)
  }
})

test('an observation alone with a missing actual still yields an inconclusive checkpoint', () => {
  const output = diagnose(run(result(0, 'failed', observation({ actual: null }))))
  assert.equal(output.attempts[0]?.verdict, 'inconclusive')
})

test('undecodable attachments are inconclusive', () => {
  const cases: [ReturnType<typeof attachment>, string][] = [
    [attachment('not base64!'), 'playwright-observation-body'],
    [attachment(Buffer.from('{').toString('base64')), 'playwright-observation-body'],
    [attachment(observation(), 'text/plain'), 'playwright-observation-content-type'],
  ]
  for (const [body, code] of cases) {
    const raw = { ...result(1, 'failed'), attachments: [body] }
    const output = diagnose(run(result(0, 'failed', observation()), raw))
    assert.deepEqual(output.reconciliation.attempts[1]?.terminal, { kind: 'interrupted', code })
  }
})

test('a status that contradicts the observation is not attributed', () => {
  const output = diagnose(run(result(0, 'passed', observation())))
  assert.deepEqual(output.attempts, [])
  assert.equal(output.unresolved[0]?.reason, 'missing-valid-trace')
  assert.equal(output.reconciliation.attempts[0]?.state, 'invalid')
})

test('a changed control value is inconclusive while a stable control keeps the diagnosis', () => {
  const stable = observation({ controlBefore: 'Z', controlAfter: 'Z' })
  const moved = observation({ controlBefore: 'Z', controlAfter: 'W' })
  const output = diagnose(run(result(0, 'failed', stable), result(1, 'failed', moved)))
  assert.equal(output.attempts[0]?.verdict, 'divergence')
  assert.deepEqual(
    output.unresolved.map((entry) => [entry.attempt.retry, entry.reason]),
    [[1, 'missing-valid-trace']],
  )
})

test('duplicate retries keep the batch incomplete and conflicting ones stay unresolved', () => {
  const same = diagnose(run(result(0, 'failed', observation()), result(0, 'failed', observation())))
  assert.equal(same.reconciliation.verdict, 'incomplete')
  assert.deepEqual(
    same.reconciliation.attempts.map((entry) => entry.state),
    ['matched', 'duplicate'],
  )
  const rival = diagnose(
    run(result(0, 'failed', observation()), result(0, 'passed', observation({ actual: 'Y' }))),
  )
  assert.equal(rival.unresolved[0]?.reason, 'conflicting-traces')
})

test('a missing retry and foreign or historical observations stay unresolved', () => {
  const output = diagnose(
    run(
      result(0, 'failed', observation()),
      result(2, 'failed', observation({ delivery: '1' })),
      result(3, 'failed', observation({ scope: { ...scope, product: 'other' } })),
    ),
  )
  assert.deepEqual(
    output.unresolved.map((entry) => entry.attempt.retry),
    [1, 2, 3],
  )
  assert.deepEqual(
    output.reconciliation.attempts.map((entry) => entry.state),
    ['matched', 'historical', 'foreign'],
  )
})

test('an observation from another project is not attributed to this test', () => {
  const foreign = observation({ scope: { ...scope, project: 'admin' } })
  const output = diagnose(run(result(0, 'failed', foreign)))
  assert.deepEqual(output.reconciliation.attempts[0]?.terminal, {
    kind: 'interrupted',
    code: 'playwright-project-mismatch',
  })
})

test('skipped results remain skipped without evidence', () => {
  const output = diagnose(run(result(0, 'failed', observation()), result(1, 'skipped')))
  assert.deepEqual(output.reconciliation.attempts[1]?.terminal, {
    kind: 'skipped',
    code: 'playwright-skipped',
  })
})

test('structural and identity violations fail closed', () => {
  const one = playwrightTest([result(0, 'failed', observation())])
  const twoSpecs = report(one)
  twoSpecs.suites[0]?.suites[0]?.specs.push(spec([one], 'another title'))
  const otherScope = { scope: { ...scope, environment: 'other' } }
  const cases: [unknown, RegExp, PlaywrightExpected?][] = [
    [twoSpecs, /exactly one spec/],
    [run(result(1, 'failed'), result(0, 'failed')), /retry order/],
    [report(one, playwrightTest([result(0, 'failed')], 'other')), /one project/],
    [run(result(0, 'failed', observation({ delivery: '9' }))), /expected identity/],
    [
      run(result(0, 'failed', observation()), result(1, 'failed', observation({ expected: 'Q' }))),
      /expected value/,
    ],
    [
      run(result(0, 'failed', observation()), result(1, 'failed', observation(otherScope))),
      /test scope/,
    ],
    [run(result(0, 'unknown', observation())), /test result/],
    [{ ...run(), suites: 'x' }, /suites/],
    [null, /JSON report/],
    [run(result(0, 'failed', observation())), /import identity/, { ...expected, run: ' x' }],
  ]
  for (const [value, message, identity] of cases)
    assert.throws(() => normalizePlaywright(value, identity ?? expected), message)
})

test('bounds retries and keeps spec identities distinct across groups', () => {
  const value = run(result(0, 'failed', observation()))
  const row = value.suites[0]?.suites[0]?.specs[0]
  assert.ok(row)
  row.id = 'different'
  assert.notEqual(normalizePlaywright(value, expected).batch.expected[0]?.caseId, caseId)
  row.id = ''
  assert.throws(() => diagnose(value), /identity/)
  assert.throws(() => diagnose(run(result(100, 'passed', observation()))), /result/)
  assert.throws(
    () => diagnose(run(...Array.from({ length: 101 }, () => result(0, 'passed', observation())))),
    /test/,
  )
  assert.throws(() => diagnose(run()), /observation/)
})

test('interruptions, timeouts and missing attachment bodies do not confirm divergence', () => {
  for (const status of ['timedOut', 'interrupted', 'skipped']) {
    const manifest = normalizePlaywright(run(result(0, status, observation())), expected)
    assert.equal(
      manifest.batch.traces[0]?.terminal.kind,
      status === 'skipped' ? 'skipped' : 'interrupted',
    )
    assert.notEqual(diagnoseForensics(manifest).attempts[0]?.verdict, 'divergence')
  }
  const file = { name: 'qa-observation', contentType: 'application/json', path: 'unread.json' }
  const bad = { ...result(1, 'failed'), attachments: [file] }
  assert.notEqual(
    diagnose(run(result(0, 'failed', observation()), bad)).attempts[1]?.verdict,
    'divergence',
  )
  assert.throws(
    () => diagnose(run({ ...bad, attachments: Array.from({ length: 101 }, () => file) })),
    /attachments/,
  )
})
