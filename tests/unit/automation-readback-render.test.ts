import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'

import type { planAutomation } from '../../src/modules/automation/decision/index.js'
import {
  evidenceFiles,
  readbackMarker,
} from '../../src/modules/automation/project/evidence-files.js'
import type { ApiScript } from '../../src/modules/automation/project/input.js'
import { renderApi } from '../../src/modules/automation/project/render.js'
import { API_TEMPLATES, type ApiTemplate } from '../support/api-suites.js'
import { loadGenerated } from '../support/load-generated.js'

const resource = '/orders/12'
const local = 'http://127.0.0.1:3000'
const subject = { stage: 'persistence', target: resource, field: 'summary.total' }
const rule: Extract<ReturnType<typeof planAutomation>, { decision: 'automate' }> = {
  id: 'ORDER-12',
  product: 'store',
  criterion: 'order-total',
  revision: '1',
  layer: 'backend',
  subject: subject.field,
  decision: 'automate',
  reason: 'reviewed-repeatable-effect',
  expected: 9,
  source: 'docs/order.md',
  readback: { resource, initial: 18 },
}

const script: ApiScript = {
  layer: 'backend',
  domain: 'orders',
  behavior: 'apply-discount',
  title: 'Applies the discount',
  suite: 'Order totals',
  scope: 'Synthetic order on localhost',
  limit: 'No external services',
  setup: [
    { method: 'POST', path: '/orders', status: 201, data: { id: 12 } },
    { method: 'PATCH', path: resource, status: 204, data: { action: 'apply-discount' } },
  ],
  request: { method: 'GET', status: 200, path: resource },
}

interface RunOptions {
  initial?: number
  written?: number
  finalStatus?: number
  finalValue?: number | null
  omitTotal?: boolean
}

function simulatedRun(
  template: ApiTemplate,
  runOptions: RunOptions = {},
  expected: number | null = 9,
) {
  const { spec, helper } = template.render({ ...rule, expected }, script)
  const sequence: string[] = []
  const observations: unknown[] = []
  const beforeWrite: unknown[] = []
  const cookieJar: string[] = []
  const writeResponse = (status: number) => ({
    status: () => status,
    json: () => assert.fail('A write response is not a persisted readback'),
  })
  const request = {
    post(path: string) {
      assert.equal(path, '/orders')
      sequence.push('prepare')
      return writeResponse(201)
    },
    patch(path: string, options: unknown) {
      assert.equal(path, resource)
      assert.deepEqual(options, {
        maxRedirects: 0,
        headers: { 'content-type': 'application/json' },
        data: JSON.stringify({ action: 'apply-discount' }),
      })
      sequence.push('write')
      cookieJar.push('discount-preview=9')
      return writeResponse(runOptions.written ?? 204)
    },
  }
  let readers = 0
  const isolatedRequest = {
    newContext(configuration: unknown) {
      assert.deepEqual(configuration, { baseURL: local })
      const reader = ++readers
      sequence.push('open ' + reader)
      if (reader === 2) assert.deepEqual(cookieJar, ['discount-preview=9'])
      return {
        get(path: string, options: unknown) {
          assert.equal(path, resource)
          assert.deepEqual(options, { maxRedirects: 0 })
          sequence.push('get ' + reader)
          const status = reader === 1 ? 200 : (runOptions.finalStatus ?? 200)
          const total =
            reader === 1
              ? (runOptions.initial ?? 18)
              : runOptions.finalValue === undefined
                ? 9
                : runOptions.finalValue
          return {
            status: () => status,
            json: () => {
              assert.equal(status, 200, 'Status must be asserted before decoding the read')
              return { summary: reader > 1 && runOptions.omitTotal ? {} : { total } }
            },
          }
        },
        dispose() {
          sequence.push('close ' + reader)
        },
      }
    },
  }
  let execute:
    ((fixtures: { request: typeof request }, testInfo: object) => Promise<void>) | undefined
  const runner = Object.assign(
    (_title: string, body: NonNullable<typeof execute>) => {
      execute = body
    },
    {
      describe: (_title: string, body: () => void) => body(),
      step: async (title: string, body: () => Promise<unknown>) => {
        sequence.push(title)
        return body()
      },
    },
  )
  loadGenerated(spec, {
    '@playwright/test': {
      test: runner,
      request: isolatedRequest,
      expect: (actual: unknown, label: string) => ({
        toBe: (expected: unknown) => assert.equal(actual, expected, label),
      }),
    },
    ...template.modules(helper),
    [template.support + 'base-url.ts']: { labBaseUrl: () => local },
    [template.support + 'comparison-playwright.ts']: {
      playwrightComparison(check: { subject: unknown }) {
        assert.deepEqual(check.subject, subject)
        return {
          label: 'Central comparison',
          beforeWrite(value: unknown) {
            sequence.push('record initial')
            beforeWrite.push(value)
          },
          observe: (value: unknown) => observations.push(value),
          execute: (body: () => Promise<void>) => body(),
        }
      },
    },
  })
  assert.ok(execute)
  return { result: execute({ request }, {}), sequence, observations, beforeWrite }
}

function reads({ steps }: ApiTemplate) {
  const initialRead = ['prepare', steps.initial, 'open 1', 'get 1', 'close 1']
  const finalRead = [steps.final, 'open 2', 'get 2', 'close 2']
  return { initialRead, finalRead }
}

test('verifies the field before and after the write using separate disposable contexts', async () => {
  for (const template of API_TEMPLATES) {
    const { initialRead, finalRead } = reads(template)
    const { result, sequence, observations, beforeWrite } = simulatedRun(template)
    await result
    assert.deepEqual(sequence, [...initialRead, 'record initial', 'write', ...finalRead])
    assert.deepEqual(beforeWrite, [18])
    assert.deepEqual(observations, [9])
  }
})

test('a reviewed null readback requires a present field after the write', async () => {
  for (const template of API_TEMPLATES) {
    const control = simulatedRun(template, { finalValue: null }, null)
    await control.result
    assert.deepEqual(control.beforeWrite, [18])
    assert.deepEqual(control.observations, [null])
    const missing = simulatedRun(template, { omitTotal: true }, null)
    await assert.rejects(missing.result, /Central comparison/)
    assert.deepEqual(missing.beforeWrite, [18])
    assert.deepEqual(missing.observations, [undefined])
    assert.deepEqual(missing.sequence, control.sequence)
  }
})

test('isolates the central mismatch from initial, write and final status failures', async () => {
  for (const template of API_TEMPLATES) {
    const { failures } = template
    const { initialRead, finalRead } = reads(template)
    const cases = [
      { options: { initial: 9 }, error: failures.initial, sequence: initialRead, values: [] },
      {
        options: { written: 302 },
        error: failures.write,
        sequence: [...initialRead, 'record initial', 'write'],
        values: [],
      },
      {
        options: { finalStatus: 302 },
        error: failures.final,
        sequence: [...initialRead, 'record initial', 'write', ...finalRead],
        values: [],
      },
      {
        options: { finalValue: 18 },
        error: /Central comparison/,
        sequence: [...initialRead, 'record initial', 'write', ...finalRead],
        values: [18],
      },
    ]
    for (const example of cases) {
      const { result, sequence, observations } = simulatedRun(template, example.options)
      await assert.rejects(result, example.error)
      assert.deepEqual(sequence, example.sequence)
      assert.deepEqual(observations, example.values)
    }
  }
})

test('keeps reviewed operands in the spec and supports a write with no earlier setup', () => {
  const last = script.setup.at(-1)
  assert.ok(last)
  const operation = { ...script, setup: [last] }
  for (const template of API_TEMPLATES) {
    const { spec, helper } = template.render(rule, operation)
    assert.doesNotMatch(helper, /prepare|\b9\b|\b18\b|summary\.total/)
    assert.doesNotMatch(spec, /prepare\(request\)/)
    assert.doesNotMatch(helper + spec, /prepararDados/)
    assert.match(spec, /toBe\(18\)/)
    if (template.language === 'en') assert.match(spec, /const expected = 9/)
    else assert.match(spec, /const esperado = 9/)
  }
  assert.throws(() => renderApi(rule, operation, false), /comparison support/)
})

test('marks API support files and publishes both observed operands of a completed readback', (context) => {
  assert.equal(readbackMarker, '// QA readback v3')
  const root = mkdtempSync(join(tmpdir(), 'qa-readback-evidence-'))
  context.after(() => rmSync(root, { recursive: true, force: true }))
  const files = evidenceFiles('api', 'orders', 'store')
  const frontend = evidenceFiles('playwright', 'orders', 'store')
  assert.ok('src/support/comparison-playwright.ts' in files)
  assert.ok('src/support/comparison-playwright.ts' in frontend)
  for (const path of [
    'src/support/comparison-model.ts',
    'src/support/comparison-writer.ts',
    'src/support/comparison-playwright.ts',
  ] as const) {
    assert.ok(files[path].startsWith(readbackMarker + '\n'))
    assert.ok(!frontend[path].includes(readbackMarker))
  }
  for (const [path, source] of Object.entries(files)) {
    const output = join(root, path)
    mkdirSync(dirname(output), { recursive: true })
    writeFileSync(output, source)
  }

  const run = spawnSync(
    process.execPath,
    [
      '--input-type=module',
      '--eval',
      `
      import { playwrightComparison } from './src/support/comparison-playwright.ts'
      import ComparisonReporter from './src/support/comparison-reporter.ts'

      const reporter = new ComparisonReporter()
      async function complete(caseId, initial, observed) {
        const attachments = []
        const info = {
          repeatEachIndex: 0,
          attach: async (name, { body }) => attachments.push({ name, body: Buffer.from(body) }),
        }
        const comparison = playwrightComparison({
          caseId, product: 'store', expected: 9, subject: ${JSON.stringify(subject)},
        }, info)
        let error
        await comparison.execute(async () => {
          if (initial !== undefined) comparison.beforeWrite(initial)
          comparison.observe(observed)
          if (observed !== 9) {
            throw Object.assign(new Error(comparison.label + ': expected 9'), {
              matcherResult: { name: 'toBe', pass: false },
            })
          }
        }).catch((failure) => { error = { message: 'Error: ' + failure.message } })
        reporter.onTestEnd({ title: 'Case [' + caseId + ']', expectedStatus: 'passed' }, {
          status: error ? 'failed' : 'passed', errors: error ? [error] : [], error,
          retry: 0, steps: [], attachments,
        })
      }
      await complete('ORDER-12', 18, 21)
      await complete('ORDER-13', undefined, 9)
      reporter.onEnd({ status: 'failed' })
    `,
    ],
    {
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
    },
  )
  assert.equal(run.status, 0, run.stderr)
  const directory = join(root, 'qa-evidence')
  const traces = readdirSync(directory)
    .map((file) => JSON.parse(readFileSync(join(directory, file), 'utf8')))
    .sort((a, b) => String(a.attempt.caseId).localeCompare(String(b.attempt.caseId)))
  assert.partialDeepStrictEqual(traces, [
    {
      attempt: { caseId: 'ORDER-12' },
      events: [
        {
          kind: 'observation',
          sequence: 1,
          subject: { stage: 'api', target: subject.target, field: subject.field },
          value: 18,
        },
        { kind: 'observation', sequence: 2, subject, value: 21 },
        { kind: 'comparison', sequence: 3, actual: 2, expected: { kind: 'literal', value: 9 } },
      ],
      terminal: { kind: 'failed', sequence: 3 },
    },
    {
      attempt: { caseId: 'ORDER-13' },
      events: [],
      terminal: { kind: 'interrupted', code: 'comparison-unrepresentable' },
    },
  ])
})
