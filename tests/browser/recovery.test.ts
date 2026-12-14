import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { inspectPending, interruptedChecks, runExperiment } from '../../src/tools/browser.js'
import { field, port, present } from '../support/fixtures.js'
const a = (actual: unknown, expected: unknown) => ({
  action: 'assert',
  actual,
  expected,
  operator: 'equals',
})
const ref = { ref: 'a', path: ['body', 'price'] }
const request = { action: 'api', saveAs: 'a' }
test('an execution error preserves clues from an already received status without counting skipped checks', () => {
  const status = { ref: 'a', path: ['status'] }
  const steps = [
    request,
    { action: 'wait' },
    { action: 'click' },
    a(status, 409),
    a(status, 201),
    a({ ref: 'b', path: ['status'] }, 409),
  ]
  const err = {
    status: 'error',
    error: { step: 2, action: 'wait' },
    observations: [{ step: 1, action: 'api', saveAs: 'a', value: { status: 201 } }],
  }
  assert.deepEqual(interruptedChecks({ steps }, err), [
    { step: 4, source: 1, actual: 201, expected: 409 },
  ])
  assert.deepEqual(inspectPending({ steps }, err), [])
  assert.deepEqual(interruptedChecks({ steps }, { ...err, unsettledNetwork: [{}] }), [])
  assert.deepEqual(interruptedChecks({ steps }, { ...err, status: 'passed' }), [])
  assert.deepEqual(interruptedChecks({ steps: steps.with(2, request) }, err), [])
  assert.deepEqual(
    interruptedChecks({ steps: steps.with(0, { action: 'text', saveAs: 'a' }) }, err),
    [],
  )
})
const plan = {
  steps: [
    request,
    a(ref, 100),
    a(ref, 110),
    a(ref, 120),
    a({ target: 'button' }, 'Pending'),
    { action: 'click' },
    a(ref, 110),
  ],
}
const result = {
  status: 'failed',
  error: { step: 2, action: 'assert' },
  observations: [{ step: 1, action: 'api', saveAs: 'a', value: { body: { price: 110 } } }],
}
test('local reanalysis distinguishes signals, gaps and actions with side effects', () => {
  const before = structuredClone(result)
  assert.deepEqual(
    inspectPending(plan, result).map((x) => [x.step, x.pass]),
    [
      [3, true],
      [4, false],
    ],
  )
  assert.deepEqual(result, before)
  assert.deepEqual(inspectPending(plan, { ...result, unsettledNetwork: ['pending'] }), [])
  assert.deepEqual(inspectPending(plan, { ...result, observations: [] }), [])
  assert.deepEqual(inspectPending(plan, { ...result, status: 'error' }), [])
  assert.deepEqual(
    inspectPending({ steps: [request, a(ref, 1), a({ ref: 'missing' }, 12), a(1, 2)] }, result),
    [],
  )
})
test('visual triage identifies clues, protects private fields and avoids classifying complex backgrounds', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'qa-visibility-'))
  const server = createServer((req, res) =>
    res
      .writeHead(200, { 'content-type': 'text/html' })
      .end(
        '<body style="background:white"><form><label style="color:white">Nome</label><input value="never-store"><button tabindex="-1">OK</button></form><button disabled>Disabled</button><h2 style="background:linear-gradient(blue,red)">Texto</h2>',
      ),
  )
  server.listen(0, '127.0.0.1')
  t.after(() => {
    server.close()
    rmSync(dir, { recursive: true, force: true })
  })
  await once(server, 'listening')
  const r = await runExperiment({
    url: 'http://127.0.0.1:' + port(server) + '/',
    outDir: dir,
    steps: [
      { action: 'formAudit', saveAs: 'view' },
      a({ ref: 'view', path: ['truncated'] }, false),
    ],
  })
  assert.equal(r.status, 'passed')
  const x = present(r.observations[0]).value
  const signals = field(x, 'signals')
  assert.ok(Array.isArray(signals))
  assert.deepEqual(
    signals.map((s: unknown) => field(s, 'reason')),
    ['contrast', 'keyboard'],
  )
  const observations = field(x, 'observations')
  assert.ok(Array.isArray(observations))
  assert.equal(field(observations.at(-1), 'contrast'), null)
  assert.ok(!JSON.stringify(x).includes('never-store'))
})
