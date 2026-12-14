import assert from 'node:assert/strict'
import test from 'node:test'

import type { ExperimentPlan, ExperimentResult } from '../../src/contracts/planning.js'
import { checksBehavior, collectRiskEvidence, plan, schedule } from '../../src/modules/planning.js'
import { declareOperations, pendingCases, portfolio } from '../../src/modules/portfolio.js'
import { expandSamples } from '../../src/modules/samples.js'
import { followEffects, strategy } from '../../src/modules/strategy.js'
import { present, runFixture } from '../support/fixtures.js'

const mission = { environment: 'lab', authorized: true }

test('the first declared risk keeps its priority and linked failures unlock neighboring areas in score order', () => {
  const context = runFixture({
    mission: { ...mission, budget: { maxSteps: 29, maxRuns: 9, maxTokens: 13, maxAgents: 2 } },
  })
  plan(context, {
    risks: [
      { title: 'One', area: 'Order', priority: 'high', reason: 'First' },
      { title: ' ONE ', area: 'order', priority: 'low', reason: 'Duplicate' },
      { title: 'Two', area: 'Cart', priority: 'medium', reason: 'Second', after: ['R1', 'R1'] },
      { title: 'Three', area: 'Stock', priority: 'high', reason: 'Third' },
    ],
  })
  context.state.runs.push({
    id: 'E1',
    status: 'failed',
    steps: 2,
    risks: ['R1'],
    riskEvidence: [{ step: 2, risk: 'R1', outcome: 'failed', failureKey: 'A' }],
  })
  const result = schedule(context)
  assert.deepEqual(
    result.cases.map((item) => [item.id, item.status, item.weight]),
    [
      ['R1', 'divergence', 30],
      ['R2', 'open', 40],
      ['R3', 'open', 30],
    ],
  )
  assert.equal(result.next?.id, 'R2')
  assert.deepEqual(result.next?.triggered, ['R1'])
  assert.deepEqual(result.lanes, [
    { role: 'lead', areas: ['Cart', 'Order'], risks: ['R2', 'R1'], runs: 4, steps: 14, tokens: 7 },
    { role: 'specialist-1', areas: ['Stock'], risks: ['R3'], runs: 4, steps: 13, tokens: 6 },
  ])
})

test('the absence of risk links differs from an explicit empty list and only exact client refusals count', () => {
  const experiment: ExperimentPlan = {
    steps: [
      { action: 'api', saveAs: 'response' },
      {
        action: 'assert',
        actual: { ref: 'response', path: ['status'] },
        operator: 'equals',
        expected: 422,
      },
      {
        action: 'assert',
        actual: { ref: 'response', path: ['status'] },
        operator: 'equals',
        expected: 500,
      },
    ],
  }
  const run = { id: 'E1', status: 'passed', steps: 3, risks: ['R1'] }
  const result = {
    status: 'passed',
    observations: [
      { step: 2, action: 'assert' },
      { step: 3, action: 'assert' },
    ],
  }
  assert.equal(checksBehavior(experiment, 3), false)
  assert.deepEqual(collectRiskEvidence(experiment, result, run), [
    { step: 2, risk: 'R1', outcome: 'passed' },
  ])
  assert.deepEqual(collectRiskEvidence(experiment, result, { ...run, riskChecks: [] }), [])
})

test('a pending sample can only borrow a reached assertion on the same operation', () => {
  const experiment = expandSamples({
    samples: {
      url: '/rate',
      path: ['body', 'rate'],
      sideEffectFree: true,
      cases: [1, 2, 3, 4].map((value) => ({ body: { value }, expected: value })),
    },
  })
  const result = {
    status: 'failed',
    observations: [{ action: 'assert', step: 5 }],
    error: { action: 'assert', step: 6 },
  }
  const pending = pendingCases(
    {
      ...experiment,
      operations: [
        { name: 'A', steps: [1, 3] },
        { name: 'B', steps: [2, 4] },
      ],
      risks: ['R1'],
    },
    result,
    [
      { step: 7, pass: false },
      { step: 8, pass: false },
    ],
  )
  assert.deepEqual(pending, [
    { step: 7, source: 3, operation: 'A', risk: 'R1', reference: 1 },
    { step: 8, source: 4, operation: 'B', risk: 'R1' },
  ])
})

test('invalid refinements do not partially change the catalog and suggestions prefer diverse areas', () => {
  const context = runFixture({ mission })
  declareOperations(context, [
    { name: 'A', priority: 'high', area: 'Cart' },
    { name: 'B', priority: 'high', area: 'Cart' },
    { name: 'C', area: 'Orders' },
  ])
  assert.throws(
    () => declareOperations(context, [{ name: 'a', area: 'Updated' }, { name: '' }]),
    /inválida/,
  )
  const view = present(
    portfolio(context, { runs: 2, steps: 4, tokens: null, seconds: 20, stop: false, usage: null }),
  )
  assert.deepEqual(
    view.next.map((op) => [op.name, op.area]),
    [
      ['A', 'Cart'],
      ['C', 'Orders'],
    ],
  )
})

test('a status check after a refused write does not establish that the earlier state survived', () => {
  const experiment: ExperimentPlan = {
    steps: [
      { action: 'api', method: 'PUT' },
      { action: 'api', saveAs: 'read' },
      { action: 'assert', actual: { ref: 'read', path: ['status'] } },
    ],
  }
  const result: ExperimentResult = {
    status: 'passed',
    observations: [
      { step: 1, action: 'api', value: { status: 422 } },
      { step: 2, action: 'api', saveAs: 'read' },
      { step: 3, action: 'assert' },
    ],
  }
  assert.match(present(followEffects(experiment, result)).action, /recusa/)
  experiment.steps[2] = { action: 'assert', actual: { ref: 'read', path: ['body', 'id'] } }
  assert.equal(followEffects(experiment, result), undefined)
})

test('recovery, confirmation and reproduction take precedence over surveying or contrast', () => {
  const context = runFixture({ mission: { ...mission, mode: 'ticket' } })
  const state = { left: { stop: false, runs: 1, steps: 30 }, portfolio: { unprobed: 2 } }
  assert.equal(strategy(context, state, { status: 'error' })?.phase, 'recover')
  assert.equal(strategy(context, state, {})?.phase, 'confirm')
  state.left.runs = 3
  assert.equal(strategy(context, state, {})?.phase, 'reproduce')
  context.mission.mode = 'explore'
  const result = { observations: [{ action: 'api' }] }
  const survey = present(strategy(context, state, result))
  assert.equal(survey.phase, 'survey')
  assert.ok('capacity' in survey)
  assert.equal(survey.capacity, 6)
  assert.equal('capacity' in present(strategy(context, { ...state, flows: {} }, result)), false)
  state.left.stop = true
  assert.equal(strategy(context, state, { status: 'error' }), null)
})
