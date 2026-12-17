import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test, type TestContext } from 'node:test'

import { evidenceFiles } from '../../src/modules/automation/project/evidence-files.js'

function runCapture(context: TestContext, profile: 'api' | 'playwright', cases: string) {
  const root = mkdtempSync(join(tmpdir(), 'qa-observed-structure-'))
  context.after(() => rmSync(root, { recursive: true, force: true }))
  for (const [path, source] of Object.entries(evidenceFiles(profile, 'orders', 'store'))) {
    const output = join(root, path)
    mkdirSync(dirname(output), { recursive: true })
    writeFileSync(output, source)
  }
  const script = `
    import assert from 'node:assert/strict'
    import { expect } from ${JSON.stringify(import.meta.resolve('playwright/test'))}
    import { playwrightComparison } from './src/support/comparison-playwright.ts'
    import ComparisonReporter from './src/support/comparison-reporter.ts'

    const reporter = new ComparisonReporter()
    async function capture(caseId, observed, options = {}) {
      const stage = options.stage ?? ${JSON.stringify(profile === 'api' ? 'api' : 'ui')}
      const subject = { stage, target: stage === 'persistence' ? '/orders/12' : 'total', field: 'total' }
      const expected = options.expected ?? 4
      const attachments = []
      const comparison = playwrightComparison({ caseId, product: 'store', subject, expected }, {
        repeatEachIndex: 0,
        attach: async (name, { body }) => attachments.push({ name, body: Buffer.from(body) }),
      })
      let error
      await comparison.execute(async () => {
        if (stage === 'persistence') comparison.beforeWrite(options.initial ?? 8)
        comparison.observe(observed)
        expect(observed, comparison.label).toBe(expected)
      }).catch((caught) => {
        if (observed !== null && typeof observed === 'object') {
          assert.equal(caught.matcherResult.actual, observed)
        }
        error = { message: 'Error: ' + caught.message }
      })
      assert.equal(attachments.length, 1)
      const payload = attachments[0].body.toString('utf8')
      assert.equal(payload.includes('private-payload'), false)
      assert.deepEqual(JSON.parse(payload).observation, options.attachment)
      const nativeError = options.unconfirmed ? { message: 'Unrelated native error' } : error
      reporter.onTestEnd({ title: 'Total [' + caseId + ']', expectedStatus: 'passed' }, {
        status: error ? 'failed' : 'passed', errors: nativeError ? [nativeError] : [],
        error: nativeError, retry: 0, steps: [], attachments,
      })
    }
    ${cases}
    reporter.onEnd({ status: 'failed' })
  `
  const run = spawnSync(process.execPath, ['--input-type=module', '--eval', script], {
    cwd: root,
    encoding: 'utf8',
    env: {
      ...process.env,
      QA_CAPTURE: 'comparison',
      QA_ORGANIZATION: 'qa',
      QA_ENVIRONMENT: 'local',
      QA_TEST_REVISION: 'test-revision',
      QA_DELIVERY: 'local-1',
      QA_RUN: 'run',
    },
  })
  assert.equal(run.status, 0, run.stderr)
  const directory = join(root, 'qa-evidence')
  return readdirSync(directory)
    .map((file) => readFileSync(join(directory, file), 'utf8'))
    .map((trace) => {
      assert.equal(trace.includes('private-payload'), false)
      return JSON.parse(trace)
    })
    .sort((a, b) => String(a.attempt.caseId).localeCompare(String(b.attempt.caseId)))
}

test('publishes only the observed structure of a confirmed API mismatch', (context) => {
  const traces = runCapture(
    context,
    'api',
    `
    await capture('array', ['private-payload'], { attachment: { kind: 'array' } })
    await capture('literal', { kind: 'array' }, {
      expected: { kind: 'array' }, attachment: { kind: 'object' },
    })
    await capture('missing', undefined, { attachment: { missing: true } })
    await capture('null', null, { attachment: { value: null } })
    await capture('object', { kind: 'missing' }, { attachment: { kind: 'object' } })
    await capture('string', '4', { attachment: { value: '4' } })
    await capture('unconfirmed', { field: 'private-payload' }, {
      attachment: { kind: 'object' }, unconfirmed: true,
    })
    `,
  )
  const comparison = {
    kind: 'comparison',
    sequence: 2,
    actual: 1,
    expected: { kind: 'literal', value: 4 },
  }
  function failed(caseId: string, value: unknown) {
    return {
      attempt: { caseId },
      events: [
        {
          kind: 'observation',
          sequence: 1,
          subject: { stage: 'api', target: 'total', field: 'total' },
          value,
        },
        comparison,
      ],
      terminal: { kind: 'failed', sequence: 2 },
    }
  }
  assert.partialDeepStrictEqual(traces, [
    failed('array', { kind: 'array' }),
    {
      attempt: { caseId: 'literal' },
      events: [],
      terminal: { kind: 'interrupted', code: 'comparison-unrepresentable' },
    },
    failed('missing', { kind: 'missing' }),
    failed('null', null),
    failed('object', { kind: 'object' }),
    failed('string', '4'),
    {
      attempt: { caseId: 'unconfirmed' },
      events: [],
      terminal: { kind: 'interrupted', code: 'native-comparison-unconfirmed' },
    },
  ])
  assert.deepEqual(
    traces.map(({ events }) => events.length),
    [2, 0, 2, 2, 2, 2, 0],
  )
})

test('describes the structure only for the final persistence observation', (context) => {
  const traces = runCapture(
    context,
    'api',
    `
    await capture('initial', ['private-payload'], {
      stage: 'persistence', initial: { kind: 'array' }, attachment: { kind: 'array' },
    })
    await capture('readback', { kind: 'array', detail: 'private-payload' }, {
      stage: 'persistence', attachment: { kind: 'object' },
    })
    `,
  )
  assert.partialDeepStrictEqual(traces, [
    {
      attempt: { caseId: 'initial' },
      events: [],
      terminal: { kind: 'interrupted', code: 'comparison-unrepresentable' },
    },
    {
      attempt: { caseId: 'readback' },
      events: [
        {
          kind: 'observation',
          sequence: 1,
          subject: { stage: 'api', target: '/orders/12', field: 'total' },
          value: 8,
        },
        {
          kind: 'observation',
          sequence: 2,
          subject: { stage: 'persistence', target: '/orders/12', field: 'total' },
          value: { kind: 'object' },
        },
        { kind: 'comparison', sequence: 3, actual: 2, expected: { kind: 'literal', value: 4 } },
      ],
      terminal: { kind: 'failed', sequence: 3 },
    },
  ])
  assert.deepEqual(
    traces.map(({ events }) => events.length),
    [0, 3],
  )
})

test('leaves non-scalar observations unsupported by the web collector', (context) => {
  const traces = runCapture(
    context,
    'playwright',
    `await capture('web', { kind: 'object', detail: 'private-payload' })`,
  )
  assert.partialDeepStrictEqual(traces, [
    {
      attempt: { caseId: 'web' },
      events: [],
      terminal: { kind: 'interrupted', code: 'native-comparison-unconfirmed' },
    },
  ])
  assert.deepEqual(
    traces.map(({ events }) => events.length),
    [0],
  )
})
