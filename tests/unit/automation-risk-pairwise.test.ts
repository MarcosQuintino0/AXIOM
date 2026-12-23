import assert from 'node:assert/strict'
import { test } from 'node:test'

import fc from 'fast-check'

import { parseModel } from '../../src/modules/automation/risk/model.js'
import { pairwise } from '../../src/modules/automation/risk/pairwise.js'

const parameters = [
  { name: 'a', values: [1, '1', null] },
  { name: 'b', values: [true, false] },
  { name: 'c', values: ['x', 'y'] },
]
const run = (extra: object = {}) => pairwise(parseModel({ schema: 1, parameters, ...extra }))

test('covers every pair deterministically and preserves scalar types', () => {
  const result = run()
  assert.equal(result.complete, true)
  assert.equal(result.pairs.covered, result.pairs.total)
  assert.deepEqual(result, run())
  const values = new Set(result.cases.map((item) => item.values.a))
  assert.deepEqual(values, new Set([1, '1', null]))
})

test('lists a pair made impossible by constraints', () => {
  const constraints = [
    { if: { a: 1 }, not: { c: 'x' }, reason: 'r' },
    { if: { b: true }, not: { c: 'y' }, reason: 'r' },
  ]
  const result = run({ constraints })
  assert.ok(result.infeasible.some((pair) => pair.a === 1 && pair.b === true))
  assert.equal(result.complete, true)
})

test('keeps critical combinations first and rejects a forbidden one', () => {
  const values = { a: null, b: false, c: 'y' }
  const critical = [{ values, reason: 'three factor rule' }]
  assert.deepEqual(run({ critical }).cases[0], { values, critical: 'three factor rule' })
  const constraints = [{ if: { b: false }, not: { c: 'y' }, reason: 'r' }]
  assert.throws(() => run({ critical, constraints }), /violates a constraint/u)
})

test('reports uncovered pairs when maxCases is too small', () => {
  const result = run({ maxCases: 2 })
  assert.equal(result.complete, false)
  assert.equal(result.cases.length, 2)
  assert.equal(result.uncovered.length, result.pairs.uncovered)
  assert.ok(result.pairs.uncovered > 0)
})

test('says unresolved instead of impossible when the search limit is exhausted', () => {
  const result = pairwise(parseModel({ schema: 1, parameters }), { perPair: 1, total: 100 })
  assert.equal(result.complete, false)
  assert.equal(result.infeasible.length, 0)
  assert.ok(result.unresolved.length > 0)
})

test('rejects invalid models', () => {
  assert.throws(() => run({ extra: 1 }), /unknown field: extra/u)
  assert.throws(() => run({ parameters: [parameters[0]] }), /at least 2/u)
  const many = { name: 'n', values: Array.from({ length: 21 }, (_, index) => index) }
  assert.throws(() => run({ parameters: [many, parameters[1]] }), /up to 20/u)
  const constraints = [{ if: { a: 2 }, not: { b: true }, reason: 'r' }]
  assert.throws(() => run({ constraints }), /unknown value of a/u)
})

const smallModel = fc
  .array(fc.integer({ min: 1, max: 3 }), { minLength: 2, maxLength: 4 })
  .chain((sizes) => {
    const choice = fc
      .nat(sizes.length - 1)
      .chain((index) => fc.tuple(fc.constant(index), fc.nat((sizes[index] ?? 1) - 1)))
    const rule = fc.uniqueArray(choice, { minLength: 2, maxLength: 2, selector: ([at]) => at })
    return fc.tuple(fc.constant(sizes), fc.array(rule, { maxLength: 6 }))
  })

function everyRow(sizes: number[]): number[][] {
  return sizes.reduce<number[][]>(
    (rows, size) => rows.flatMap((row) => Array.from({ length: size }, (_, v) => [...row, v])),
    [[]],
  )
}

test('matches exhaustive enumeration on small constrained models', () => {
  fc.assert(
    fc.property(smallModel, ([sizes, rules]) => {
      const names = sizes.map((_, index) => 'p' + index)
      const result = pairwise(
        parseModel({
          schema: 1,
          parameters: sizes.map((size, index) => ({
            name: names[index],
            values: Array.from({ length: size }, (_, value) => value),
          })),
          constraints: rules.map(([first, second]) => ({
            if: { ['p' + first?.[0]]: first?.[1] },
            not: { ['p' + second?.[0]]: second?.[1] },
            reason: 'r',
          })),
        }),
      )
      const valid = everyRow(sizes).filter(
        (row) => !rules.some((rule) => rule.every(([at, value]) => row[at] === value)),
      )
      const pairsOf = (rows: number[][]) =>
        new Set(
          rows.flatMap((row) =>
            row.flatMap((x, a) => row.slice(a + 1).map((y, b) => `${a}=${x},${a + 1 + b}=${y}`)),
          ),
        )
      const produced = result.cases.map((item) => names.map((name) => Number(item.values[name])))
      const allowed = new Set(valid.map(String))
      assert.ok(produced.every((row) => allowed.has(String(row))))
      assert.deepEqual(pairsOf(produced), pairsOf(valid))
      assert.equal(result.complete, true)
    }),
    { numRuns: 150, seed: 7 },
  )
})
