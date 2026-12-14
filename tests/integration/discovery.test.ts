import { present, runFixture } from '../support/fixtures.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { combinations } from '../../src/modules/combinations.js'
import { coverageMap } from '../../src/modules/coverage.js'
import { journey } from '../../src/modules/flows.js'
import type { Priority, ProbeOutcome } from '../../src/modules/planning-types.js'

const factors = {
  state: ['new', 'restored'],
  quantity: ['small', 'limit'],
  mode: ['direct', 'queued'],
}
const focus = ['state', 'quantity', 'mode'] as const
test('suggests alternative histories without claiming equivalent state or prior execution', () => {
  const make = (risk: string, from: string, to: string, priority: Priority = 'high') => ({
    risk,
    from,
    to,
    priority,
    effects: [{ attempts: [] as { run: string; step: number; outcome: ProbeOutcome }[] }],
  })
  const edges = [
    make('R1', 'rascunho', 'em análise'),
    make('R2', 'EM ANÁLISE', 'liberado'),
    make('R3', 'rascunho', 'liberado'),
    make('R4', 'liberado', 'final'),
  ]
  assert.equal(journey({ edges: edges.slice(0, 2) }), undefined)
  const result = present(journey({ edges }))
  assert.deepEqual(present(result).via, ['R1', 'R2'])
  assert.equal(present(result).direct, 'R3')
  assert.equal(present(result).consumer, 'R4')
  assert.equal(journey({ edges, next: { role: 'confirmation' } }), undefined)
  present(present(edges[0]).effects[0]).attempts.push({ run: 'E1', step: 2, outcome: 'passed' })
  present(present(edges[1]).effects[0]).attempts.push({ run: 'E1', step: 4, outcome: 'passed' })
  assert.equal(journey({ edges }), undefined)
  present(present(present(edges[1]).effects[0]).attempts[0]).outcome = 'pending'
  assert.equal(present(journey({ edges })).direct, 'R3')
  assert.equal(
    present(journey({ edges: [make('R1', 'X', 'Y'), make('R2', 'Y', 'X')] })).kind,
    'return',
  )
  assert.equal(journey({ edges: [make('R1', 'X', 'X'), make('R2', 'X', 'Y')] }), undefined)
})
const tried = [
  [0, 0, 0],
  [1, 1, 0],
  [1, 0, 1],
  [0, 1, 1],
].map((indexes) =>
  Object.fromEntries(focus.map((k, i) => [k, present(factors[k][present(indexes[i])])])),
)

test('an interaction among three decisions can slip through even when all pairs are planned', () => {
  assert.equal(combinations({ factors, tried }).remainingPairs, 0)
  const ctx = runFixture({ state: { runs: [] } })
  const stateBefore = structuredClone(ctx.state)
  const x = coverageMap(ctx, { matrix: { factors, tried, focus, limit: 4 } })
  assert.ok('suggestions' in x)
  assert.equal(x.declaredTriples, 4)
  assert.equal(x.feasibleTriples, 8)
  assert.equal(x.remainingTriples, 0)
  assert.deepEqual(
    x.suggestions.map((x: { gain: number }) => x.gain),
    [0, 0, 0, 0],
  )
  assert(
    x.suggestions.some(
      (x: { values: Record<string, string> }) =>
        x.values.mode === 'queued' &&
        x.values.state === 'restored' &&
        x.values.quantity === 'limit',
    ),
  )
  assert.deepEqual(ctx.state, stateBefore)
  const union = [
    ...tried,
    ...x.suggestions.map((s: { values: Record<string, string> }) => s.values),
  ]
  assert.equal(new Set(union.map((row) => JSON.stringify(row))).size, 8)
  assert.deepEqual(combinations({ factors, tried: union, focus }).suggestions, [])
})

test('a trio honors exclusions, budget and projection without counting a fourth factor twice', () => {
  const all = { ...factors, format: ['a', 'b'] }
  const exclude = [{ state: 'restored', quantity: 'limit' }]
  const x = combinations({
    factors: all,
    focus,
    exclude,
    limit: 3,
    tried: [
      { ...tried[0], format: 'a' },
      { ...tried[0], format: 'b' },
    ],
  })
  assert.equal(x.feasibleTriples, 6)
  assert.equal(x.declaredTriples, 1)
  assert.equal(x.remainingTriples, 2)
  assert.equal(x.suggestions.length, 3)
  for (const s of x.suggestions) {
    assert.equal(s.newTriple, true)
    assert(!(s.values.state === 'restored' && s.values.quantity === 'limit'))
  }
  for (const invalid of [
    null,
    'a',
    ['state', 'state', 'mode'],
    ['state', 'mode'],
    ['a', 'quantity', 'mode'],
  ])
    assert.throws(() => combinations({ factors, focus: invalid }), /três fatores/)
})
