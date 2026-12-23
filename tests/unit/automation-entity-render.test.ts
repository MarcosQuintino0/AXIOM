import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { pathToFileURL } from 'node:url'

import type { planAutomation } from '../../src/modules/automation/decision/index.js'
import type { Subject, Trace } from '../../src/modules/automation/diagnostics/types.js'
import { entityMarker, evidenceFiles } from '../../src/modules/automation/project/evidence-files.js'
import type { ApiScript } from '../../src/modules/automation/project/input.js'
import { supportsEntity, supportsReadback } from '../../src/modules/automation/project/readback.js'
import { API_TEMPLATES, type ApiTemplate } from '../support/api-suites.js'
import { loadGenerated } from '../support/load-generated.js'

const resource = '/orders/12'
const entity = { field: 'order.items.0.id', value: 12 }
const rule = {
  id: 'ORDER-12',
  product: 'store',
  criterion: 'order-total',
  revision: '1',
  layer: 'backend',
  subject: 'summary.total',
  decision: 'automate',
  reason: 'reviewed-repeatable-effect',
  expected: 9,
  source: 'docs/order.md',
  entity,
} satisfies Extract<ReturnType<typeof planAutomation>, { decision: 'automate' }>

const script: ApiScript = {
  layer: 'backend',
  domain: 'orders',
  behavior: 'apply-discount',
  title: 'Applies the discount',
  suite: 'Order totals',
  scope: 'Synthetic order on localhost',
  limit: 'No external services',
  setup: [],
  request: { method: 'GET', status: 200, path: resource },
}

function tempProject(context: TestContext, files: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), 'qa-entity-evidence-'))
  context.after(() => rmSync(root, { recursive: true, force: true }))
  for (const [path, source] of Object.entries(files)) {
    const output = join(root, path)
    mkdirSync(dirname(output), { recursive: true })
    writeFileSync(output, source)
  }
  return root
}

test('requires entity support in the full trio while still accepting readback v3', (context) => {
  const files = evidenceFiles('api', 'orders', 'store')
  assert.ok('src/support/comparison-playwright.ts' in files)
  const allPaths = [
    'src/support/comparison-model.ts',
    'src/support/comparison-writer.ts',
    'src/support/comparison-playwright.ts',
  ] as const
  const root = tempProject(context, files)
  assert.equal(supportsReadback(root), true)
  assert.equal(supportsEntity(root), true)
  for (const path of allPaths) {
    writeFileSync(join(root, path), files[path].replace(entityMarker + '\n', ''))
    assert.equal(supportsReadback(root), true, path)
    assert.equal(supportsEntity(root), false, path)
    writeFileSync(join(root, path), files[path].replaceAll('\n', '\r\n'))
    assert.equal(supportsEntity(root), true, path)
  }
})

function captureEnvironment(context: TestContext) {
  const values = {
    QA_CAPTURE: 'comparison',
    QA_ORGANIZATION: 'qa',
    QA_ENVIRONMENT: 'local',
    QA_TEST_REVISION: 'test-revision',
    QA_DELIVERY: 'local-1',
    QA_RUN: 'synthetic-capture',
  }
  for (const [name, value] of Object.entries(values)) {
    const previous = process.env[name]
    context.after(() => {
      if (previous === undefined) delete process.env[name]
      else process.env[name] = previous
    })
    process.env[name] = value
  }
}

function payload(id: number | string | undefined, total: number) {
  return {
    order: { items: [id === undefined ? {} : { id }] },
    summary: { total },
  }
}

function scenario(template: ApiTemplate, readback: boolean) {
  return readback
    ? template.render(
        { ...rule, readback: { resource, initial: 18 } },
        {
          ...script,
          setup: [{ method: 'PATCH', path: resource, status: 204, data: { action: 'discount' } }],
        },
      )
    : template.render(rule, script)
}

async function runGenerated(
  context: TestContext,
  template: ApiTemplate,
  responses: ReturnType<typeof payload>[],
) {
  const root = tempProject(context, evidenceFiles('api', 'orders', 'store'))
  const support = (name: string) =>
    import(pathToFileURL(join(root, 'src/support/comparison-' + name + '.ts')).href)
  const reporter = new (await support('reporter')).default()
  const adapter = await support('playwright')
  const { spec, helper } = scenario(template, responses.length > 1)
  let writes = 0
  const request = {
    get() {
      const result = responses.shift()
      assert.ok(result, 'An HTTP read needs a synthetic response')
      return { status: () => 200, json: () => result }
    },
    patch() {
      writes++
      return { status: () => 204 }
    },
  }
  const attachments: { name: string; body: Buffer }[] = []
  const info = {
    repeatEachIndex: 0,
    attach: async (name: string, { body }: { body: string }) => {
      attachments.push({ name, body: Buffer.from(body) })
    },
  }
  let execute:
    ((fixtures: { request: typeof request }, testInfo: typeof info) => Promise<void>) | undefined
  const runner = Object.assign(
    (_title: string, body: NonNullable<typeof execute>) => {
      execute = body
    },
    {
      describe: (_title: string, body: () => void) => body(),
      step: (_title: string, body: () => Promise<unknown>) => body(),
    },
  )
  loadGenerated(spec, {
    '@playwright/test': {
      test: runner,
      request: { newContext: () => ({ get: request.get, dispose() {} }) },
      expect: (actual: unknown, label: string) => ({
        toBe(expected: unknown) {
          if (!Object.is(actual, expected)) {
            throw Object.assign(new Error(label), { matcherResult: { name: 'toBe', pass: false } })
          }
        },
      }),
    },
    ...template.modules(helper),
    [template.support + 'base-url.ts']: { labBaseUrl: () => 'http://127.0.0.1:3000' },
    [template.support + 'comparison-playwright.ts']: adapter,
  })
  assert.ok(execute, 'The generated spec registers a test')
  const error = await execute({ request }, info).catch((failure: Error) => ({
    message: 'Error: ' + failure.message,
  }))
  const status = error ? 'failed' : 'passed'
  reporter.onTestEnd(
    { title: script.title + ' [' + rule.id + ']', expectedStatus: 'passed' },
    {
      status,
      retry: 0,
      error,
      errors: error ? [error] : [],
      attachments,
      steps: [],
    },
  )
  reporter.onEnd({ status })
  const directory = join(root, 'qa-evidence')
  const [name, extra] = readdirSync(directory)
  assert.ok(name && !extra, 'The reporter writes exactly one trace')
  const trace = JSON.parse(readFileSync(join(directory, name), 'utf8')) as Trace
  return { trace, writes, error }
}

function observation(sequence: number, subject: Subject, value: number) {
  return { kind: 'observation', sequence, subject, value }
}

test('publishes the response identity before its business field in the same trace', async (context) => {
  captureEnvironment(context)
  for (const template of API_TEMPLATES) {
    const { trace, error } = await runGenerated(context, template, [payload(12, 9)])
    const effect = { stage: 'api', target: 'response', field: rule.subject } as const
    assert.equal(error, undefined)
    assert.deepEqual(trace.events, [
      observation(1, { ...effect, field: entity.field }, 12),
      observation(2, effect, 9),
      { kind: 'comparison', sequence: 3, actual: 2, expected: { kind: 'literal', value: 9 } },
    ])
    assert.deepEqual(trace.terminal, { kind: 'passed' })
  }
})

test('publishes both readback identities and binds a mismatch to the final business field', async (context) => {
  captureEnvironment(context)
  for (const template of API_TEMPLATES) {
    const responses = [payload(12, 18), payload(12, 21)]
    const { trace, writes } = await runGenerated(context, template, responses)
    const initial = { stage: 'api', target: resource, field: rule.subject } as const
    const final = { ...initial, stage: 'persistence' } as const
    assert.equal(writes, 1)
    assert.deepEqual(trace.events, [
      observation(1, { ...initial, field: entity.field }, 12),
      observation(2, initial, 18),
      observation(3, { ...final, field: entity.field }, 12),
      observation(4, final, 21),
      { kind: 'comparison', sequence: 5, actual: 4, expected: { kind: 'literal', value: 9 } },
    ])
    assert.deepEqual(trace.terminal, { kind: 'failed', sequence: 5 })
  }
})

test('interrupts a response or readback whose observed identity does not match', async (context) => {
  captureEnvironment(context)
  for (const template of API_TEMPLATES) {
    const cases = [
      { name: 'missing response ID', responses: [payload(undefined, 21)], writes: 0 },
      { name: 'different initial ID', responses: [payload(13, 18), payload(12, 21)], writes: 0 },
      {
        name: 'different final ID type',
        responses: [payload(12, 18), payload('12', 21)],
        writes: 1,
      },
    ]
    for (const example of cases) {
      await context.test(example.name, async (child) => {
        const { trace, writes, error } = await runGenerated(child, template, example.responses)
        if (template.language === 'en') assert.match(error?.message ?? '', /Entity field/)
        else assert.match(error?.message ?? '', /Identidade do registro/)
        assert.equal(writes, example.writes)
        assert.deepEqual(trace.events, [])
        assert.deepEqual(trace.terminal, { kind: 'interrupted', code: 'comparison-not-reached' })
      })
    }
  }
})
