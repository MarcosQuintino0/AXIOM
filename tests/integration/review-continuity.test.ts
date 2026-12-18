import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'

import {
  findingContinuity,
  planReviewAppend,
  readReviewCheckpoint,
  reviewCheckpointName,
} from '../../src/context/review-continuity.js'
import { save } from '../../src/core/persistence/json.js'
import { digest } from '../../src/core/shared/hash.js'
import {
  exportKnowledge,
  readReviewContinuity,
  readReviewHistory,
  review,
} from '../../src/modules/review.js'
import { runFixture } from '../support/fixtures.js'

const decision = {
  finding: 'F1',
  reviewer: 'Synthetic reviewer',
  reason: 'Synthetic total mismatch',
  reproduction: 'Separate synthetic replay',
  verdict: 'confirmed',
}
const rule = {
  finding: 'F1',
  rule: 'Totals include the synthetic fee',
  applies: 'checkout',
  source: 'synthetic spec',
  version: 'v1',
  expires: '2090-01-01',
}

function setup(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'qa-review-continuity'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const report = join(dir, 'report.json')
  save(report, {
    findings: [
      { id: 'F1', title: 'Synthetic total' },
      { id: 'F2', title: 'Synthetic date' },
    ],
  })
  const reportHash = digest(readFileSync(report))
  const ctx = runFixture({ dir, state: { closed: '2026-01-01T00:00:00.000Z', reportHash } })
  const reviews = join(dir, 'reviews.json')
  const checkpoint = join(dir, reviewCheckpointName)
  return { ctx, dir, reviews, checkpoint }
}

test('restoring only an older reviews.json does not bring back a superseded confirmation', (t) => {
  const { ctx, dir, reviews } = setup(t)
  review(ctx, decision)
  review(ctx, { ...decision, finding: 'F2' })
  const older = readFileSync(reviews)
  assert.equal(exportKnowledge(ctx, rule).version, 'v1')
  review(ctx, { ...decision, verdict: 'refuted' })
  const current = readFileSync(reviews)

  writeFileSync(reviews, older)
  assert.throws(() => exportKnowledge(ctx, rule), /not accepted by its checkpoint/)
  const continuity = readReviewContinuity(dir)
  assert.equal(continuity.status, 'diverged')
  assert.equal(findingContinuity(continuity, 'F1'), 'superseded')
  assert.equal(findingContinuity(continuity, 'F2'), 'current')
  assert.throws(() => review(ctx, { ...decision, finding: 'F2' }), /differs/)
  assert.deepEqual(readFileSync(reviews), older)

  writeFileSync(reviews, current)
  review(ctx, { ...decision, finding: 'F2', verdict: 'inconclusive' })
  assert.equal(readReviewContinuity(dir).status, 'verified')
})

test('benign reformatting of reviews.json keeps the accepted history usable', (t) => {
  const { ctx, dir, reviews } = setup(t)
  review(ctx, decision)
  const [record] = readReviewHistory(reviews)
  assert.ok(record)
  const reversed = Object.fromEntries(Object.entries(record).reverse())
  writeFileSync(reviews, '\uFEFF' + JSON.stringify([reversed], null, 4))
  assert.equal(readReviewContinuity(dir).status, 'verified')
  assert.equal(exportKnowledge(ctx, rule).version, 'v1')
  review(ctx, { ...decision, finding: 'F2' })
  assert.equal(readReviewContinuity(dir).accepted.length, 2)
})

test('a legacy session without checkpoint keeps working and is anchored by the next review', (t) => {
  const { ctx, dir, checkpoint } = setup(t)
  review(ctx, decision)
  rmSync(checkpoint)
  assert.equal(readReviewContinuity(dir).status, 'unanchored')
  assert.equal(exportKnowledge(ctx, rule).version, 'v1')
  review(ctx, { ...decision, finding: 'F2' })
  assert.equal(existsSync(checkpoint), true)
  assert.equal(readReviewContinuity(dir).status, 'verified')
})

test('an interrupted append never credits the unconfirmed verdict and the next review resumes', (t) => {
  const { ctx, dir, reviews, checkpoint } = setup(t)
  review(ctx, { ...decision, verdict: 'refuted' })
  const previous = readReviewHistory(reviews)
  const at = '2026-01-02T00:00:00.000Z'
  const record = { ...decision, at, reportHash: ctx.state.reportHash ?? '' }
  const plan = planReviewAppend(previous, readReviewCheckpoint(dir), record)

  save(checkpoint, plan.intent)
  assert.equal(readReviewContinuity(dir).status, 'verified')
  save(reviews, [...previous, record])
  const pending = readReviewContinuity(dir)
  assert.equal(pending.status, 'pending')
  assert.deepEqual(pending.accepted, [])
  assert.throws(() => exportKnowledge(ctx, rule), /not accepted by its checkpoint/)

  review(ctx, { ...decision, finding: 'F2' })
  const resumed = readReviewContinuity(dir)
  assert.equal(resumed.status, 'verified')
  assert.equal(resumed.accepted.length, 3)
  assert.equal(exportKnowledge(ctx, rule).version, 'v1')
})

test('an unreadable checkpoint blocks appends without touching the history', (t) => {
  const { ctx, dir, reviews, checkpoint } = setup(t)
  review(ctx, decision)
  const before = readFileSync(reviews)
  writeFileSync(checkpoint, '{')
  assert.equal(readReviewContinuity(dir).status, 'invalid')
  assert.throws(() => review(ctx, { ...decision, finding: 'F2' }), /checkpoint is invalid/)
  assert.deepEqual(readFileSync(reviews), before)
})

test('the checkpoint file stores no finding identifiers or review text', (t) => {
  const { ctx, checkpoint } = setup(t)
  review(ctx, { ...decision, issue: 'SYN-1' })
  const text = readFileSync(checkpoint, 'utf8')
  for (const value of ['F1', 'Synthetic', 'SYN-1', 'confirmed'])
    assert.ok(!text.includes(value), value)
  assert.doesNotMatch(text, /\d{4}-\d{2}-\d{2}T/)
})
