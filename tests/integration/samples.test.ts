import { present, runFixture } from '../support/fixtures.js'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { expandSamples } from '../../src/modules/samples.js'
import { experiment } from '../../src/modules/investigation.js'
import { inspectPending } from '../../src/tools/browser.js'
import { pendingCases } from '../../src/modules/portfolio.js'
import type { ExperimentPlan } from '../../src/modules/planning-types.js'
const cases = [
  { body: { x: 3 }, expected: 9 },
  { body: { x: 0 }, expected: 0 },
]
const samples = { sideEffectFree: true, url: '/compute', path: ['body', 'value'], cases }
test('a later mismatch identifies its input and a verified reference from the same operation', () => {
  const rows = ['A', 'B', 'B', 'A', 'B'].map((operation, index) => ({
    operation,
    risk: operation === 'A' ? 'R1' : 'R2',
    body: { privateText: 'privado', n: index },
    expected: index,
  }))
  const plan = expandSamples({ risks: ['R1', 'R2'], samples: { ...samples, cases: rows } })
  assert.ok('steps' in plan)
  const offline = [
    { step: 9, pass: true },
    { step: 10, pass: false },
  ]
  const result = {
    status: 'failed',
    error: { step: 8, action: 'assert' },
    observations: [
      { step: 6, action: 'assert' },
      { step: 7, action: 'assert' },
    ],
  }
  const before = structuredClone(plan)
  assert.deepEqual(pendingCases(plan, result, offline), [
    { step: 10, source: 5, operation: 'B', risk: 'R2', reference: 2 },
  ])
  assert.deepEqual(plan, before)
  const missingStepLink = { ...plan, operations: [{ name: 'B' }] } as ExperimentPlan
  assert.deepEqual(pendingCases(missingStepLink, result, offline), [
    { step: 10, source: 5, risk: 'R2' },
  ])
  assert.deepEqual(pendingCases(plan, { ...result, observations: [] }, offline), [
    { step: 10, source: 5, operation: 'B', risk: 'R2' },
  ])
  assert.deepEqual(pendingCases({ ...plan, steps: plan.steps.slice(1) }, result, offline), [])
  assert.deepEqual(pendingCases(plan, result, []), [])
})
test('sampling generates explicit steps and preserves clues about unreached checks', () => {
  const plan = expandSamples({ samples, hypothesis: 'Quadrado' })
  assert.ok('steps' in plan)
  assert.equal(plan.steps.length, 4)
  assert.deepEqual(
    plan.steps.map((x) => x.action),
    ['api', 'api', 'assert', 'assert'],
  )
  assert.deepEqual(present(plan.steps[1]).body, { x: 0 })
  assert.equal(present(plan.steps[3]).expected, 0)
  const result = {
    status: 'failed',
    error: { step: 3, action: 'assert' },
    observations: [{ step: 2, action: 'api', saveAs: 'sample2', value: { body: { value: 1 } } }],
  }
  assert.equal(present(inspectPending(plan, result)[0]).pass, false)
})
test('sampling rejects ambiguous composition, external paths and budget overruns', async () => {
  for (const bad of [
    { sideEffectFree: false },
    { method: 'PUT' },
    { url: '//remote' },
    { url: 'https://remote' },
    { url: '/\\remote' },
    { path: [] },
    { cases: [cases[0], cases[0]] },
    { cases: [cases[0], { body: {} }] },
  ])
    assert.throws(() => expandSamples({ samples: { ...samples, ...bad } }))
  assert.throws(() => expandSamples({ samples, steps: [] }))
  let called = false
  const ctx = runFixture({
    state: { opened: new Date().toISOString(), runs: [], candidates: [] },
    mission: {
      authorized: true,
      environment: 'lab',
      mode: 'explore',
      prompt: 'Calcular',
      url: 'http://127.0.0.1:3762',
      budget: { maxSteps: 3 },
    },
  })
  await assert.rejects(
    experiment(ctx, { samples }, () => {
      called = true
      assert.fail('The rejected plan should not run')
    }),
    /Limite de ações/,
  )
  assert.equal(called, false)
})
