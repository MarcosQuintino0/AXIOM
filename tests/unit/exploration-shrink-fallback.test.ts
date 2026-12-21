import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  type ExplorationAttempt,
  selectWork,
  summarize,
} from '../../src/modules/exploration-search.js'
import { explorationSpec } from '../../src/modules/exploration-spec.js'
import { runFixture } from '../support/fixtures.js'

const check = {
  id: 'totalMatches',
  kind: 'property',
  operator: 'equals',
  actual: { ref: 'quote', path: ['body', 'total'] },
  expected: { $param: 'total' },
}

// Four steps per run: two removable reloads, the request and its check.
function invoice(id = 'invoice') {
  return {
    id,
    title: 'Quote total',
    expected: 'A quote returns its unchanged total',
    source: 'Synthetic quote contract',
    alternative: 'The response could include a discount',
    parameters: { total: [0, 5, 9] },
    steps: [
      { action: 'reload', removable: true },
      { action: 'reload', removable: true },
      { action: 'api', url: '/quote', query: { total: { $param: 'total' } }, saveAs: 'quote' },
    ],
    checks: [check],
  }
}

// Two steps per run and nothing removable.
function quote(id: string) {
  const { steps, ...rest } = invoice(id)
  return { ...rest, steps: steps.slice(2) }
}

function campaign(scenarios: unknown[], limits: Record<string, unknown> = {}) {
  return explorationSpec(runFixture({}), { maxCases: 1, ...limits, scenarios }, 10)
}

const lower = { check: 'totalMatches', signature: 'lower', operator: 'equals', evidence: 'e9' }
const higher = { ...lower, signature: 'higher', evidence: 'e9-up' }
const initial: ExplorationAttempt = {
  scenario: 'invoice',
  phase: 'case',
  number: 1,
  variant: { indices: [2], removed: [] },
  outcome: 'failed',
  failure: lower,
  run: 'E1',
}
const replay: ExplorationAttempt = {
  ...initial,
  phase: 'replay',
  number: 2,
  replayOf: 1,
  focus: 'lower',
  run: 'E2',
}
const shrunk = (
  removed: number[],
  extra: Partial<ExplorationAttempt> = {},
): ExplorationAttempt => ({
  ...initial,
  phase: 'shrink',
  number: 3,
  variant: { indices: [2], removed },
  focus: 'lower',
  evidence: 'E2',
  run: 'E3',
  ...extra,
})
// Attempts without a failure must omit the field instead of carrying undefined.
const withoutFailure = ({ failure, ...attempt }: ExplorationAttempt): ExplorationAttempt => attempt
const budget = (runs: number, steps: number, stop = false) => ({ runs, steps, stop })
const fallbackReason = 'Retirar passos dispensáveis porque a redução anterior não cabe no orçamento'
const ordinaryShrink = {
  scenario: 'invoice',
  phase: 'shrink',
  variant: { indices: [0], removed: [] },
  tier: 4,
  priority: 2,
  reason: 'Experimentar valores menores ou passos dispensáveis após replay',
  steps: 4,
  blocked: true,
  focus: 'lower',
  evidence: 'E2',
}

test('without a feasible ordinary choice a reduction that removes steps and fits its confirmation is selected', () => {
  const spec = campaign([invoice()])
  const result = selectWork(spec, [initial, replay], budget(2, 4))
  const priority = spec.scenarios[0]?.weight
  assert.deepEqual(result.choices, [
    { ...ordinaryShrink, priority },
    {
      ...ordinaryShrink,
      priority,
      variant: { indices: [2], removed: [0, 1] },
      reason: fallbackReason,
      steps: 2,
      blocked: false,
    },
  ])
  assert.equal(result.selected, result.choices[1])
})

test('the alternative needs the same two runs and steps as an ordinary reduction', () => {
  const spec = campaign([invoice()])
  const attempts = [initial, replay]
  const priority = spec.scenarios[0]?.weight
  for (const limits of [budget(2, 3), budget(1, 8), budget(5, 40, true)]) {
    const result = selectWork(spec, attempts, limits)
    assert.equal(result.selected, undefined)
    assert.deepEqual(result.choices, [{ ...ordinaryShrink, priority }])
  }
  const spent = selectWork(campaign([invoice()], { maxShrinkRuns: 1 }), attempts, budget(2, 4))
  assert.deepEqual([spent.selected, spent.choices], [undefined, []])
})

test('an executable ordinary choice in another scenario keeps precedence over the alternative', () => {
  const spec = campaign([invoice(), quote('quote')], { maxCases: 2 })
  const result = selectWork(spec, [initial, replay], budget(2, 4))
  assert.equal(result.selected?.scenario, 'quote')
  assert.equal(result.selected?.phase, 'case')
  assert.ok(!result.choices.some(({ reason }) => reason === fallbackReason))
  const ordinary = selectWork(campaign([invoice()]), [initial, replay], budget(2, 8))
  assert.deepEqual(ordinary.selected?.variant, { indices: [0], removed: [] })
  assert.equal(ordinary.choices.length, 1)
})

test('a resumed campaign skips tried removals and confirms the smaller failure exactly', () => {
  const spec = campaign([invoice()])
  const hidden = withoutFailure(shrunk([0, 1], { outcome: 'passed', passed: ['totalMatches'] }))
  assert.ok(!('failure' in hidden))
  const next = selectWork(spec, [initial, replay, hidden], budget(2, 6))
  assert.deepEqual(next.selected?.variant, { indices: [2], removed: [0] })
  assert.equal(next.selected?.reason, fallbackReason)
  assert.equal(selectWork(spec, [initial, replay, hidden], budget(2, 5)).selected, undefined)
  const interrupted = withoutFailure(shrunk([0, 1], { outcome: 'interrupted' }))
  assert.ok(!('failure' in interrupted))
  const retried = selectWork(spec, [initial, replay, interrupted], budget(2, 6)).selected
  assert.deepEqual(retried?.variant, { indices: [2], removed: [0] })

  const kept = shrunk([0, 1])
  const confirm = selectWork(spec, [initial, replay, kept], budget(1, 2)).selected
  assert.equal(confirm?.phase, 'confirm-shrink')
  assert.deepEqual([confirm?.replayOf, confirm?.evidence], [3, 'E3'])
  const confirmed: ExplorationAttempt = {
    ...kept,
    phase: 'confirm-shrink',
    number: 4,
    replayOf: 3,
    evidence: 'E3',
    run: 'E4',
  }
  const attempts = [initial, replay, kept, confirmed]
  assert.deepEqual(summarize(spec, attempts).divergences[0]?.minimized, {
    run: 'E3',
    replay: 'E4',
    removedSteps: [1, 2],
    indices: [2],
  })
  assert.equal(selectWork(spec, attempts, budget(2, 3)).selected, undefined)
})

test('a removal that changes the direction of the same check is never confirmed as the reduction', () => {
  const spec = campaign([invoice()])
  const attempts = [initial, replay, shrunk([0, 1], { failure: higher })]
  const result = selectWork(spec, attempts, budget(2, 6))
  assert.ok(!result.choices.some(({ phase }) => phase === 'confirm-shrink'))
  assert.deepEqual(result.selected?.variant, { indices: [2], removed: [0] })
  const [finding] = summarize(spec, attempts).divergences
  assert.deepEqual([finding?.status, finding?.minimized], ['reproduced', undefined])
})

const fixed = (id: string) => ({
  ...invoice(id),
  steps: invoice().steps.map(({ action, ...step }) =>
    action === 'reload' ? { action } : { action, ...step },
  ),
})
const failingPair = (scenario: string, number: number): ExplorationAttempt[] => [
  { ...initial, scenario, number, run: `E${number}` },
  { ...replay, scenario, number: number + 1, replayOf: number, run: `E${number + 1}` },
]

test('scenarios without removable steps or follow-ups keep their ordinary choices unchanged', () => {
  const attempts = [initial, replay]
  for (const scenario of [quote('invoice'), fixed('invoice')]) {
    const spec = campaign([scenario])
    const steps = scenario.steps.length + 1
    const result = selectWork(spec, attempts, budget(2, 2 * steps - 1))
    assert.equal(result.selected, undefined)
    assert.deepEqual(result.choices, [
      { ...ordinaryShrink, priority: spec.scenarios[0]?.weight, steps },
    ])
  }
  const once = campaign([{ ...invoice(), repeatable: false }])
  assert.deepEqual(selectWork(once, attempts, budget(2, 4)), { choices: [], selected: undefined })
})

test('the alternative removes only steps still present in the confirmed reduction', () => {
  const spec = campaign([invoice()])
  const kept = shrunk([0])
  const confirmed = { ...kept, phase: 'confirm-shrink' as const, number: 4, replayOf: 3, run: 'E4' }
  const result = selectWork(spec, [initial, replay, kept, confirmed], budget(2, 5))
  assert.deepEqual(result.selected?.variant, { indices: [2], removed: [0, 1] })
  assert.deepEqual([result.selected?.steps, result.selected?.evidence], [2, 'E4'])
})

test('a blocked reduction without a fitting removal yields to the next blocked reduction in rank order', () => {
  const spec = campaign([fixed('fixed'), invoice()], { maxCases: 2 })
  const attempts = [...failingPair('fixed', 1), ...failingPair('invoice', 3)]
  const result = selectWork(spec, attempts, budget(2, 4))
  assert.deepEqual(
    result.choices.map(({ scenario, blocked }) => [scenario, blocked]),
    [
      ['fixed', true],
      ['invoice', true],
      ['invoice', false],
    ],
  )
  assert.equal(result.selected?.scenario, 'invoice')
  assert.deepEqual([result.selected?.variant.removed, result.selected?.evidence], [[0, 1], 'E4'])
})
