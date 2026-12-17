import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

import {
  apiCaptureFiles,
  convertApiCapture,
} from '../../src/modules/automation/api/capture/index.js'
import type {
  CaptureReport,
  Packet,
} from '../../src/modules/automation/api/capture/runner/api-capture-model.js'
import { parseEvent } from '../../src/modules/automation/api/workflow/input-events.js'
import { parsePlan } from '../../src/modules/automation/audit/model.js'
import { diagnoseDoctor } from '../../src/modules/automation/diagnostics/doctor.js'
import { diagnoseForensics } from '../../src/modules/automation/diagnostics/forensics.js'
import type { Checkpoint, Scope } from '../../src/modules/automation/diagnostics/types.js'
import {
  requireDoctorInput,
  requireForensicsInput,
} from '../../src/modules/automation/diagnostics/validation.js'
import { projectCommand } from '../../src/modules/automation/project/index.js'

const scope: Scope = {
  organization: 'qa',
  product: 'synthetic-store',
  environment: 'local',
  project: 'orders-api',
  profile: 'api',
  testRevision: 'spec-rev1',
}

const reference = { source: 'Reviewed cancellation rule', revision: '1' }
const capture = apiCaptureFiles()
const reporter = './tools/core/api-capture-reporter.ts'
const playwright = join(
  dirname(fileURLToPath(import.meta.resolve('playwright/package.json'))),
  'cli.js',
)
const invoke = promisify(execFile)

function write(root: string, path: string, source: string) {
  const target = join(root, path)
  mkdirSync(dirname(target), { recursive: true })
  writeFileSync(target, source, 'utf8')
}

function suite(context: TestContext, spec: string, projects: readonly string[] = []) {
  const root = mkdtempSync(join(tmpdir(), 'qa-direct-capture-'))
  context.after(() => rmSync(root, { force: true, recursive: true }))
  for (const [file, source] of Object.entries(capture)) write(root, file, source)

  // Resolve the published facade to the same Playwright Test engine already pinned by this repo.
  const facade = 'node_modules/@playwright/test/'
  write(root, facade + 'package.json', '{"type":"module","exports":"./index.mjs"}')
  write(
    root,
    facade + 'index.mjs',
    'export * from ' + JSON.stringify(import.meta.resolve('playwright/test')),
  )
  write(root, 'package.json', '{"type":"module"}')
  write(
    root,
    'playwright.config.ts',
    [
      'import { defineConfig } from "@playwright/test"',
      'export default defineConfig({ testDir: "./tests", workers: 1, timeout: 4000,',
      '  use: { baseURL: process.env.QA_BASE_URL },',
      ...(projects.length
        ? ['projects: ' + JSON.stringify(projects.map((name) => ({ name }))) + ',']
        : []),
      '  reporter: [["json", { outputFile: process.env.QA_RUN + "-native.json" }],',
      '    [' +
        JSON.stringify(reporter) +
        ', ' +
        JSON.stringify({ project: scope.project, product: scope.product }) +
        ']],',
      '})',
    ].join('\n'),
  )
  write(
    root,
    'tests/capture.spec.ts',
    'import { test } from "../tools/core/api-capture.ts"\n' + spec,
  )
  return root
}

async function run(
  root: string,
  baseURL: string,
  delivery: string,
  expectedExit: number,
  options: { repeats?: number; retries?: number; project?: string } = {},
) {
  const { repeats = 1, retries = 0, project } = options
  const runId = delivery + '-run'
  const result = await invoke(
    process.execPath,
    [
      playwright,
      'test',
      '--repeat-each=' + repeats,
      '--retries=' + retries,
      ...(project === undefined ? [] : ['--project=' + project]),
    ],
    {
      cwd: root,
      timeout: 30000,
      env: {
        ...process.env,
        QA_BASE_URL: baseURL,
        QA_API_CAPTURE_REPORT: runId + '-capture.json',
        QA_DELIVERY: delivery,
        QA_RUN: runId,
        QA_ORGANIZATION: scope.organization,
        QA_ENVIRONMENT: scope.environment,
        QA_TEST_REVISION: scope.testRevision,
      },
    },
  ).then(
    () => 0,
    (error: unknown) => {
      assert.ok(
        error instanceof Error && 'code' in error && typeof error.code === 'number',
        String(error),
      )
      return error.code
    },
  )
  const text = readFileSync(join(root, runId + '-capture.json'), 'utf8')
  const native = readFileSync(join(root, runId + '-native.json'), 'utf8')
  assert.equal(result, expectedExit, native)
  assert.equal(text.includes('private-payload'), false)
  return { report: JSON.parse(text) as CaptureReport, delivery, runId, native }
}

function input(
  result: Awaited<ReturnType<typeof run>>,
  cases: Array<string | [string, number, number]>,
) {
  const expected = cases.map((entry) => {
    const [caseId, repeat, retry] = typeof entry === 'string' ? [entry, 0, 0] : entry
    return { run: result.runId, caseId, repeat, retry }
  })
  return { schema: 1, scope, delivery: result.delivery, expected, report: result.report }
}

function json(response: ServerResponse, status: number, data: unknown) {
  response.writeHead(status, { 'content-type': 'application/json' })
  response.end(JSON.stringify(data))
}

interface Order {
  stock: number
  canceled: boolean
}

function ordersApi() {
  const orders = new Map<string, Order>()
  let discardedCalls = 0
  let sequence = 0
  function route({ url, method }: IncomingMessage, response: ServerResponse) {
    const [, version, area, id, action] = (url ?? '').split('/')
    if (area === 'offline') {
      response.destroy()
      return
    }
    if (area === 'discarded') {
      discardedCalls++
      return json(response, 200, {})
    }
    if (area !== 'orders') return json(response, 404, {})
    if (!id && method === 'POST') {
      const key = 'synthetic-' + ++sequence
      orders.set(key, { stock: 7, canceled: false })
      return json(response, 201, { id: key })
    }
    const order = id && orders.get(id)
    if (!id || !order) return json(response, 404, { reason: 'order-not-found' })
    if (method === 'GET') return json(response, 200, { id, ...order })
    if (method === 'DELETE') {
      orders.delete(id)
      return json(response, 200, { id })
    }
    if (method === 'POST' && action === 'cancel') {
      if (!order.canceled || version === 'defective') order.stock += 3
      order.canceled = true
      return json(response, 200, { id, accepted: true })
    }
    return json(response, 404, {})
  }
  return { orders, route, discardedCalls: () => discardedCalls }
}

async function listening(context: TestContext, route: ReturnType<typeof ordersApi>['route']) {
  const server = createServer(route)
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  context.after(
    () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()))
      }),
  )
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  return 'http://127.0.0.1:' + address.port
}

const cancellation = String.raw`
test('Canceling twice releases the reservation once [orders.cancel-once]', async ({ request, capture }) => {
  const orders = '/' + process.env.QA_DELIVERY + '/orders'
  const created = await capture.phase('preparation', async () => {
    const result = await request.post(orders)
    if (result.status() !== 201) throw new Error('Preparation did not create an order')
    return await result.json() as { id: string }
  })
  capture.bindEntity('order', created.id)
  const location = orders + '/' + created.id
  async function checkpoint(target: string, expected: number) {
    const reread = await capture.phase('readback', async () => {
      const result = await request.get(location)
      if (result.status() !== 200) throw new Error('Unable to reread the order')
      return await result.json() as { id: string, stock: number }
    })
    capture.equal({
      criterion: 'order.cancel.release-once', subject: { stage: 'persistence', target, field: 'stock' },
      actual: reread.stock, expected, entity: { alias: 'order', field: 'id', actual: reread.id },
    })
  }
  try {
    const cancel = () => capture.phase('transport', () => request.post(location + '/cancel'))
    await checkpoint('order.reserved', 7)
    await cancel()
    await checkpoint('order.first-cancel', 10)
    await cancel()
    await checkpoint('order.repeated-cancel', 10)
  } finally {
    await capture.phase('cleanup', async () => {
      const reply = await request.delete(location)
      if (reply.status() !== 200) throw new Error('Cleanup did not remove the isolated order')
    })
  }
})
`

test('feeds Doctor and Forensics with a native multi-checkpoint HTTP contrast', async (context) => {
  const api = ordersApi()
  const address = await listening(context, api.route)
  api.orders.set('neighbor', { canceled: false, stock: 4 })
  const root = suite(context, cancellation)
  const baseline = await run(root, address, 'control', 0, { repeats: 2 })
  const contrast = await run(root, address, 'defective', 1, { repeats: 2 })
  const expected: [string, number, number][] = [
    ['orders.cancel-once', 0, 0],
    ['orders.cancel-once', 1, 0],
  ]
  const before = convertApiCapture(input(baseline, expected))
  const after = convertApiCapture(input(contrast, expected))

  assert.equal(before.nativeProject, '')
  assert.deepEqual(before.foreignAttempts, [])
  assert.equal(before.promotion, 'manual-review')
  assert.equal(after.promotion, 'manual-review')
  assert.ok(contrast.native.includes('QA direct API comparison mismatch:'))
  assert.deepEqual(Array.from(api.orders), [['neighbor', { stock: 4, canceled: false }]])
  for (const attempt of after.attempts) {
    assert.deepEqual(
      attempt.checkpoints.map(({ criterion }) => criterion),
      Array(3).fill('order.cancel.release-once'),
    )
    assert.deepEqual(
      attempt.checkpoints.map(({ outcome }) => outcome),
      ['match', 'match', 'mismatch'],
    )
    const ids = new Set(attempt.checkpoints.map(({ entity }) => entity?.actual))
    assert.equal(ids.size, 1)
    assert.equal(attempt.phases.at(-1)?.status, 'passed')
  }
  const checkpoints = [
    ['order.reserved', 7],
    ['order.first-cancel', 10],
    ['order.repeated-cancel', 10],
  ].map(([target, expected]) => ({
    subject: { stage: 'persistence', target, field: 'stock' },
    expected,
  })) as Checkpoint[]
  const effect = checkpoints[2]
  assert.ok(effect)
  const doctor = { schema: 1, reference, effect, baseline: before.batch, contrast: after.batch }
  requireDoctorInput(doctor)
  assert.equal(diagnoseDoctor(doctor).verdict, 'demonstrated')
  const forensics = { schema: 1, reference, checkpoints, batch: after.batch }
  requireForensicsInput(forensics)
  for (const attempt of diagnoseForensics(forensics).attempts)
    assert.partialDeepStrictEqual(attempt, {
      verdict: 'divergence',
      checkpoint: effect,
      observed: { value: 13 },
    })
})

const interruptions = String.raw`
const subject = { stage: 'api' as const, target: 'order', field: 'quantity' }
const check = { criterion: 'quantity', subject, actual: 4, expected: 4 }

test('Failed request precedes the assertion [transport]', async ({ request, capture }) => {
  await capture.phase('transport', () => request.get('/control/offline'))
  capture.equal(check)
})
test('Test helper throws before the first request [runner]', async ({ capture }) => {
  try {
    await capture.phase('runner', async () => { throw new Error('private-payload') })
  } finally {
    await capture.phase('cleanup', async () => {})
  }
})
test('An unmarked fault has no proven phase [unmarked]', async ({ capture }) => {
  capture.equal(check)
  throw new Error('private-payload')
})
test('Previous comparisons survive a failed reread [readback]', async ({ request, capture }) => {
  capture.equal(check)
  await capture.phase('readback', () => request.get('/control/offline'))
})
test('A comparison inside transport is distinct from a failed request [nested]', async ({ request, capture }) => {
  await capture.phase('transport', async () => {
    const response = await request.get('/control/orders/absent')
    capture.equal({ ...check, actual: response.status(), expected: 200 })
  })
})
test('Cleanup exception supersedes a measured mismatch [cleanup]', async ({ capture }) => {
  try {
    capture.equal({ ...check, actual: 10 })
  } finally {
    await capture.phase('cleanup', async () => { throw new Error('private-payload') })
  }
})
test('Hook failure interrupts a successfully compared test [lifecycle]', async ({ capture }) => {
  capture.equal(check)
})
test.afterEach(async ({}, info) => {
  if (info.title.endsWith('[lifecycle]')) throw new Error('private-payload')
})
test('Skipping a future criterion preserves the native skip [skipped]', async ({ capture }) => {
  capture.equal(check)
  test.skip()
})
test('Discarded phase cannot even start an HTTP operation [not-awaited]', async ({ request, capture }) => {
  void capture.phase('transport', () => request.get('/control/discarded'))
  capture.equal(check)
})
test('A different ID prevents reaching the business assertion [identity]', async ({ capture }) => {
  capture.bindEntity('order', 'wanted-order')
  capture.equal({ ...check, actual: 'private-payload', entity: { alias: 'order', field: 'id', actual: 'neighbor' } })
})
test('A swallowed mismatch cannot become native evidence of a failure [caught]', async ({ capture }) => {
  try { capture.equal({ ...check, actual: 10 }) } catch {}
})
test('Native explicit expected failure prevents an effect verdict [expected-failure]', async ({ capture }) => {
  test.fail()
  capture.equal({ ...check, actual: 10 })
})
test('Null and missing stay distinct [null-missing]', async ({ capture }) => {
  capture.equal({ ...check, subject: { ...subject, field: 'cancelledAt' }, actual: null, expected: null })
  capture.equal({ ...check, actual: undefined })
})
test('An unresolved Promise never counts as an object mismatch [promise]', async ({ capture }) => {
  capture.equal({ ...check, actual: Promise.resolve(4) })
})
test('Wrong scalar type is a real mismatch [wrong-type]', async ({ capture }) => {
  capture.equal({ ...check, actual: '4' })
})
test('An object mismatch publishes only its type [object]', async ({ capture }) => {
  capture.equal({ ...check, actual: { detail: 'private-payload' } })
})
test('Documented business error is an asserted response [negotiated-error]', async ({ request, capture }) => {
  const response = await capture.phase('transport', () => request.get('/control/orders/absent'))
  capture.equal({ ...check, subject: { ...subject, field: 'httpStatus' }, actual: response.status(), expected: 404 })
  const body = await response.json() as { reason: string }
  capture.equal({ ...check, subject: { ...subject, field: 'reason' }, actual: body.reason, expected: 'order-not-found' })
})
`

test('distinguishes failed assertions from rejected, skipped, or unfinished executions', async (context) => {
  const api = ordersApi()
  const baseURL = await listening(context, api.route)
  const root = suite(context, interruptions)
  const executed = await run(root, baseURL, 'control', 1)
  const cases = [
    'transport',
    'runner',
    'unmarked',
    'nested',
    'readback',
    'cleanup',
    'lifecycle',
    'skipped',
    'not-awaited',
    'identity',
    'caught',
    'expected-failure',
    'null-missing',
    'promise',
    'wrong-type',
    'object',
    'negotiated-error',
  ]
  const result = convertApiCapture(input(executed, cases))
  const byCase = new Map(result.batch.traces.map((trace) => [trace.attempt.caseId, trace]))
  function terminal(caseId: string, kind: string, code: string) {
    assert.deepEqual(byCase.get(caseId)?.terminal, { kind, code })
  }
  terminal('transport', 'interrupted', 'transport-failed')
  terminal('nested', 'interrupted', 'transport-comparison-failed')
  const nested = result.attempts.find((entry) => entry.attempt.caseId === 'nested')
  assert.equal(nested?.checkpoints[0]?.outcome, 'mismatch')
  assert.equal(nested?.checkpoints[0]?.outcome === 'mismatch' && nested.checkpoints[0].actual, 404)
  assert.deepEqual(byCase.get('transport')?.events, [])
  terminal('runner', 'interrupted', 'runner-failed')
  assert.deepEqual(byCase.get('runner')?.events, [])
  terminal('unmarked', 'interrupted', 'native-test-failure')
  terminal('readback', 'interrupted', 'readback-failed')
  assert.equal(byCase.get('readback')?.events.length, 2)
  terminal('cleanup', 'interrupted', 'cleanup-failed')
  assert.deepEqual(byCase.get('cleanup')?.events, [])
  assert.equal(
    result.attempts.find((entry) => entry.attempt.caseId === 'cleanup')?.checkpoints[0]?.outcome,
    'mismatch',
  )
  terminal('lifecycle', 'interrupted', 'native-lifecycle-failure')
  terminal('skipped', 'skipped', 'native-skipped')
  assert.deepEqual(byCase.get('skipped')?.events, [])
  terminal('not-awaited', 'interrupted', 'transport-unawaited')
  assert.equal(api.discardedCalls(), 0)
  terminal('identity', 'interrupted', 'entity-mismatch')
  terminal('caught', 'interrupted', 'native-comparison-unconfirmed')
  terminal('expected-failure', 'interrupted', 'native-expected-status-overridden')
  terminal('promise', 'interrupted', 'assertion-not-reached')
  assert.deepEqual(byCase.get('null-missing')?.terminal, { kind: 'failed', sequence: 4 })
  assert.partialDeepStrictEqual(byCase.get('null-missing')?.events[0], { value: null })
  assert.partialDeepStrictEqual(byCase.get('null-missing')?.events[2], {
    value: { kind: 'missing' },
  })
  assert.deepEqual(byCase.get('wrong-type')?.terminal, { kind: 'failed', sequence: 2 })
  assert.partialDeepStrictEqual(byCase.get('wrong-type')?.events[0], { value: '4' })
  assert.deepEqual(byCase.get('object')?.terminal, { kind: 'failed', sequence: 2 })
  assert.partialDeepStrictEqual(byCase.get('object')?.events[0], { value: { kind: 'object' } })
  assert.deepEqual(byCase.get('negotiated-error')?.terminal, { kind: 'passed' })
})

test('keeps the initial interrupted attempt when Playwright retries successfully', async (context) => {
  const baseURL = await listening(context, ordersApi().route)
  const root = suite(
    context,
    String.raw`
    test('Read order count [retryable]', async ({ request, capture }, info) => {
      if (info.retry === 0) await capture.phase('transport', () => request.get('/control/offline'))
      capture.equal({ criterion: 'count', subject: { stage: 'api', target: 'orders', field: 'count' }, actual: 0, expected: 0 })
    })
  `,
  )
  const executed = await run(root, baseURL, 'control', 0, { retries: 1 })
  const manifest = input(executed, [
    ['retryable', 0, 0],
    ['retryable', 0, 1],
  ])
  const result = convertApiCapture(manifest)
  assert.deepEqual(
    result.batch.traces.map(({ attempt, terminal }) => [attempt.retry, terminal]),
    [
      [0, { kind: 'interrupted', code: 'transport-failed' }],
      [1, { kind: 'passed' }],
    ],
  )

  const runInterrupted = convertApiCapture({
    ...manifest,
    report: { ...manifest.report, globalError: true },
  })
  assert.deepEqual(runInterrupted.batch.traces[1]?.terminal, {
    kind: 'interrupted',
    code: 'api-run-incomplete',
  })

  const [initial, retried] = manifest.report.attempts
  assert.ok(initial && retried)
  manifest.report.attempts = [retried]
  const missing = convertApiCapture(manifest)
  assert.deepEqual(
    missing.batch.expected.map(({ retry }) => retry),
    [0, 1],
  )
  assert.deepEqual(
    missing.batch.traces.map(({ attempt }) => attempt.retry),
    [1],
  )

  manifest.report.attempts = [initial, retried]
  const recorded = retried.packets[0]
  assert.ok(recorded)
  const packet = JSON.parse(recorded) as Packet
  assert.equal(packet.nativeProject, '')
  const legacy = { ...packet }
  delete legacy.nativeProject
  retried.packets = [JSON.stringify(legacy)]
  const defaultProject = convertApiCapture({ ...manifest, nativeProject: '' })
  assert.deepEqual(defaultProject.batch.traces[1]?.terminal, { kind: 'passed' })

  packet.retry = 0
  retried.packets = [JSON.stringify(packet)]
  const detached = convertApiCapture(manifest)
  assert.deepEqual(detached.batch.traces[1]?.terminal, {
    kind: 'interrupted',
    code: 'capture-invalid',
  })
  assert.throws(
    () => convertApiCapture({ ...manifest, scope: { ...scope, testRevision: 'wrong' } }),
    /identity does not match/,
  )
})

const sharedProjectSpec = String.raw`
  test('Reads the stock for the planned environment [C1]', async ({ request, capture }, info) => {
    const response = await capture.phase('readback', () => request.get('/' + info.project.name))
    const body = await response.json() as { units: number }
    capture.equal({
      criterion: 'available-stock',
      subject: { stage: 'persistence', target: 'warehouse', field: 'units' },
      actual: body.units, expected: 10,
    })
  })
`

test('keeps a same-ID mock execution out of the planned native project', async (context) => {
  const baseURL = await listening(context, ({ url }, response) =>
    json(response, 200, { units: url === '/api-primary' ? 7 : 10 }),
  )
  const root = suite(context, sharedProjectSpec, ['api-primary', 'api-mock'])
  const mockOnly = await run(root, baseURL, 'mock-only', 0, { project: 'api-mock' })
  const manifest = input(mockOnly, ['C1'])
  assert.throws(() => convertApiCapture(manifest), /Declare nativeProject/)
  assert.throws(
    () => convertApiCapture({ ...manifest, nativeProject: ' api-mock' }),
    /Invalid API capture declared nativeProject/,
  )

  const wrong = convertApiCapture({ ...manifest, nativeProject: 'api-primary' })
  assert.equal(wrong.promotion, 'manual-review')
  assert.equal(wrong.nativeProject, 'api-primary')
  assert.deepEqual(wrong.batch.expected, manifest.expected)
  assert.deepEqual(wrong.batch.traces, [])
  assert.deepEqual(wrong.attempts, [])
  assert.equal(wrong.foreignAttempts.length, 1)
  assert.partialDeepStrictEqual(wrong.foreignAttempts[0], {
    attempt: { caseId: 'C1', retry: 0, repeat: 0 },
    nativeProject: 'api-mock',
    nativeStatus: 'passed',
  })
  const checkpoint: Checkpoint = {
    subject: { stage: 'persistence', target: 'warehouse', field: 'units' },
    expected: 10,
  }
  const diagnostic = { schema: 1, reference, checkpoints: [checkpoint], batch: wrong.batch }
  requireForensicsInput(diagnostic)
  const forensic = diagnoseForensics(diagnostic)
  assert.equal(forensic.reconciliation.verdict, 'incomplete')
  assert.partialDeepStrictEqual(forensic.unresolved[0], {
    attempt: { caseId: 'C1' },
    verdict: 'inconclusive',
    reason: 'missing-valid-trace',
  })

  const right = convertApiCapture({ ...manifest, nativeProject: 'api-mock' })
  assert.deepEqual(right.batch.traces[0]?.terminal, { kind: 'passed' })
  assert.deepEqual(right.foreignAttempts, [])

  const [mock] = manifest.report.attempts
  assert.ok(mock)
  const relabeled = convertApiCapture({
    ...manifest,
    nativeProject: 'api-primary',
    report: { ...manifest.report, attempts: [{ ...mock, project: 'api-primary' }] },
  })
  assert.deepEqual(relabeled.batch.traces[0]?.terminal, {
    kind: 'interrupted',
    code: 'capture-invalid',
  })
  assert.deepEqual(relabeled.batch.traces[0]?.events, [])
})

test('normalizes only the named project when both projects execute the same case', async (context) => {
  const baseURL = await listening(context, ({ url }, response) =>
    json(response, 200, { units: url === '/api-primary' ? 7 : 10 }),
  )
  const root = suite(context, sharedProjectSpec, ['api-primary', 'api-mock'])
  const executed = await run(root, baseURL, 'both-projects', 1)
  const manifest = input(executed, ['C1'])
  const result = convertApiCapture({ ...manifest, nativeProject: 'api-primary' })
  assert.equal(result.batch.traces.length, 1)
  assert.deepEqual(result.batch.traces[0]?.terminal, { kind: 'failed', sequence: 2 })
  assert.partialDeepStrictEqual(result.attempts[0], {
    nativeProject: 'api-primary',
    nativeStatus: 'failed',
  })
  assert.partialDeepStrictEqual(result.foreignAttempts[0], {
    nativeProject: 'api-mock',
    nativeStatus: 'passed',
  })

  const assumedDefault = convertApiCapture({ ...manifest, nativeProject: '' })
  assert.deepEqual(assumedDefault.batch.traces, [])
  assert.equal(assumedDefault.foreignAttempts.length, 2)
})

const portableId = 'PED.Cancel-7_stock'
const captureOnlyUnicodeId = 'Kſ-7'
const longestCaptureId = 'C'.repeat(240)

test('native capture preserves portable and historical case IDs as written', async (context) => {
  const ids = [portableId, 'PED:7', captureOnlyUnicodeId, longestCaptureId]
  const baseURL = await listening(context, (_request, response) =>
    json(response, 200, { units: 10 }),
  )
  const root = suite(
    context,
    'const ids = ' +
      JSON.stringify(ids) +
      `
    for (const id of ids) {
      test('Reads the saved stock [' + id + ']', async ({ request, capture }) => {
        const response = await capture.phase('readback', () => request.get('/stock'))
        const body = await response.json() as { units: number }
        capture.equal({
          criterion: 'available-stock',
          subject: { stage: 'persistence', target: 'warehouse', field: 'units' },
          actual: body.units, expected: 10,
        })
      })
    }
  `,
  )
  const executed = await run(root, baseURL, 'case-identities', 0)
  assert.deepEqual(new Set(executed.report.attempts.map(({ caseId }) => caseId)), new Set(ids))
  assert.equal(executed.report.attempts.length, ids.length)
  const manifest = input(executed, ids)
  const result = convertApiCapture(manifest)
  assert.equal(result.promotion, 'manual-review')
  assert.deepEqual(result.batch.expected, manifest.expected)
  assert.deepEqual(
    new Map(result.batch.traces.map(({ attempt, terminal }) => [attempt.caseId, terminal])),
    new Map(ids.map((id) => [id, { kind: 'passed' }])),
  )
  assert.equal(result.batch.traces.length, ids.length)

  const caseVariant = portableId.toLowerCase()
  const unmatched = convertApiCapture(input(executed, [caseVariant]))
  const checkpoint: Checkpoint = {
    subject: { stage: 'persistence', target: 'warehouse', field: 'units' },
    expected: 10,
  }
  const forensic = diagnoseForensics({
    schema: 1,
    reference,
    checkpoints: [checkpoint],
    batch: unmatched.batch,
  })
  assert.partialDeepStrictEqual(forensic.unresolved[0], {
    attempt: { caseId: caseVariant },
    reason: 'missing-valid-trace',
  })

  for (const invalidId of ['A'.repeat(241), '-PED', 'PED 7', 'PED/7', '[PED-7]']) {
    assert.throws(
      () => convertApiCapture(input(executed, [invalidId])),
      /Invalid API capture attempt declaration/,
      invalidId,
    )
  }
})

function auditCaseId(id: string) {
  return parsePlan({
    schema: 1,
    profile: scope.profile,
    project: scope.project,
    product: scope.product,
    productVersion: '1',
    testRevision: scope.testRevision,
    specs: [],
    configs: [],
    cases: [
      {
        id,
        spec: 'tests/stock/read.spec.ts',
        required: true,
        source: { path: 'docs/stock.md', sha256: 'f'.repeat(64), anchor: 'stock' },
      },
    ],
    exceptions: [],
  }).cases[0]?.id
}

function workflowCaseId(caseId: string) {
  const event = parseEvent({
    type: 'start_attempt',
    id: 'start-stock',
    missionId: 'review-stock',
    actor: 'author',
    at: '2026-12-16T12:01:00.000Z',
    units: 1,
    caseId,
    caseRevision: 1,
    attemptId: 'attempt-1',
    specRef: 'tests/stock/read.spec.ts',
    specRevision: scope.testRevision,
  })
  assert.ok(event.type === 'start_attempt')
  return event.caseId
}

function projectPreview(context: TestContext) {
  const directory = mkdtempSync(join(tmpdir(), 'qa-case-id-preview-'))
  context.after(() => rmSync(directory, { force: true, recursive: true }))
  const root = join(directory, 'qa')
  const workspace = join(directory, 'suites')
  projectCommand(root, ['init', workspace])
  projectCommand(root, ['create', workspace, 'api', scope.project, scope.product])
  write(
    root,
    'script.json',
    JSON.stringify({
      domain: 'warehouse',
      behavior: 'read-stock',
      suite: 'Warehouse stock',
      title: 'Reads the saved stock',
      scope: 'Reads one warehouse',
      limit: 'Only available stock',
      request: { method: 'GET', path: '/stock', status: 200 },
    }),
  )
  return (id: string) => {
    write(
      root,
      'facts.json',
      JSON.stringify({
        id,
        product: scope.product,
        criterion: 'available-stock',
        revision: reference.revision,
        layer: 'backend',
        subject: 'units',
        authorization: 'lab',
        feasibility: 'repeatable',
        value: 'recurring',
        sources: [
          {
            kind: 'requirement',
            ref: 'docs/stock.md#stock',
            revision: reference.revision,
            status: 'approved',
            reviewer: 'qa',
            expected: 10,
          },
        ],
      }),
    )
    const result = projectCommand(root, [
      'preview',
      workspace,
      scope.project,
      'facts.json',
      'script.json',
    ])
    assert.ok('probe' in result)
    return result.probe.caseId
  }
}

test('portable case IDs cross decision, preview, workflow and audit with their documented casing', (context) => {
  const previewCaseId = projectPreview(context)
  for (const id of ['7', portableId, 'C'.repeat(180)]) {
    assert.equal(previewCaseId(id), id)
    assert.equal(workflowCaseId(id), id)
    assert.equal(auditCaseId(id), id.toLowerCase())
  }
  for (const id of ['C'.repeat(181), longestCaptureId]) {
    assert.equal(previewCaseId(id), id)
    assert.equal(auditCaseId(id), id.toLowerCase())
    assert.throws(() => workflowCaseId(id), /Expected a bounded nonempty product map field/)
  }
  for (const id of ['PED:7', 'PED..7', 'PED-']) {
    assert.equal(workflowCaseId(id), id)
    assert.equal(auditCaseId(id), id.toLowerCase())
    assert.throws(() => previewCaseId(id), /Case ID must be a single identifier/)
  }
  assert.equal(workflowCaseId(captureOnlyUnicodeId), captureOnlyUnicodeId)
  assert.throws(() => auditCaseId(captureOnlyUnicodeId), /Expected a literal case ID/)
  assert.throws(() => previewCaseId(captureOnlyUnicodeId), /Case ID must be a single identifier/)
  assert.throws(() => auditCaseId('C'.repeat(241)), /Expected a literal case ID/)
  assert.throws(() => previewCaseId('C'.repeat(241)), /Expected an exact single-line label for id/)
})
