import assert from 'node:assert/strict'
import test from 'node:test'

import {
  assessReviewContinuity,
  findingContinuity,
  latestAcceptedReview,
  planReviewAppend,
  type ReviewCheckpoint,
  type ReviewEntry,
} from '../../src/context/review-continuity.js'

interface Verdict extends ReviewEntry {
  verdict: string
  at: string
  reason: string
}

const confirmed: Verdict = { finding: 'F1', verdict: 'confirmed', at: 't1', reason: 'Synthetic A' }
const other: Verdict = { finding: 'F2', verdict: 'confirmed', at: 't2', reason: 'Synthetic B' }
const refuted: Verdict = { finding: 'F1', verdict: 'refuted', at: 't3', reason: 'Synthetic C' }

/** Build the checkpoint that `review` leaves after appending each record in order. */
function acceptedAfter(history: readonly Verdict[]): ReviewCheckpoint | undefined {
  let checkpoint: ReviewCheckpoint | undefined
  history.forEach((record, index) => {
    checkpoint = planReviewAppend(history.slice(0, index), checkpoint, record).accepted
  })
  return checkpoint
}

test('the exact accepted history is verified and survives key order changes', () => {
  const history = [confirmed, other]
  const checkpoint = acceptedAfter(history)
  const reordered = history.map(({ finding, verdict, at, reason }) => ({
    reason,
    at,
    verdict,
    finding,
  }))
  for (const candidate of [history, reordered]) {
    const continuity = assessReviewContinuity(candidate, checkpoint)
    assert.equal(continuity.status, 'verified')
    assert.equal(continuity.accepted.length, 2)
    assert.equal(findingContinuity(continuity, 'F1'), 'current')
  }
})

test('restoring an older history marks the superseded finding and keeps unchanged ones', () => {
  const checkpoint = acceptedAfter([confirmed, other, refuted])
  const continuity = assessReviewContinuity([confirmed, other], checkpoint)
  assert.equal(continuity.status, 'diverged')
  assert.equal(findingContinuity(continuity, 'F1'), 'superseded')
  assert.equal(findingContinuity(continuity, 'F2'), 'current')
  assert.equal(latestAcceptedReview(continuity, 'F1'), undefined)
  assert.equal(latestAcceptedReview(continuity, 'F2'), other)
  assert.equal(continuity.missing, 0)
})

test('a finding absent from a truncated history is reported as superseded, not unreviewed', () => {
  const checkpoint = acceptedAfter([confirmed, other])
  const continuity = assessReviewContinuity([confirmed], checkpoint)
  assert.equal(continuity.missing, 1)
  assert.equal(findingContinuity(continuity, 'F2'), 'superseded')
  assert.equal(findingContinuity(continuity, 'F9'), 'unreviewed')
  assert.equal(findingContinuity(continuity, 'F1'), 'current')
})

test('an in-place edit or an unannounced record is altered and gets no credit', () => {
  const checkpoint = acceptedAfter([confirmed])
  const edited = assessReviewContinuity([{ ...confirmed, reason: 'Edited' }], checkpoint)
  assert.equal(findingContinuity(edited, 'F1'), 'altered')
  assert.deepEqual(edited.accepted, [])
  const extra = assessReviewContinuity([confirmed, other], checkpoint)
  assert.equal(extra.status, 'diverged')
  assert.equal(findingContinuity(extra, 'F2'), 'altered')
  assert.equal(findingContinuity(extra, 'F1'), 'current')
})

test('a written but unconfirmed append is pending and withholds both versions', () => {
  const previous = [confirmed]
  const { intent } = planReviewAppend(previous, acceptedAfter(previous), refuted)
  const beforeWrite = assessReviewContinuity(previous, intent)
  assert.equal(beforeWrite.status, 'verified')
  const afterWrite = assessReviewContinuity([...previous, refuted], intent)
  assert.equal(afterWrite.status, 'pending')
  assert.equal(findingContinuity(afterWrite, 'F1'), 'pending')
  assert.equal(latestAcceptedReview(afterWrite, 'F1'), undefined)
  const resumed = planReviewAppend([...previous, refuted], intent, other).accepted
  assert.equal(assessReviewContinuity([confirmed, refuted, other], resumed).status, 'verified')
})

test('a legacy history without checkpoint stays usable and is adopted on the next append', () => {
  const legacy = assessReviewContinuity([confirmed], undefined)
  assert.equal(legacy.status, 'unanchored')
  assert.equal(findingContinuity(legacy, 'F1'), 'unanchored')
  assert.equal(latestAcceptedReview(legacy, 'F1'), confirmed)
  const { accepted } = planReviewAppend([confirmed], undefined, other)
  assert.equal(assessReviewContinuity([confirmed, other], accepted).status, 'verified')
})

test('an invalid checkpoint credits nothing and blocks appends', () => {
  const valid = acceptedAfter([confirmed])
  const malformed = [
    null,
    { schema: 2 },
    { ...valid, pending: valid?.accepted },
    { schema: 1, accepted: { count: 0, head: 'x', findings: {} } },
  ]
  for (const checkpoint of malformed) {
    const continuity = assessReviewContinuity([confirmed], checkpoint)
    assert.equal(continuity.status, 'invalid')
    assert.deepEqual(continuity.accepted, [])
    assert.equal(findingContinuity(continuity, 'F1'), 'unverifiable')
    assert.throws(() => planReviewAppend([confirmed], checkpoint, other), /checkpoint is invalid/)
  }
})

test('a missing or divergent history is never silently accepted on append', () => {
  const checkpoint = acceptedAfter([confirmed, refuted])
  assert.throws(() => planReviewAppend([], checkpoint, other), /differs/)
  assert.throws(() => planReviewAppend([confirmed], checkpoint, other), /differs/)
})

test('the checkpoint holds only counts, positions and digests', () => {
  const plan = planReviewAppend([confirmed], acceptedAfter([confirmed]), other)
  const text = JSON.stringify(plan)
  for (const value of ['F1', 'F2', 'Synthetic', 'confirmed', 't1']) assert.ok(!text.includes(value))
  const strings = text.match(/"[^"]*"/g) ?? []
  const allowed = new Set(['"schema"', '"accepted"', '"pending"', '"count"', '"head"'])
  for (const key of ['"findings"', '"digest"', '"index"', '"intent"']) allowed.add(key)
  for (const value of strings)
    assert.ok(allowed.has(value) || /^"[a-f0-9]{64}"$/.test(value), value)
})
