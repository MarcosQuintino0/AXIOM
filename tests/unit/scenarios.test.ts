import assert from 'node:assert/strict'
import test from 'node:test'

import type { KnowledgeView } from '../../src/context/knowledge/index.js'
import { scenarioPlan } from '../../src/modules/scenarios/index.js'

const factors = { amount: ['99', '100', '101'], account: ['member', 'guest'] }
const low = { id: 'low', when: { amount: ['99', '100'] }, expect: 'free', source: 'Policy 4' }
const high = {
  id: 'high',
  when: { amount: '101' },
  expect: 'paid',
  source: 'Policy 5',
  priority: 4,
}
const model = { factors, ordered: ['amount'], rules: [low, high], limit: 1 }

test('selects adjacent boundary witnesses and keeps other factors unchanged', () => {
  const plan = scenarioPlan(model)
  assert.deepEqual(plan.contrasts, [
    {
      factor: 'amount',
      boundary: true,
      left: { values: { amount: '100', account: 'member' }, expected: 'free', rules: ['low'] },
      right: { values: { amount: '101', account: 'member' }, expected: 'paid', rules: ['high'] },
    },
  ])
  assert.deepEqual(plan.coverage, {
    feasibleRows: 6,
    plannedRows: 2,
    feasiblePairs: 6,
    plannedPairs: 2,
    unplannedRules: [],
  })
  assert.deepEqual(scenarioPlan(model), plan)
})

test('exclusions remove infeasible rows and an ordered axis never jumps over a missing value', () => {
  const result = scenarioPlan({ ...model, exclude: [{ amount: '100' }], limit: 8 })
  assert.deepEqual(
    result.contrasts.map((x) => x.factor),
    ['account', 'account'],
  )
  assert.equal(result.coverage.feasiblePairs, 4)
  assert.equal(result.coverage.plannedPairs, 4)
  assert.throws(() => scenarioPlan({ ...model, exclude: [{ amount: '50' }] }))
})

test('overlapping outcomes and unspecified rows stay out of proposals, including truncated diagnostics', () => {
  const result = scenarioPlan({
    ...model,
    rules: [low, { ...high, when: { amount: '99' } }],
    limit: 3,
  })
  assert.deepEqual(
    result.diagnostics.unresolved.map((x) => x.status),
    ['conflict', 'conflict', 'unspecified', 'unspecified'],
  )
  assert.deepEqual(result.coverage.unplannedRules, ['high'])
  assert.equal(result.contrasts.length, 1)
  const gaps = scenarioPlan({
    ...model,
    factors: { ...factors, zone: ['a', 'b', 'c'] },
    rules: [high],
  })
  assert.equal(gaps.diagnostics.omitted, 2)
  assert.equal(gaps.diagnostics.unresolved.length, 10)
  const none = scenarioPlan({ ...model, rules: [high], exclude: [{ amount: '101' }] })
  assert.deepEqual(none.contrasts, [])
})

test('invalid decisions fail at the input boundary', () => {
  for (const patch of [
    { limit: 16 },
    { limit: 0 },
    { ordered: ['other'] },
    { extra: true },
    { rules: [] },
    { rules: [low, low] },
    { factors: {} },
    { revision: 1 },
  ])
    assert.throws(() => scenarioPlan({ ...model, ...patch }))
  for (const patch of [
    { priority: 9 },
    { expect: ' ' },
    { when: {} },
    { source: 5 },
    { when: { amount: ['99', '99'] } },
    { when: { other: 'x' } },
    { digest: 'x' },
    { when: { amount: 3 } },
    { unmapped: 1 },
  ])
    assert.throws(() => scenarioPlan({ ...model, rules: [{ ...low, ...patch }] }))
})

const binding = { organization: 'north', product: 'shop', version: 'v1', asOf: '2026-12-14' }
const record = {
  id: 'price',
  kind: 'rule',
  origin: 'fees.md',
  source: 'manual',
  version: 'v1',
  line: 3,
  digest: 'snapshot',
  text: 'Free until 100 inclusive',
  stale: false,
} as const
const view: KnowledgeView = { ...binding, revision: 2, conflicts: [], gaps: [], items: [record] }
const linked = {
  ...model,
  binding,
  revision: 2,
  rules: [low, high].map((rule) => ({ ...rule, source: 'price', digest: 'snapshot' })),
}
test('reviewed mappings retain a live citation and reject drift, ambiguity and incomplete views', () => {
  assert.equal(scenarioPlan(linked, view).references[0]?.source, 'price')
  assert.throws(() => scenarioPlan(linked, { ...view, product: 'other' }), /Different collection/)
  assert.throws(() => scenarioPlan(linked, { ...view, revision: 3 }), /revision/)
  assert.throws(() => scenarioPlan(linked, { ...view, excluded: ['other'] }), /gaps/)
  assert.throws(
    () => scenarioPlan(linked, { ...view, gaps: [{ source: 'manual', reason: 'removed' }] }),
    /gaps/,
  )
  assert.throws(
    () => scenarioPlan(linked, { ...view, conflicts: [{ key: 'fee', ids: ['price', 'other'] }] }),
    /conflicting/,
  )
  assert.throws(() => scenarioPlan(linked, { ...view, items: [] }), /reference/)
  for (const patch of [{ stale: true }, { digest: 'obsolete' }, { kind: 'ticket' as const }])
    assert.throws(() => scenarioPlan(linked, { ...view, items: [{ ...record, ...patch }] }))
})

test('all small masks respect the feasible domain, uniqueness and coverage denominator', () => {
  for (let mask = 0; mask < 63; mask++) {
    const exclude = factors.amount
      .flatMap((amount) => factors.account.map((account) => ({ amount, account })))
      .filter((_, i) => mask & (1 << i))
    const { coverage, contrasts } = scenarioPlan({ ...model, exclude, limit: 10 })
    const rows = contrasts.flatMap((pair) => [pair.left.values, pair.right.values])
    assert.equal(new Set(rows.map((row) => JSON.stringify(row))).size, rows.length)
    assert.equal(coverage.feasibleRows, 6 - exclude.length)
    assert.equal(coverage.plannedPairs, rows.length)
    for (const row of rows)
      assert(
        !exclude.some((banned) => banned.amount === row.amount && banned.account === row.account),
      )
  }
})

test('a covered high priority rule does not lend its priority to an overlapping rule', () => {
  const sample = {
    factors: { y: ['0', '1'], x: ['a', 'b', 'c'] },
    limit: 2,
    rules: [
      { id: 'high', when: { x: ['a', 'b'] }, priority: 5, source: 'doc', expect: 'ok' },
      { id: 'low', when: { x: 'b' }, priority: 1, source: 'doc', expect: 'ok' },
      { id: 'mid', when: { x: 'c' }, priority: 3, source: 'doc', expect: 'ok' },
    ],
  }
  assert.deepEqual(scenarioPlan(sample).coverage.unplannedRules, ['low'])
  assert.throws(() => scenarioPlan({ ...sample, vary: 'missing' }))
})

test('a new interaction shared between both witnesses contributes to the score once', () => {
  const binary = ['0', '1']
  const demo = {
    factors: { a: binary, b: binary, c: binary, d: binary, e: binary },
    rules: [{ id: 'all', when: { a: binary }, source: 'doc', expect: '0' }],
    limit: 3,
  }
  assert.equal(scenarioPlan(demo).coverage.plannedPairs, 33)
})

test('shared contrasts isolate two independent effects with exactly three feasible rows', () => {
  const model = {
    factors: { service: ['base', 'plus'], hours: ['4', '5', '6'] },
    ordered: ['hours'],
    limit: 2,
    shared: true,
    rules: [
      {
        id: 'covered',
        when: { service: 'base', hours: ['4', '5'] },
        source: 'guide',
        expect: 'included',
      },
      { id: 'late', when: { service: 'base', hours: '6' }, source: 'guide', expect: 'bill' },
      { id: 'other', when: { service: 'plus' }, source: 'guide', expect: 'bill' },
    ],
  }
  const result = scenarioPlan(model)
  const [first, second] = result.contrasts
  assert.ok(first && second)
  assert.deepEqual(first.left, second.left)
  assert.deepEqual(first.left.values, { service: 'base', hours: '5' })
  assert.deepEqual(first.right.values, { service: 'base', hours: '6' })
  assert.deepEqual(second.right.values, { service: 'plus', hours: '5' })
  assert.equal(result.coverage.plannedRows, 3)
  assert.equal(result.coverage.plannedPairs, 3)
  assert.equal(
    scenarioPlan({ ...model, exclude: [{ service: 'plus', hours: '5' }] }).contrasts.length,
    0,
  )
  assert.throws(() => scenarioPlan({ ...model, limit: 1 }))
  assert.throws(() => scenarioPlan({ ...model, vary: 'hours' }))
  assert.throws(() => scenarioPlan({ ...model, shared: 'true' }))
})
test('a stronger neighbor can replace an earlier choice on a shared axis', () => {
  const plan = scenarioPlan({
    factors: { x: ['low', 'middle', 'high'], y: ['1', '2'] },
    limit: 2,
    shared: true,
    rules: [
      { id: 'a', when: { x: 'low' }, expect: '1', source: 'ref' },
      { id: 'b', when: { x: 'middle', y: '1' }, expect: '2', source: 'ref' },
      { id: 'c', when: { x: 'middle', y: '2' }, expect: '1', source: 'ref' },
      { id: 'd', when: { x: 'high' }, expect: '3', source: 'ref', priority: 5 },
    ],
  })
  assert.equal(plan.contrasts[0]?.right.values.x, 'high')
  assert.equal(plan.contrasts.length, 2)
})

test('proof: this failure must turn the approval red', () => assert.fail('proof'))
