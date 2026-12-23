import assert from 'node:assert/strict'
import test from 'node:test'

import {
  medianInterval,
  round,
  summarize,
} from '../../src/modules/automation/maintenance/benchmark/statistics.js'

const sequence = (size: number) => Array.from({ length: size }, (_, index) => index + 1)

/** Exact oracle: largest k with 2 * P(B <= k - 1) <= 0.05, computed with integers. */
function exactRank(size: number) {
  const total = 1n << BigInt(size)
  let binomial = 1n
  let tail = 0n
  let rank = 0
  for (let index = 0; index < size / 2; index += 1) {
    tail += binomial
    if (tail * 40n > total) break
    rank = index + 1
    binomial = (binomial * BigInt(size - index)) / BigInt(index + 1)
  }
  return rank
}

test('summarizes nothing as null', () => {
  assert.equal(summarize([]), null)
})

test('summarizes a single value', () => {
  assert.deepEqual(summarize([7]), { samples: 1, median: 7, p95: 7, min: 7, max: 7 })
})

test('averages the central values of an even sample without reordering the input', () => {
  const values = [40, 10, 30, 20]
  assert.deepEqual(summarize(values), { samples: 4, median: 25, p95: 40, min: 10, max: 40 })
  assert.deepEqual(values, [40, 10, 30, 20])
})

test('takes the central value of an odd sample', () => {
  assert.equal(summarize([9, 1, 100])?.median, 9)
})

test('uses the nearest rank for p95', () => {
  assert.equal(summarize(sequence(19))?.p95, 19)
  assert.equal(summarize(sequence(20))?.p95, 19)
  assert.equal(summarize(sequence(21))?.p95, 20)
  assert.equal(summarize(sequence(100))?.p95, 95)
})

test('gives no interval for fewer than six values', () => {
  assert.equal(medianInterval([]), null)
  assert.equal(medianInterval(sequence(1)), null)
  assert.equal(medianInterval(sequence(5)), null)
})

test('uses the order statistics of the exact binomial coverage', () => {
  assert.deepEqual(medianInterval(sequence(6)), { low: 1, high: 6 })
  assert.deepEqual(medianInterval(sequence(9).reverse()), { low: 2, high: 8 })
  assert.deepEqual(medianInterval(sequence(10)), { low: 2, high: 9 })
  assert.deepEqual(medianInterval(sequence(20)), { low: 6, high: 15 })
  assert.deepEqual(medianInterval(sequence(100)), { low: 40, high: 61 })
})

test('matches an integer oracle up to a thousand values', () => {
  for (const size of [7, 8, 11, 12, 17, 30, 51, 199, 200, 999, 1000]) {
    const rank = exactRank(size)
    assert.deepEqual(medianInterval(sequence(size)), { low: rank, high: size + 1 - rank })
  }
})

test('rounds to three decimals by default and never returns negative zero', () => {
  assert.equal(round(1.23456), 1.235)
  assert.equal(round(-1.23449), -1.234)
  assert.equal(round(12.345, 1), 12.3)
  assert.equal(round(2.6, 0), 3)
  assert.ok(Object.is(round(-0.0001), 0))
  assert.ok(Object.is(round(-0), 0))
})
