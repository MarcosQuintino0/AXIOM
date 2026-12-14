import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'

import { main } from '../../src/cli.js'
import { checkRunLimits } from '../../src/core/run-limits.js'
import { save } from '../../src/core/store.js'
import { policy, preflight } from '../../src/modules/investigation.js'
import { account, remaining } from '../../src/modules/planning.js'
import { pendingCases } from '../../src/modules/portfolio.js'
import { refusedSamples } from '../../src/modules/portfolio/refusals.js'
import { expandSamples } from '../../src/modules/samples.js'
import { assertionComparator } from '../../src/tools/browser-values.js'
import { field, port, present, runFixture } from '../support/fixtures.js'

const mission = {
  environment: 'lab',
  authorized: true,
  mode: 'explore',
  prompt: 'Compare totals',
  url: 'http://127.0.0.1:3211',
} as const
const samples = {
  sideEffectFree: true,
  url: '/compute',
  cases: [
    { body: { n: 1 }, expected: 1, path: ['body', 'total'] },
    { body: { n: 2 }, expected: 2, path: ['body', 'count'] },
  ],
}
const hypothesis = {
  hypothesis: 'A variation',
  alternative: 'Stable',
  source: 'Manual',
  expected: 'Two values',
}
function folder(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'qa-reference-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  return root
}

test('preflight and run reject the same invalid plan without consuming the next attempt', async (t) => {
  const root = folder(t)
  save(join(root, 'mission.json'), { ...mission, budget: { maxRuns: 2, maxSteps: 8 } })
  const input = join(root, 'input.json')
  save(input, { ...hypothesis, samples })
  assert.deepEqual(await main(root, ['preflight', input]), {
    steps: 4,
    after: { runs: 1, steps: 4 },
    canRepeat: true,
  })
  save(input, {
    ...hypothesis,
    steps: [
      { action: 'text', saveAs: 'label' },
      { action: 'assert', actual: { ref: 'label', path: ['value'] } },
    ],
  })
  for (const command of ['run', 'preflight'])
    await assert.rejects(main(root, [command, input]), /string.*passo 2/)
  const state = await main(root, ['status'])
  assert.deepEqual(state.runs, [])
  assert.deepEqual(state.hypotheses, [])
  assert.deepEqual(
    state.events.slice(0, 3).map((e) => e.status),
    ['ok', 'error', 'error'],
  )
  assert.match(await main(root, ['orient']), /preflight/)
  assert.match(await main(root, ['actions', 'assert']), /notContains/)
})

test('a token reserve requires usage and blocks attempts at the shared boundary', () => {
  const ctx = runFixture({
    mission: { ...mission, budget: { maxTokens: 100, reserveTokens: 20, maxSteps: 7 } },
  })
  assert.equal(remaining(ctx).tokens, 80)
  assert.throws(() => preflight(ctx, { samples }), /usage/)
  account(ctx, { agent: 'a', input: 60, cached: 30, output: 19 })
  assert.equal(remaining(ctx).tokens, 1)
  assert.equal(preflight(ctx, { samples }).canRepeat, false)
  account(ctx, { agent: 'a', input: 60, cached: 30, output: 20 })
  assert.equal(remaining(ctx).tokens, 0)
  assert.throws(() => preflight(ctx, { samples }), /esgotado/)
  for (const budget of [
    { reserveTokens: 1 },
    { maxTokens: 0 },
    { maxTokens: 4, reserveTokens: 4 },
    { reserveTokens: -1 },
    { reserveTokens: 0.5 },
  ])
    assert.throws(() => policy({ ...mission, budget }), /tokens/)
  assert.equal(policy({ ...mission, budget: { reserveTokens: 0 } }).reserveTokens, 0)
})

test('preflight validates the action kind, observation shape and both reference operands', () => {
  const text = { action: 'text', saveAs: 'x' }
  const check = { action: 'assert', actual: { ref: 'x' } }
  for (const [steps, error] of [
    [[null], /inválido/],
    [[text, text], /repetido/],
    [[{ ...text, saveAs: ' ' }], /inválido/],
    [[check], /Unknown observation/],
    [[text, { ...check, expected: { ref: 'unknown' } }], /Unknown observation/],
    [[text, { ...check, actual: { ref: 'x', path: 'field' } }], /lista/],
    [[text, { ...check, actual: { ref: 'x', column: 'name' } }], /string/],
    [[text, { ...check, actual: { ref: 'x', aggregate: 'sum' } }], /string/],
    [[{ action: 'press' }], /target/],
    [[{ action: 'press', target: ' ' }], /target/],
    [[{ action: 'wait', ms: 4001 }], /4000/],
    [[{ action: 'wait', ms: -1 }], /4000/],
  ] as const)
    assert.throws(() => checkRunLimits(steps), error)
  assert.doesNotThrow(() =>
    checkRunLimits([
      text,
      check,
      { ...check, expected: { ref: 'literal', extra: 1 } },
      { action: 'press', target: { role: 'button' } },
      { action: 'press', target: '#id' },
      { action: 'wait', ms: 4000 },
      { action: 'wait', target: '#ready' },
      { action: 'wait', changedFrom: 'old' },
      { ...text, all: true, saveAs: 'list' },
      { ...check, actual: { ref: 'list', path: [0] } },
    ]),
  )
  const api = { action: 'api' }
  const batch = Array.from({ length: 1499 }, () => api)
  assert.doesNotThrow(() => checkRunLimits([...batch, { action: 'assert' }]))
  assert.throws(() => checkRunLimits([...batch, api, api]), /1500/)
  assert.throws(() => checkRunLimits([...batch.slice(0, 100), text]), /100 passos/)
  assert.doesNotThrow(() => checkRunLimits([...batch.slice(0, 99), text]))
  const excludes = present(assertionComparator('notContains'))
  assert.equal(excludes([{ n: 1 }], { n: 1 }), false)
  assert.equal(excludes(['red'], 'blue'), true)
  assert.throws(() => excludes(1, '1'), /requires/)
})

test('a reference from another field cannot explain an interrupted sample', () => {
  const plan = expandSamples({
    samples: {
      ...samples,
      cases: [...samples.cases, { body: { n: 3 }, expected: 3, path: ['body', 'count'] }],
    },
    operations: ['read'],
  })
  const result = {
    status: 'failed',
    error: { step: 5, action: 'assert' },
    observations: [{ step: 4, action: 'assert' }],
  }
  assert.ok('steps' in plan)
  const offline = [{ step: 6, pass: false }]
  assert.deepEqual(pendingCases(plan, result, offline), [{ source: 3, step: 6, operation: 'read' }])
  assert.deepEqual(pendingCases({ ...plan, independentSamples: false }, result, offline), [])
  assert.throws(
    () => expandSamples({ independentSamples: true, steps: plan.steps }),
    /sideEffectFree/,
  )
  assert.throws(
    () =>
      expandSamples({
        samples: { ...samples, cases: [samples.cases[0], { body: {}, expected: 2 }] },
      }),
    /caso 2/,
  )
})

test('only sealed, complete sets of refusals with missing fields provide a hint', () => {
  const plan = expandSamples({ samples })
  const observations = [1, 2].map((step) => ({
    step,
    action: 'api',
    saveAs: 'sample' + step,
    value: { status: step === 1 ? 400 : 422, body: {} },
  }))
  const result = { status: 'error', error: { step: 3, action: 'assert' }, observations }
  assert.deepEqual(refusedSamples(plan, result)?.rows, [
    { source: 1, step: 3, status: 400 },
    { source: 2, step: 4, status: 422 },
  ])
  const indexed = expandSamples({
    samples: { ...samples, cases: samples.cases.map((row) => ({ ...row, path: ['body', '0'] })) },
  })
  const presentNull = observations.map((o) => ({ ...o, value: { status: 422, body: [null] } }))
  assert.equal(refusedSamples(indexed, { ...result, observations: presentNull }), undefined)
  for (const change of [
    { status: 'failed' },
    { status: 'passed' },
    { error: { step: 3, action: 'api' } },
    { error: { step: 2, action: 'assert' } },
    { observations: observations.slice(1) },
    { observations: [...observations, present(observations[0])] },
    { observations: observations.map((o) => ({ ...o, saveAs: 'wrong' })) },
    {
      observations: observations.map((o) => ({
        ...o,
        value: { status: 400, body: { total: null } },
      })),
    },
    { observations: observations.map((o) => ({ ...o, value: { status: 500 } })) },
  ])
    assert.equal(refusedSamples(plan, { ...result, ...change }), undefined)
})

test('the CLI retains refusals as hints and never retries the original calls', async (t) => {
  const root = folder(t)
  let requests = 0
  const server = createServer((req, res) => {
    if (req.method === 'POST') requests++
    res.writeHead(req.method === 'POST' ? 422 : 200, { 'Content-Type': 'application/json' })
    res.end('{}')
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => {
    server.close()
  })
  save(join(root, 'mission.json'), { ...mission, url: 'http://127.0.0.1:' + port(server) })
  const file = join(root, 'input.json')
  save(file, { samples, ...hypothesis })
  const result = await main(root, ['run', file])
  assert.equal(result.status, 'error')
  const evidence = await main(root, ['digest', result.id])
  assert.equal(evidence.refusedSamples?.rows.length, 2)
  assert.deepEqual(field(result, 'refusedSamples'), evidence.refusedSamples)
  assert.equal(requests, 2)
  assert.equal((await main(root, ['status'])).runs.length, 1)
})
