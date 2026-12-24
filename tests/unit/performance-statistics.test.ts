import assert from 'node:assert/strict'
import test from 'node:test'

import { armOrder } from '../../src/modules/performance/api/compare.js'
import { perRequest, totalQueries } from '../../src/modules/performance/api/diagnose.js'
import {
  chooseMeasure,
  stabilityOf,
  summarizePairs,
} from '../../src/modules/performance/api/statistics.js'
import { gainPercent, median } from '../../src/modules/performance/shared/statistics.js'
import { pairs, round } from '../support/performance-fixtures.js'

test('median, gain and pair summary', () => {
  assert.equal(median([3, 1, 2]), 2)
  assert.equal(median([4, 1, 2, 3]), 2.5)
  assert.throws(() => median([]))
  assert.equal(gainPercent(500, 200), 60)
  assert.throws(() => gainPercent(0, 1))
  const summary = summarizePairs(
    pairs([
      [500, 200],
      [400, 200],
      [100, 120],
    ]),
    'p99',
  )
  assert.equal(summary.original_ms, 400)
  assert.equal(summary.ganho_percentual, 50)
  assert.equal(summary.ganho_ms, 200)
  assert.equal(summary.pares_favoraveis, 2)
})

test('p99 needs one thousand responses in every round', () => {
  assert.equal(chooseMeasure([round(100), round(100)]), 'p99')
  assert.equal(chooseMeasure([round(100), round(100, { respostas: 999 })]), 'p95')
})

test('stability compares two arms of the same version', () => {
  const stable = stabilityOf([round(100), round(104)], [round(101), round(105)], 'p99', 5)
  assert.equal(stable.estavel, true)
  const unstable = stabilityOf([round(100), round(101)], [round(130), round(131)], 'p99', 5)
  assert.equal(unstable.estavel, false)
  assert.deepEqual([0, 1, 2].map(armOrder), [
    ['a', 'b'],
    ['b', 'a'],
    ['a', 'b'],
  ])
})

test('counters become per request figures', () => {
  const list = perRequest(
    [
      { query: 'select 1', calls: 10, total_ms: 20, rows: 1000 },
      { query: 'select 2', calls: 1000, total_ms: 50, rows: 1000 },
    ],
    10,
  )
  assert.equal(list[1]!.chamadas_por_requisicao, 100)
  assert.equal(list[0]!.linhas_por_requisicao, 100)
  assert.equal(totalQueries(list), 101)
})

test('a third round per arm drops a single spike of the machine', () => {
  const at = (...times: number[]) => times.map((time) => round(time))
  const spiked = stabilityOf(at(174, 170), at(162, 1267), 'p99')
  assert.equal(spiked.estavel, false)
  const extra = stabilityOf(at(174, 170, 168), at(162, 1267, 171), 'p99')
  assert.equal(extra.estavel, true)
  const noisy = stabilityOf(at(174, 170, 168), at(900, 1267, 171), 'p99')
  assert.equal(noisy.estavel, false)
})
