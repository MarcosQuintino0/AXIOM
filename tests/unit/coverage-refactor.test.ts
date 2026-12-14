import assert from 'node:assert/strict'
import test from 'node:test'

import { coverageMap, critic } from '../../src/modules/coverage.js'
import { present, runFixture } from '../support/fixtures.js'

const mission = { authorized: true, environment: 'lab' }
const source = 'billing.md'
const rule = { statement: 'The fee occurs once', source, priority: 'high' }
const hypothesis = {
  statement: 'The fee is duplicated after a retry',
  alternative: 'A second invoice was created',
  discriminator: 'Count fees for the same invoice',
  rules: ['C1'],
}

test('a batch resolves earlier entries but commits nothing if its last decision is invalid', () => {
  const context = runFixture({ mission })
  const changes = { rules: [rule], hypotheses: [hypothesis] }
  assert.throws(
    () =>
      coverageMap(context, {
        ...changes,
        decisions: [{ subject: 'Q1', action: 'approve', reason: 'Reviewed' }],
      }),
    /Aprovação exige uma regra/,
  )
  assert.equal(context.state.coverage, undefined)

  const updated = coverageMap(context, {
    ...changes,
    decisions: [{ subject: 'C1', action: 'approve', reason: 'Reviewed' }],
  })
  assert.ok('added' in updated)
  assert.deepEqual(updated.added, {
    rules: ['C1'],
    hypotheses: ['Q1'],
    links: [],
    decisions: ['D1'],
  })
  assert.equal(updated.counts.approved, 1)
  assert.equal(updated.counts.planned, 1)
  assert.equal(updated.counts.verified, 0)

  const before = structuredClone(context.state.coverage)
  assert.throws(
    () =>
      coverageMap(context, {
        rules: [rule],
        links: [{ hypothesis: 'Q1', rule: 'C1', run: 'E2' }],
      }),
    /Experimento ausente/,
  )
  assert.deepEqual(context.state.coverage, before)
})

test('compact reviews retain the full priority order and explanations in the ledger', () => {
  const context = runFixture({ mission: { ...mission, output: 'compact' } })
  coverageMap(context, {
    rules: Array.from({ length: 6 }, (_, index) => ({ ...rule, statement: 'Rule ' + index })),
    decisions: [
      { subject: 'C2', action: 'defer', reason: 'Needs documentation' },
      { subject: 'C5', action: 'prioritize', reason: 'User impact' },
    ],
  })
  const review = critic(context)
  const stored = present(context.state.coverage?.reviews[0])
  assert.equal(review.remainingGaps, 4)
  assert.deepEqual(review.totals, { 'unapproved-rule': 6, 'unplanned-rule': 6 })
  assert.equal(review.next?.subject, 'C5')
  assert.equal(review.next?.decision, 'D2')
  assert.deepEqual(
    review.priorities.map(({ subject }) => subject),
    ['C5', 'C5', 'C1', 'C3', 'C4', 'C6', 'C1', 'C3'],
  )
  assert.ok(!('next' in present(review.priorities[0])))
  assert.deepEqual(stored.priorities[0], review.next)
  assert.equal(stored.throughDecision, 'D2')
  assert.equal(stored.throughRun, null)
  assert.equal(stored.counts.reviews, 0)
  assert.equal(critic(context).counts.reviews, 1)
})

test('automatic reviews keep empty-map gaps in the ledger without recommending them', () => {
  const context = runFixture({ mission })
  const automatic = critic(context, { automatic: true })
  assert.equal(automatic.next, null)
  assert.deepEqual(automatic.totals, { 'no-rules': 1 })
  assert.equal(critic(context).next?.kind, 'no-rules')
  context.state.closed = new Date().toISOString()
  assert.equal(critic(context).next, null)
})
