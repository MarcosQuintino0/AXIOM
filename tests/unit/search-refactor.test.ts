import assert from 'node:assert/strict'
import { test } from 'node:test'

import { combinations } from '../../src/modules/combinations.js'
import {
  type ExplorationAttempt,
  selectWork,
  summarize,
} from '../../src/modules/exploration-search.js'
import { explorationSpec } from '../../src/modules/exploration-spec.js'
import { expandSamples } from '../../src/modules/samples.js'
import { runFixture } from '../support/fixtures.js'

const budget = { runs: 3, steps: 10, stop: false }

function scenario(id: string) {
  return {
    id,
    title: 'Quote total',
    expected: 'A quote returns its unchanged total',
    source: 'Synthetic quote contract',
    alternative: 'The response could include a discount',
    parameters: { total: [0, 5, 9] },
    steps: [
      { action: 'api', url: '/quote', query: { total: { $param: 'total' } }, saveAs: 'quote' },
    ],
    checks: [
      {
        id: 'totalMatches',
        kind: 'property',
        operator: 'equals',
        actual: { ref: 'quote', path: ['body', 'total'] },
        expected: { $param: 'total' },
      },
    ],
  }
}

function campaign(...scenarios: unknown[]) {
  return explorationSpec(runFixture({}), { scenarios }, 10)
}

const failure = {
  check: 'totalMatches',
  signature: 'lower',
  operator: 'equals',
  evidence: 'eight-instead-of-nine',
}
const initial: ExplorationAttempt = {
  scenario: 'invoice',
  phase: 'case',
  number: 1,
  variant: { indices: [2], removed: [] },
  outcome: 'failed',
  failure,
  run: 'E1',
}
const replay: ExplorationAttempt = {
  ...initial,
  phase: 'replay',
  number: 2,
  replayOf: 1,
  focus: failure.signature,
  run: 'E2',
}

test('a tie preserves declaration order and a blocked leader yields to a feasible choice', () => {
  const first = scenario('zLast')
  const second = scenario('aFirst')
  const spec = campaign({ ...first, steps: [{ action: 'snapshot' }, ...first.steps] }, second)
  const ranked = selectWork(spec, [], budget)
  assert.deepEqual(
    ranked.choices.map((choice) => choice.scenario),
    ['zLast', 'aFirst'],
  )
  assert.equal(ranked.selected?.scenario, 'zLast')
  const limited = selectWork(spec, [], { ...budget, steps: 2 })
  assert.equal(limited.choices[0]?.blocked, true)
  assert.equal(limited.selected?.scenario, 'aFirst')
})

test('a reduction needs both runs and steps for an independent confirmation', () => {
  const spec = campaign(scenario('invoice'))
  const attempts = [initial, replay]
  for (const allowance of [
    { runs: 1, steps: 4 },
    { runs: 2, steps: 3 },
  ]) {
    const result = selectWork(spec, attempts, { ...budget, ...allowance })
    assert.equal(result.choices[0]?.phase, 'shrink')
    assert.equal(result.choices[0]?.blocked, true)
    assert.equal(result.selected?.phase, 'case')
  }
  const available = selectWork(spec, attempts, { ...budget, runs: 2, steps: 4 })
  assert.equal(available.selected?.phase, 'shrink')
  assert.deepEqual(available.selected?.variant.indices, [0])
})

test('a passing replay still triggers the original check as inconclusive without increasing coverage', () => {
  const when = { scenario: 'invoice', check: 'totalMatches' }
  const spec = campaign(
    scenario('invoice'),
    { ...scenario('retry'), when: { ...when, outcome: 'inconclusive' } },
    { ...scenario('confirmed'), when: { ...when, outcome: 'reproduced' } },
  )
  const passing: ExplorationAttempt = {
    number: 2,
    scenario: 'invoice',
    phase: 'replay',
    variant: initial.variant,
    outcome: 'passed',
    passed: [failure.check],
    replayOf: 1,
    focus: failure.signature,
    run: 'E2',
  }
  const attempts = [initial, passing]
  const result = selectWork(spec, attempts, budget)
  assert.equal(result.selected?.scenario, 'retry')
  assert.equal(result.selected?.evidence, 'E2')
  assert.ok(!result.choices.some((choice) => choice.scenario === 'confirmed'))
  const summary = summarize(spec, attempts)
  assert.deepEqual(summary.coverage[0]?.checks, [
    { id: 'totalMatches', kind: 'property', passed: 0, failed: 1 },
  ])
  assert.equal(summary.divergences[0]?.status, 'unconfirmed')
})

test('a focused matrix proposes uncovered triples even after every pair is covered', () => {
  const values = ['0', '1']
  const tried = ['000', '011', '101', '110'].map((bits) => ({ a: bits[0], b: bits[1], c: bits[2] }))
  const result = combinations({
    factors: { a: values, b: values, c: values },
    tried,
    focus: ['a', 'b', 'c'],
    limit: 1,
  })
  assert.equal(result.remainingPairs, 0)
  assert.equal(result.declaredTriples, 4)
  assert.deepEqual(result.suggestions, [
    { values: { a: '0', b: '0', c: '1' }, gain: 0, newTriple: true },
  ])
})

test('sample operations point to requests while risks point to assertions after all requests', () => {
  const cases = [1, 2, 3].map((value) => ({
    body: { value },
    expected: value,
    risk: 'rounding',
    operation: value === 2 ? 'adjust' : 'quote',
  }))
  const result = expandSamples({
    risks: ['rounding'],
    samples: { url: '/quote', path: ['body', 'total'], cases, sideEffectFree: true },
  })
  assert.ok('steps' in result)
  assert.deepEqual(result.operations, [
    { name: 'quote', steps: [1, 3] },
    { name: 'adjust', steps: [2] },
  ])
  assert.deepEqual(
    result.riskChecks,
    [4, 5, 6].map((step) => ({ risk: 'rounding', step })),
  )
  assert.deepEqual(
    result.steps.map((step) => step.action),
    ['api', 'api', 'api', 'assert', 'assert', 'assert'],
  )
})
