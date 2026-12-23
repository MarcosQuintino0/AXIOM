import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  parseFieldPlan,
  planCandidates,
} from '../../src/modules/automation/risk/candidates/index.js'

const quantity = {
  location: 'body',
  name: 'f',
  type: 'integer',
  required: true,
  nullable: false,
  constraints: { minimum: 1, maximum: 10 },
  sources: [{ origin: 'declared', source: 'rules.md' }],
}

const combinations = {
  parameters: ['a', 'b', 'c'].map((name) => ({ name, values: [1, 2] })),
  critical: [{ values: { a: 2, b: 2, c: 2 }, reason: 'three factors' }],
}

function run(extra: object = {}, operation: object = {}) {
  const base = { id: 'op', persistence: { persists: false }, fields: [quantity], ...operation }
  return planCandidates(parseFieldPlan({ schema: 1, operations: [base], ...extra }))
}

test('drops only optional candidates and lists every one', () => {
  const report = run({ maxCases: 9 })
  assert.deepEqual(report.budget.dropped, [
    'op.body.f.falsy.zero',
    'op.body.f.minimum.above',
    'op.body.f.maximum.below',
  ])
  assert.equal(report.budget.used, 9)
  assert.equal(report.complete, false)
  assert.deepEqual(report.budget.blockers, [])
  assert.equal(report.candidates.filter((item) => !item.selected).length, 3)
})

test('never drops mandatory cases and reports the blocker', () => {
  const report = run({ maxCases: 3 }, { combinations })
  assert.equal(report.budget.blockers.length, 1)
  assert.ok(report.candidates.filter((item) => item.mandatory).every((item) => item.selected))
  assert.deepEqual(report.combinations[0]?.cases[0]?.critical, 'three factors')
  assert.equal(report.combinations[0]?.cases.length, 1)
  assert.equal(report.budget.used, 8)
  assert.ok((report.combinations[0]?.uncovered.length ?? 0) > 0)
})

test('spends the remaining budget on pairs and reports the uncovered ones', () => {
  const short = run({ maxCases: 14 }, { combinations })
  assert.equal(short.budget.dropped.length, 0)
  assert.equal(short.combinations[0]?.cases.length, 2)
  assert.equal(short.complete, false)
  const enough = run({ maxCases: 100 }, { combinations })
  assert.equal(enough.complete, true)
  assert.equal(enough.budget.used, 12 + enough.summary.combinationCases)
})

test('keeps infeasible pairs apart from uncovered ones without a budget', () => {
  const constraints = [{ if: { a: 1 }, not: { b: 1 }, reason: 'r' }]
  const report = run({}, { combinations: { ...combinations, constraints } })
  const [first] = report.combinations
  assert.equal(first?.pairs.infeasible, 1)
  assert.equal(first?.uncovered.length, 0)
  assert.equal(report.budget.maxCases, null)
  assert.equal(report.complete, true)
})

test('rejects invalid budgets and models', () => {
  assert.throws(() => run({ maxCases: 0 }), /from 1 to 20000/u)
  assert.throws(() => run({}, { combinations: { parameters: [] } }), /at least 2/u)
  assert.throws(() => run({}, { combinations: { ...combinations, schema: 1 } }), /unknown field/u)
})
