import assert from 'node:assert/strict'
import test from 'node:test'

import { analyzeRuns, type Verdict } from '../../scripts/stability/analysis.js'

test('stability requires consistent test presence and a pass on every attempt', () => {
  const first = new Map<string, Verdict>([
    ['a', 'failed'],
    ['b', 'passed'],
    ['c', 'disabled'],
    ['d', 'passed'],
  ])
  const last = new Map<string, Verdict>([
    ['a', 'passed'],
    ['c', 'disabled'],
    ['d', 'passed'],
  ])
  const report = analyzeRuns([first, last])
  assert.equal(report.passed, false)
  assert.equal(report.tests, 4)
  assert.deepEqual(
    report.problems.map((item) => item.test),
    ['a', 'b', 'c'],
  )
  assert.equal(report.problems[0]?.intermittent, true)
  assert.deepEqual(report.problems[1]?.outcomes, ['passed', 'missing'])
  assert.equal(report.problems[2]?.intermittent, false)
  assert.throws(() => analyzeRuns([first, new Map()]))
  assert.throws(() => analyzeRuns([first]))
  assert.equal(analyzeRuns([new Map([['a', 'passed']]), new Map([['a', 'passed']])]).passed, true)
})
