import assert from 'node:assert/strict'
import { join } from 'node:path'
import { test } from 'node:test'

import { save } from '../../src/core/persistence/json.js'
import { digest } from '../../src/core/shared/hash.js'
import { readEvidenceTrace } from '../../src/modules/evidence-trace/index.js'
import { confirmed } from '../../src/modules/lifecycle/evidence.js'
import { cost } from '../../src/modules/metrics.js'
import { release } from '../../src/modules/release.js'
import { review } from '../../src/modules/review.js'
import { suite } from '../../src/modules/suite.js'
import { present } from '../support/fixtures.js'
import { fixedProject, releaseInput } from '../support/lifecycle-recheck.js'

test('when the host withdraws a receipt, consumers agree the finding needs review', async (t) => {
  const { ctx } = await fixedProject(t)
  const target = { session: ctx.state.id, finding: 'F1', reportHash: present(ctx.state.reportHash) }
  const verification = { session: 'other', control: 'E1', source: 'E2' }
  const runs = ['E1', 'E2'].map((id) => ({
    id,
    planHash: digest(id + 'p'),
    resultHash: digest(id + 'r'),
  }))
  const linked = {
    ...ctx,
    reviewEvidence: {
      reviewSession: () => ({
        ...verification,
        target,
        verdict: 'confirmed' as const,
        sealedAt: new Date(Date.parse(present(ctx.state.closed)) + 1).toISOString(),
        runs,
      }),
    },
  }
  review(linked, {
    finding: 'F1',
    verdict: 'confirmed',
    reviewer: 'separate reviewer',
    reason: 'observed again',
    reproduction: 'independent observation',
    verification,
  })
  assert.equal(confirmed(linked, 'F1').decision.verdict, 'confirmed')
  assert.throws(() => confirmed(ctx, 'F1'), /host/)
  assert.deepEqual((await suite(ctx)).accounting.ineligible, ['F1'])
  await assert.rejects(suite(ctx, { findings: ['F1'] }), /indisponível/)
  assert.throws(() => release(ctx, releaseInput()), /host/)
  assert.equal(release(ctx).outstanding[0]?.status, 'aguarda revisão')
  assert.equal(cost(ctx).pending, 1)
  save(join(ctx.root, 'mission.json'), ctx.mission)
  save(join(ctx.dir, 'state.json'), {
    ...ctx.state,
    missionHash: digest(JSON.stringify(ctx.mission)),
  })
  const steps = readEvidenceTrace(ctx.root, 'F1').decisions
  const last = steps.findLast((row) => row.stage === 'review')
  assert.equal(last?.facts.verdict, 'inconclusive', JSON.stringify(steps.map((row) => row.issues)))
  assert.deepEqual(last?.issues, ['review-verification-unavailable'])
})
