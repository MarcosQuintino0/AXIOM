import assert from 'node:assert/strict'
import test from 'node:test'

import {
  type PlanEvent,
  previewPlan,
  readPlans,
  recordPlan,
} from '../../src/context/knowledge/plans.js'
import { present } from '../support/fixtures.js'
import {
  approvedTarget,
  handoff,
  planDay,
  planScope,
  recordTogether,
  type WriteOutcome,
} from '../support/plan-concurrency.js'

const bounded = { timeout: 20000 }

function receiptOf(outcome: WriteOutcome | undefined) {
  if (outcome?.status !== 'fulfilled') {
    assert.fail('Expected a receipt: ' + JSON.stringify(outcome))
  }
  return outcome.value
}

function rejectionOf(outcome: WriteOutcome | undefined) {
  if (outcome?.status !== 'rejected') {
    assert.fail('Expected a rejection: ' + JSON.stringify(outcome))
  }
  return outcome.message
}

/** Record again in the test process after every worker closed its connection. */
function recordAgain(root: string, event: PlanEvent) {
  const token = previewPlan(root, planScope, event, planDay)
  return recordPlan(root, planScope, event, { token, now: planDay })
}

test('different handoffs recorded at once both survive reopening', bounded, async (t) => {
  const fixture = approvedTarget(t)
  const { root, target } = fixture
  const first = handoff(target, 'R1', 'Saved total lost after reload')
  const second = handoff(target, 'R2', 'Discount applied twice')
  const [one, two] = await recordTogether(fixture, [
    { event: first, now: planDay },
    { event: second, now: planDay },
  ])
  const [kept, added] = [receiptOf(one), receiptOf(two)]
  assert.notEqual(kept.key, added.key)
  for (const receipt of [kept, added]) assert.equal(receipt.recordedAt, planDay.toISOString())
  assert.deepEqual(readPlans(root, planScope, target), [
    { ...kept, risk: 'R1', riskDigest: first.riskDigest },
    { ...added, risk: 'R2', riskDigest: second.riskDigest },
  ])
  assert.deepEqual(recordAgain(root, first), kept)
  assert.deepEqual(recordAgain(root, second), added)
  assert.equal(readPlans(root, planScope, target).length, 2, 'A replay must not duplicate rows')
})

test('identical concurrent requests return the same original receipt', bounded, async (t) => {
  const fixture = approvedTarget(t)
  const { root, target } = fixture
  const event = handoff(target, 'R1', 'Saved total lost after reload')
  const late = new Date('2026-01-05T11:30:00.000Z')
  const [one, two] = await recordTogether(fixture, [
    { event, now: planDay },
    { event, now: late },
  ])
  const original = receiptOf(one)
  assert.deepEqual(receiptOf(two), original)
  assert.ok([planDay.toISOString(), late.toISOString()].includes(original.recordedAt))
  assert.deepEqual(readPlans(root, planScope, target), [
    { ...original, risk: 'R1', riskDigest: event.riskDigest },
  ])
})

test('conflicting content under one key commits one complete handoff', bounded, async (t) => {
  const fixture = approvedTarget(t)
  const { root, target } = fixture
  const events = [
    handoff(target, 'R1', 'Saved total lost after reload'),
    handoff(target, 'R1', 'Saved total rounded on reload'),
  ]
  const outcomes = await recordTogether(
    fixture,
    events.map((event) => ({ event, now: planDay })),
  )
  const winner = outcomes.findIndex((outcome) => outcome.status === 'fulfilled')
  assert.ok(winner >= 0, JSON.stringify(outcomes))
  const loser = 1 - winner
  const saved = receiptOf(outcomes[winner])
  assert.match(rejectionOf(outcomes[loser]), /Plan conflicts with a recorded handoff/)
  const kept = present(events[winner])
  assert.deepEqual(readPlans(root, planScope, target), [
    { ...saved, risk: 'R1', riskDigest: kept.riskDigest },
  ])
  assert.throws(() => previewPlan(root, planScope, present(events[loser]), planDay), /conflicts/)
  assert.deepEqual(recordAgain(root, kept), saved)
})

test(
  'a competing writer hits SQLITE_BUSY then records its own handoff after rollback',
  bounded,
  async (t) => {
    const fixture = approvedTarget(t)
    const { root, target } = fixture
    const aborted = handoff(target, 'R1', 'Saved total lost after reload')
    const waiting = handoff(target, 'R1', 'Saved total rounded on reload')
    const [holder, follower] = await recordTogether(fixture, [
      { event: aborted, now: planDay, role: 'holder' },
      { event: waiting, now: planDay, role: 'follower' },
    ])
    assert.match(rejectionOf(holder), /source changed/)
    const saved = receiptOf(follower)
    assert.deepEqual(readPlans(root, planScope, target), [
      { ...saved, risk: 'R1', riskDigest: waiting.riskDigest },
    ])
    assert.throws(() => recordAgain(root, aborted), /conflicts/)
  },
)
