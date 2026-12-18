import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'

import { findingContinuity } from '../../src/context/review-continuity.js'
import { save } from '../../src/core/persistence/json.js'
import { digest } from '../../src/core/shared/hash.js'
import {
  exportKnowledge,
  handoff,
  readReviewContinuity,
  readReviewHistory,
  review,
} from '../../src/modules/review.js'
import { runFixture } from '../support/fixtures.js'

const confirmed = {
  finding: 'F1',
  reviewer: 'Synthetic reviewer',
  reason: 'Synthetic total mismatch',
  reproduction: 'Separate synthetic replay',
  verdict: 'confirmed',
  issue: 'SYN-1',
}
const rule = {
  finding: 'F1',
  rule: 'Totals include the synthetic fee',
  applies: 'checkout',
  source: 'synthetic spec',
  version: 'v1',
  expires: '2090-01-01',
}

function sealedSession(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'qa-continuidade-ciclo'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const report = join(dir, 'report.json')
  save(report, { findings: [{ id: 'F1', title: 'Synthetic total' }] })
  const reopen = () =>
    runFixture({
      dir,
      state: { closed: '2026-01-01T00:00:00.000Z', reportHash: digest(readFileSync(report)) },
    })
  return { dir, report, reviews: join(dir, 'reviews.json'), reopen }
}

function confirmAndDraft(ctx: ReturnType<typeof runFixture>) {
  review(ctx, confirmed)
  assert.equal(handoff(ctx, 'F1').title, 'Synthetic total')
  assert.equal(exportKnowledge(ctx, rule).provenance.finding, 'F1')
}

test('restoring an earlier confirmation after refutation does not reauthorize knowledge export', (t) => {
  const { dir, reviews, reopen } = sealedSession(t)
  confirmAndDraft(reopen())
  const confirmedOnly = readFileSync(reviews)

  review(reopen(), { ...confirmed, verdict: 'refuted', reason: 'Synthetic replay matched' })
  assert.throws(() => exportKnowledge(reopen(), rule), /Exige revisão confirmada vigente/)

  assert.deepEqual(
    readReviewHistory(reviews).map((row) => row.verdict),
    ['confirmed', 'refuted'],
  )

  writeFileSync(reviews, confirmedOnly)
  const fresh = reopen()
  assert.throws(() => exportKnowledge(fresh, rule), /not accepted by its checkpoint/)
  assert.equal(findingContinuity(readReviewContinuity(dir), 'F1'), 'superseded')
  assert.deepEqual(readFileSync(reviews), confirmedOnly)
})

test('losing the sealed evidence blocks the draft and the earlier confirmation on a fresh read', (t) => {
  const { dir, report, reviews, reopen } = sealedSession(t)
  const original = reopen()
  confirmAndDraft(original)
  const history = readFileSync(reviews)

  save(report, { findings: [{ id: 'F1', title: 'Synthetic total without evidence' }] })
  for (const action of [
    () => handoff(original, 'F1'),
    () => exportKnowledge(original, rule),
    () => review(original, confirmed),
  ])
    assert.throws(action, /Relato aberto ou alterado/)
  assert.deepEqual(readFileSync(reviews), history)

  assert.throws(() => exportKnowledge(reopen(), rule), /Exige revisão confirmada vigente/)
  const [persisted] = readReviewHistory(reviews)
  assert.equal(persisted?.verdict, 'confirmed')
  assert.equal(persisted?.issue, 'SYN-1')
  assert.notEqual(persisted?.reportHash, reopen().state.reportHash)
  assert.equal(readReviewContinuity(dir).status, 'verified')
})
