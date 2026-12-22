import assert from 'node:assert/strict'
import { test } from 'node:test'

import type { ExperimentResult, Observation } from '../../src/contracts/planning.js'
import { evidenceDelta } from '../../src/core/evidence-delta.js'

function observation(step: number, value: unknown): Observation {
  return { action: 'read', step, value }
}

function changesBetween(before: unknown, after: unknown) {
  const observations = [observation(1, before), observation(2, after)]
  return evidenceDelta('E1', observations, 'delta:1:2').changes
}

/** Wraps the leaf in the given number of single item arrays. */
function nest(levels: number, leaf: unknown): unknown {
  let value = leaf
  for (let level = 0; level < levels; level += 1) value = [value]
  return value
}

function descend(value: unknown, levels: number): unknown {
  let current = value
  for (let level = 0; level < levels; level += 1) {
    assert.ok(Array.isArray(current))
    current = current[0]
  }
  return current
}

const zeros = (length: number) => Array.from({ length }, () => 0)
const ones = (length: number) => Array.from({ length }, () => 1)

test('reports no change between really equal values', () => {
  const value = () => ({ list: [1, 'a', null, false, {}], nested: { empty: [] } })
  const observations = [observation(1, value()), observation(3, value())]

  assert.deepEqual(evidenceDelta('E1', observations, 'delta:1:3'), {
    id: 'E1',
    from: 1,
    to: 3,
    changes: [],
  })
  assert.deepEqual(changesBetween(null, null), [])
  assert.deepEqual(changesBetween({ total: 0 }, { total: -0 }), [])
})

test('locates a nested change by keys and array indexes', () => {
  const before = { cart: { total: 10, items: [{ quantity: 1 }] } }
  const after = { cart: { total: 12, items: [{ quantity: 2 }] } }

  assert.deepEqual(changesBetween(before, after), [
    { path: ['cart', 'total'], before: 10, after: 12 },
    { path: ['cart', 'items', 0, 'quantity'], before: 1, after: 2 },
  ])
})

test('expresses nonexistence by omitting the side, unlike an explicit null', () => {
  const changes = changesBetween({ removed: null, cleared: 2 }, { cleared: null, added: null })

  assert.deepEqual(changes, [
    { path: ['removed'], before: null },
    { path: ['cleared'], before: 2, after: null },
    { path: ['added'], after: null },
  ])
  assert.deepEqual(
    changes.map((change) => [Object.hasOwn(change, 'before'), Object.hasOwn(change, 'after')]),
    [
      [true, false],
      [true, true],
      [false, true],
    ],
  )
})

test('replaces a value whose type changes', () => {
  const before = { list: [], empty: null, count: 1, record: {} }
  const after = { list: {}, empty: {}, count: '1', record: null }

  assert.deepEqual(changesBetween(before, after), [
    { path: ['list'], before: [], after: {} },
    { path: ['empty'], before: null, after: {} },
    { path: ['count'], before: 1, after: '1' },
    { path: ['record'], before: {}, after: null },
  ])
})

test('uses an empty path for a root replacement', () => {
  assert.deepEqual(changesBetween(1, 2), [{ path: [], before: 1, after: 2 }])
  assert.deepEqual(changesBetween(null, []), [{ path: [], before: null, after: [] }])
})

test('compares arrays by index without matching moved items', () => {
  assert.deepEqual(changesBetween([1, 2, 3], [3, 2, 1]), [
    { path: [0], before: 1, after: 3 },
    { path: [2], before: 3, after: 1 },
  ])
})

test('reports extra array tail items as additions or removals', () => {
  assert.deepEqual(changesBetween([1], [1, null, 3]), [
    { path: [1], after: null },
    { path: [2], after: 3 },
  ])
  assert.deepEqual(changesBetween([1, null, 3], [1]), [
    { path: [1], before: null },
    { path: [2], before: 3 },
  ])
})

test('replaces the whole object when shared keys change their relative order', () => {
  const before = { first: 1, second: 2 }
  const after = { second: 2, first: 1 }

  const root = changesBetween(before, after)
  const nested = changesBetween({ record: before }, { record: after })

  assert.deepEqual(root, [{ path: [], before, after }])
  assert.strictEqual(root[0]?.before, before)
  assert.strictEqual(root[0]?.after, after)
  assert.deepEqual(nested, [{ path: ['record'], before, after }])
})

test('keeps insertion before a surviving key distinct from appending', () => {
  const before = { a: 1, c: 3 }
  const after = { a: 1, b: 2, c: 3 }
  assert.deepEqual(changesBetween(before, after), [{ path: [], before, after }])
  assert.deepEqual(changesBetween(before, { ...before, b: 2 }), [{ path: ['b'], after: 2 }])
})

test('lists previous keys first and then appended keys in order', () => {
  const changes = changesBetween({ z: 1, a: 1 }, { z: 2, a: 2, c: 1, b: 1 })

  assert.deepEqual(changes, [
    { path: ['z'], before: 1, after: 2 },
    { path: ['a'], before: 1, after: 2 },
    { path: ['c'], after: 1 },
    { path: ['b'], after: 1 },
  ])
})

test('keeps an object key "0" distinct from the array index 0', () => {
  assert.deepEqual(changesBetween({ 0: 1 }, { 0: 2 }), [{ path: ['0'], before: 1, after: 2 }])
  assert.deepEqual(changesBetween([1], [2]), [{ path: [0], before: 1, after: 2 }])
})

test('treats prototype-like names as ordinary own keys', () => {
  const before: unknown = JSON.parse('{"__proto__":1,"constructor":2}')
  const after: unknown = JSON.parse('{"constructor":4,"toString":3}')

  assert.deepEqual(changesBetween(before, after), [
    { path: ['__proto__'], before: 1 },
    { path: ['constructor'], before: 2, after: 4 },
    { path: ['toString'], after: 3 },
  ])
  assert.deepEqual(changesBetween({}, JSON.parse('{"__proto__":null}')), [
    { path: ['__proto__'], after: null },
  ])
})

test('keeps exactly two hundred changes granular', () => {
  const changes = changesBetween(zeros(200), ones(200))

  assert.deepEqual(
    changes,
    Array.from({ length: 200 }, (_, index) => ({ path: [index], before: 0, after: 1 })),
  )
})

test('collapses more than two hundred changes into one full root replacement', () => {
  const cases: [unknown, unknown][] = [
    [zeros(201), ones(201)],
    [[], zeros(201)],
    [zeros(201), []],
    [{}, Object.fromEntries(zeros(201).map((_, index) => [`key${index}`, index]))],
    [
      { left: zeros(150), right: zeros(150) },
      { left: ones(150), right: ones(150) },
    ],
  ]

  for (const [before, after] of cases) {
    const changes = changesBetween(before, after)
    assert.deepEqual(changes, [{ path: [], before, after }])
    assert.strictEqual(changes[0]?.before, before)
    assert.strictEqual(changes[0]?.after, after)
  }
})

test('replaces an unequal subtree at the depth limit with both full values', () => {
  const path = zeros(100)

  assert.deepEqual(changesBetween(nest(103, 1), nest(103, 2)), [
    { path, before: nest(3, 1), after: nest(3, 2) },
  ])
  assert.deepEqual(changesBetween(nest(101, [1]), nest(101, [1, 2])), [
    { path, before: nest(1, [1]), after: nest(1, [1, 2]) },
  ])
})

test('reports nothing for an equal subtree beyond the depth limit', () => {
  const value = () => nest(103, { a: [1, null], b: {} })

  assert.deepEqual(changesBetween(value(), value()), [])
})

test('sees a key order difference beyond the depth limit', () => {
  const before = nest(101, { a: 1, b: 2 })
  const after = nest(101, { b: 2, a: 1 })

  const changes = changesBetween(before, after)

  assert.equal(changes.length, 1)
  assert.deepEqual(changes[0]?.path, zeros(100))
  assert.strictEqual(changes[0]?.before, descend(before, 100))
  assert.strictEqual(changes[0]?.after, descend(after, 100))
})

test('compares very deep values without overflowing the stack', () => {
  const before = nest(20_000, 1)
  const after = nest(20_000, 2)

  assert.equal(changesBetween(before, nest(20_000, 1)).length, 0)
  const changes = changesBetween(before, after)

  assert.equal(changes.length, 1)
  assert.deepEqual(changes[0]?.path, zeros(100))
  assert.strictEqual(changes[0]?.before, descend(before, 100))
  assert.strictEqual(changes[0]?.after, descend(after, 100))
})

test('never truncates long values', () => {
  const before = 'a'.repeat(100_000)
  const after = `${before}b`

  assert.deepEqual(changesBetween({ text: before }, { text: after }), [
    { path: ['text'], before, after },
  ])
})

test('does not mutate the observations', () => {
  const observations = [
    observation(1, { list: [1, 2], record: { a: 1, b: 2 } }),
    observation(2, { list: [2], record: { b: 2, a: 1 }, added: true }),
  ]
  const snapshot = JSON.stringify(observations)

  evidenceDelta('E1', observations, 'delta:1:2')

  assert.equal(JSON.stringify(observations), snapshot)
})

test('reverses additions and removals when the direction is reversed', () => {
  const observations = [observation(1, { a: 1 }), observation(2, { a: 2, b: 3 })]

  assert.deepEqual(evidenceDelta('E1', observations, 'delta:2:1'), {
    id: 'E1',
    from: 2,
    to: 1,
    changes: [
      { path: ['a'], before: 2, after: 1 },
      { path: ['b'], before: 3 },
    ],
  })
})

test('accepts only two distinct canonical positive safe integers', () => {
  const invalid = [
    '',
    'delta',
    'delta:1',
    'delta:1:1',
    'delta:0:1',
    'delta:1:0',
    'delta:01:2',
    'delta:+1:2',
    'delta:-1:2',
    'delta:1.0:2',
    'delta:1e1:2',
    'delta: 1:2',
    'delta:1:2 ',
    'delta:1:2\n',
    'delta:1:2:3',
    'Delta:1:2',
    'delta:9007199254740992:2',
  ]
  const observations = [observation(1, 1), observation(2, 2)]

  for (const detail of invalid) {
    assert.throws(() => evidenceDelta('E1', observations, detail), /Expected delta:FROM:TO/, detail)
  }
})

test('requires each step to match exactly one observation', () => {
  const observations = [observation(1, 1), observation(2, 2), observation(2, 3)]

  assert.throws(() => evidenceDelta('E1', observations, 'delta:9:1'), /Observation not found: 9/)
  assert.throws(() => evidenceDelta('E1', observations, 'delta:1:9'), /Observation not found: 9/)
  assert.throws(() => evidenceDelta('E1', observations, 'delta:1:2'), /Ambiguous observation: 2/)
})

test('reports malformed observation lists as not found', () => {
  const lists = ['{}', '{"observations":{}}', '{"observations":"x"}', '{"observations":[null,7]}']

  for (const json of lists) {
    const result: ExperimentResult = JSON.parse(json)
    assert.throws(
      () => evidenceDelta('E1', result.observations, 'delta:1:2'),
      { name: 'Error', message: 'Observation not found: 1' },
      json,
    )
  }
})

test('requires a captured value but accepts null', () => {
  const observations: Observation[] = [
    observation(1, null),
    { action: 'click', step: 2 },
    observation(3, undefined),
  ]

  for (const step of [2, 3]) {
    assert.throws(
      () => evidenceDelta('E1', observations, `delta:1:${step}`),
      new RegExp(`Observation without value: ${step}`),
    )
  }
  const withNull = [observation(1, null), observation(2, 0)]
  assert.deepEqual(evidenceDelta('E1', withNull, 'delta:1:2').changes, [
    { path: [], before: null, after: 0 },
  ])
})
