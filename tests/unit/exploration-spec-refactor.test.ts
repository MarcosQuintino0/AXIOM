import assert from 'node:assert/strict'
import test from 'node:test'

import { compileCase, explorationSpec, parametersFor } from '../../src/modules/exploration-spec.js'
import { present, runFixture } from '../support/fixtures.js'

const context = runFixture({})
const scenario = {
  id: 'fees',
  title: 'Compare totals',
  source: 'billing.md',
  alternative: 'The order changes the fee',
  expected: 'The sum remains stable',
  parameters: {
    url: ['/calculate', '/preview'],
    amounts: [
      [1, 2],
      [2, 3],
    ],
  },
  control: { url: '/calculate', amounts: [2, 3] },
  steps: [
    { action: 'navigate', url: '/', removable: true },
    { action: 'api', url: { $param: 'url' }, body: { $param: 'amounts' }, saveAs: 'original' },
    {
      action: 'api',
      url: { $param: 'url' },
      body: { $param: 'amounts', $transform: 'reverse' },
      saveAs: 'reversed',
    },
  ],
  checks: [
    {
      id: 'sum',
      kind: 'metamorphic',
      operator: 'equals',
      actual: { ref: 'original' },
      expected: { ref: 'reversed' },
    },
  ],
}

test('sorted domains, controls and replacements preserve the exact execution plan', () => {
  const specification = explorationSpec(context, { scenarios: [scenario] }, 7)
  const item = present(specification.byId.get('fees'))
  assert.equal(specification.maxShrinkRuns, 6)
  assert.equal(item.combinations, 4n)
  assert.deepEqual(item.control, [1, 0])
  assert.deepEqual(parametersFor(item, [0, 1]), { amounts: [1, 2], url: '/preview' })
  const { steps } = compileCase(item, { indices: [0, 1], removed: [0] })
  assert.deepEqual(steps, [
    { action: 'api', url: '/preview', body: [1, 2], saveAs: 'original' },
    { action: 'api', url: '/preview', body: [2, 1], saveAs: 'reversed' },
    {
      action: 'assert',
      saveAs: 'sum',
      operator: 'equals',
      actual: { ref: 'original' },
      expected: { ref: 'reversed' },
    },
  ])
  assert.deepEqual(scenario.parameters.amounts, [
    [1, 2],
    [2, 3],
  ])
  const reordered = {
    ...scenario,
    parameters: { amounts: scenario.parameters.amounts, url: scenario.parameters.url },
  }
  assert.equal(explorationSpec(context, { scenarios: [reordered] }, 7).id, specification.id)
})

test('spec validation checks every parameter candidate and both sides of a relation', () => {
  function validate(fields: Record<string, unknown>) {
    return explorationSpec(context, { scenarios: [{ ...scenario, ...fields }] }, 7)
  }
  assert.throws(
    () => validate({ parameters: { ...scenario.parameters, url: ['/calculate', 'http://['] } }),
    /fora da origem/,
  )
  assert.throws(
    () =>
      validate({
        parameters: { ...scenario.parameters, url: ['/calculate', 'http://localhost:3288/'] },
      }),
    /fora da origem/,
  )
  assert.throws(
    () =>
      validate({
        parameters: {
          ...scenario.parameters,
          amounts: [
            [1, 2],
            [1, 2],
          ],
        },
      }),
    /valores repetidos/,
  )
  assert.throws(
    () => validate({ checks: [{ ...scenario.checks[0], expected: { ref: 'original' } }] }),
    /duas observações distintas/,
  )
  assert.throws(
    () => validate({ checks: [{ ...scenario.checks[0], id: 'original' }] }),
    /inválido ou repetido/,
  )
  assert.throws(() => validate({ control: { url: '/preview' } }), /todos os parâmetros/)
})

test('triggers allow forward references, reject unknown checks and detect indirect cycles', () => {
  const follow = {
    ...scenario,
    id: 'follow',
    when: { scenario: 'fees', check: 'sum', outcome: 'failed' },
  }
  const scenarios = [follow, scenario]
  assert.deepEqual(explorationSpec(context, { scenarios }, 4).scenarios[0]?.when, follow.when)
  const cycle = { ...scenario, when: { scenario: 'follow', outcome: 'passed' } }
  assert.throws(
    () => explorationSpec(context, { scenarios: [follow, cycle] }, 4),
    /gatilho circular/,
  )
  const missing = { ...follow, when: { ...follow.when, check: 'unknown' } }
  assert.throws(
    () => explorationSpec(context, { scenarios: [missing, scenario] }, 4),
    /Verificação desconhecida/,
  )
})
