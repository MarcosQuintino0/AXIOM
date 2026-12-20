import assert from 'node:assert/strict'
import test from 'node:test'

import { assessGoal } from '../../scripts/observatory/goals/assessment.js'
import type { GoalCount, GoalDefinition } from '../../scripts/observatory/goals/types.js'

const source = { label: 'Reviewed synthetic cohort', path: 'evals/results/example.md' }
const current: GoalCount = {
  numerator: 9,
  denominator: 10,
  date: '2026-01-01',
  unit: 'cases',
  label: 'Revision tested',
  scope: 'Same protocol, cohort and opportunity',
  source,
}
const base: GoalDefinition = {
  id: 'sample',
  label: 'Synthetic metric',
  description: 'A synthetic metric for assessment rules',
  formula: 'Confirmed / planned',
  target: { direction: 'at-least', percent: 90, authority: 'proposed', minimumSample: 10 },
  blockers: [],
  sources: [source],
  evidence: { current, qualification: 'complete' },
}

test('uses exact fractions at the threshold, even when display rounding would meet it', () => {
  assert.equal(assessGoal(base, () => true).status, 'met')
  const near = { ...current, numerator: 2708, denominator: 3009 }
  const rounded = assessGoal(
    { ...base, evidence: { current: near, qualification: 'complete' } },
    () => true,
  )
  assert.equal(rounded.observation?.percent.toFixed(2), '90.00')
  assert.equal(rounded.status, 'missed')
  const fraction = assessGoal(
    {
      ...base,
      target: {
        direction: 'at-least',
        percent: (22 / 24) * 100,
        authority: 'frozen',
        minimumSample: 24,
        fraction: { numerator: 22, denominator: 24 },
      },
      evidence: {
        current: { ...current, numerator: 22, denominator: 24 },
        qualification: 'complete',
      },
    },
    () => true,
  )
  assert.equal(fraction.status, 'met')
})

test('applies upper bounds and retains zero observations separately from absent denominators', () => {
  const target = { ...base.target, direction: 'at-most' as const, percent: 1 }
  const evaluate = (numerator: number, denominator: number) =>
    assessGoal(
      {
        ...base,
        target,
        evidence: { current: { ...current, numerator, denominator }, qualification: 'complete' },
      },
      () => true,
    )
  assert.equal(evaluate(1, 100).status, 'met')
  assert.equal(evaluate(2, 100).status, 'missed')
  assert.equal(evaluate(0, 100).observation?.percent, 0)
  assert.equal(evaluate(0, 0).observation, null)
  assert.equal(evaluate(0, 0).status, 'unmeasured')
})

test('blocks partially observed exposures and keeps a scoped sample even when it meets the threshold', () => {
  const pending = assessGoal(
    {
      ...base,
      evidence: { current: { ...current, plannedDenominator: 12 }, qualification: 'complete' },
    },
    () => true,
  )
  assert.equal(pending.status, 'blocked')
  assert.equal(pending.thresholdResult, null)
  assert.equal(pending.observation?.plannedDenominator, 12)
  const undersized = assessGoal(
    {
      ...base,
      target: { ...base.target, minimumSample: 11 },
    },
    () => true,
  )
  assert.equal(undersized.status, 'insufficient')
  assert.equal(undersized.thresholdResult, 'met')
  const scoped = assessGoal({ ...base, evidence: { current, qualification: 'scoped' } }, () => true)
  assert.equal(scoped.status, 'insufficient')
  assert.equal(scoped.thresholdResult, 'met')
})

test('rejects impossible and negative counts and a planned exposure smaller than the observations', () => {
  for (const invalid of [
    { numerator: 11 },
    { numerator: -1 },
    { denominator: -1 },
    { numerator: 0.5 },
    { denominator: Number.MAX_SAFE_INTEGER + 1 },
    { plannedDenominator: 9 },
  ]) {
    assert.throws(
      () =>
        assessGoal(
          {
            ...base,
            evidence: { current: { ...current, ...invalid }, qualification: 'complete' },
          },
          () => true,
        ),
      /Invalid goal observation/,
    )
  }
})

test('allows explicit comparable pairs and suppresses deltas across conditions, units, or missing observations', () => {
  const compare = (change: Partial<GoalCount>, available = true) =>
    assessGoal(
      {
        ...base,
        evidence: {
          current,
          qualification: 'complete',
          pair: {
            previous: { ...current, numerator: 7, label: 'Reference', ...change },
            note: 'Same candidates under review',
          },
        },
      },
      (candidate) => candidate === source || available,
    ).comparison
  assert.equal(compare({})?.deltaPoints, 20)
  assert.equal(compare({ numerator: 5, denominator: 5 })?.deltaPoints, -10)
  assert.equal(compare({ scope: 'Other model or population' }), null)
  assert.equal(compare({ unit: 'families' }), null)
  assert.equal(compare({ label: current.label }), null)
  assert.equal(compare({ plannedDenominator: 12 }), null)
  assert.equal(compare({ source: { ...source } }, false), null)
})
