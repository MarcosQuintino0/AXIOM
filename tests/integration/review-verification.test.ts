import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'

import { currentReview } from '../../src/context/review-verification.js'
import type { ReviewSessionAttestation } from '../../src/contracts/review-evidence.js'
import { save } from '../../src/core/persistence/json.js'
import { digest } from '../../src/core/shared/hash.js'
import type { RunContext } from '../../src/core/types.js'
import { readReportPreview } from '../../src/modules/dashboard/sections.js'
import { auditLibrary, recall, remember } from '../../src/modules/library.js'
import { cost } from '../../src/modules/metrics.js'
import {
  exportKnowledge,
  readReviewHistory,
  review,
  reviewAssurance,
} from '../../src/modules/review.js'
import { present, runFixture } from '../support/fixtures.js'

const hash = (label: string) => digest(label)
const closed = '2026-01-01T00:00:00.000Z'
const decision = {
  finding: 'F1',
  reviewer: 'independent human reviewer',
  reason: 'The total ignored the discount',
  reproduction: 'Separate session with own control',
  verdict: 'confirmed',
}
const request = { session: 'S-review', control: 'E1', source: 'E2' }
const rule = {
  finding: 'F1',
  rule: 'Totals apply discounts',
  applies: 'checkout',
  source: 'synthetic spec',
  version: 'v1',
  expires: '2090-01-01',
}

interface Fixture {
  ctx: RunContext
  dir: string
  sessions: Map<string, ReviewSessionAttestation>
  attestation: ReviewSessionAttestation
}

function setup(t: TestContext, withHost = true): Fixture {
  const root = mkdtempSync(join(tmpdir(), 'qa-review-verification'))
  const dir = join(root, '.qa')
  mkdirSync(join(dir, 'E1'), { recursive: true })
  writeFileSync(join(dir, 'E1', 'plan.json'), 'origin-plan')
  writeFileSync(join(dir, 'E1', 'result.json'), 'origin-result')
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const file = join(dir, 'report.json')
  save(file, {
    id: 'S-origin',
    runs: [{ id: 'E1', planHash: hash('origin-plan'), resultHash: hash('origin-result') }],
    findings: [{ id: 'F1', title: 'Discount ignored', run: 'E1', steps: 'Apply a coupon' }],
  })
  const reportHash = digest(readFileSync(file))
  const origin = { id: 'E1', status: 'failed', steps: 2, planHash: hash('origin-plan') }
  const base = runFixture({
    mission: {
      environment: 'lab',
      authorized: true,
      url: 'http://127.0.0.1:3000',
      prompt: 'Review a synthetic calculation',
      mode: 'explore',
    },
    dir,
    state: { id: 'S-origin', closed, reportHash, runs: [origin] },
  })
  const attestation: ReviewSessionAttestation = {
    session: 'S-review',
    control: 'E1',
    source: 'E2',
    verdict: 'confirmed',
    target: { session: 'S-origin', reportHash, finding: 'F1' },
    sealedAt: '2026-01-02T00:00:00.000Z',
    runs: [
      { id: 'E1', planHash: hash('control-plan'), resultHash: hash('control-result') },
      { id: 'E2', planHash: hash('source-plan'), resultHash: hash('source-result') },
    ],
  }
  const sessions = new Map([[attestation.session, attestation]])
  const host = { reviewSession: (id: string) => sessions.get(id) }
  const ctx = withHost ? { ...base, reviewEvidence: host } : base
  return { ctx, dir, sessions, attestation }
}

function withAttestation(fixture: Fixture, change: Partial<ReviewSessionAttestation>) {
  fixture.sessions.set('S-review', { ...fixture.attestation, ...change })
}

test('a legacy plain review stays declarative regardless of what the reviewer claims', (t) => {
  const { ctx } = setup(t)
  const record = review(ctx, decision)
  assert.equal(record.verification, undefined)
  assert.deepEqual(reviewAssurance(ctx, record), { level: 'declarative' })
  assert.equal(exportKnowledge(ctx, rule).version, 'v1')
})

test('a host-attested separate session yields an immutable receipt of identifiers and digests', (t) => {
  const fixture = setup(t)
  const { ctx, dir } = fixture
  const record = review(ctx, { ...decision, verification: request })
  const receipt = present(record.verification)
  assert.equal(receipt.scope, 'host-attested-session')
  assert.equal(receipt.humanIndependence, 'not-verified')
  assert.deepEqual(receipt.control, fixture.attestation.runs[0])
  assert.ok(Object.isFrozen(receipt))
  assert.throws(() => Object.assign(receipt, { session: 'other' }))
  const [stored] = readReviewHistory(join(dir, 'reviews.json'))
  assert.deepEqual(stored?.verification, receipt)
  assert.deepEqual(reviewAssurance(ctx, present(stored)), {
    level: 'verified',
    scope: 'host-attested-session',
    receipt: receipt.receipt,
  })
  assert.equal(exportKnowledge(ctx, rule).version, 'v1')
})

test('requested verification fails closed without saving when host evidence is absent', (t) => {
  const fixture = setup(t, false)
  assert.throws(() => review(fixture.ctx, { ...decision, verification: request }), /host/)
  assert.equal(existsSync(join(fixture.dir, 'reviews.json')), false)
  const unknown = setup(t)
  const missing = { ...request, session: 'S-unknown' }
  assert.throws(() => review(unknown.ctx, { ...decision, verification: missing }), /attestation/)
  assert.throws(() => review(unknown.ctx, { ...decision, verification: null }), /request/)
  const extra = { ...request, note: 'trust me' }
  assert.throws(() => review(unknown.ctx, { ...decision, verification: extra }), /request/)
  assert.equal(existsSync(join(unknown.dir, 'reviews.json')), false)
})

test('verification rejects sessions not linked to the exact finding revision', (t) => {
  const fixture = setup(t)
  const { target } = fixture.attestation
  const cases: [Partial<ReviewSessionAttestation>, RegExp][] = [
    [{ verdict: 'refuted' }, /verdict/],
    [{ target: { ...target, finding: 'F2' } }, /linked/],
    [{ target: { ...target, reportHash: hash('older report') } }, /linked/],
    [{ target: { ...target, session: 'S-other' } }, /linked/],
    [{ sealedAt: '2025-12-31T00:00:00.000Z' }, /stale/],
    [{ sealedAt: '2999-01-01T00:00:00.000Z' }, /stale/],
  ]
  for (const [change, message] of cases) {
    withAttestation(fixture, change)
    assert.throws(() => review(fixture.ctx, { ...decision, verification: request }), message)
  }
  const sameSession = { ...fixture.attestation, session: 'S-origin' }
  fixture.sessions.set('S-origin', sameSession)
  const reused = { ...request, session: 'S-origin' }
  assert.throws(() => review(fixture.ctx, { ...decision, verification: reused }), /separate/)
})

test('verification requires distinct, unambiguous control and source evidence', (t) => {
  const fixture = setup(t)
  const [control, source] = fixture.attestation.runs
  const sameAsControl = { ...present(source), resultHash: present(control).resultHash }
  const originResult = { ...present(source), resultHash: hash('origin-result') }
  const originPlan = { ...present(source), planHash: hash('origin-plan') }
  const conflicting = { ...present(source), resultHash: hash('other') }
  const cases: [ReviewSessionAttestation['runs'], RegExp][] = [
    [[present(control), sameAsControl], /distinct/],
    [[present(control), originResult], /reuses origin/],
    [[present(control), originPlan], /reuses origin/],
    [[present(control), present(source), conflicting], /contradictory/],
    [[present(control)], /missing/],
  ]
  for (const [runs, message] of cases) {
    withAttestation(fixture, { runs })
    assert.throws(() => review(fixture.ctx, { ...decision, verification: request }), message)
  }
  const sameRun = { ...request, source: 'E1' }
  assert.throws(() => review(fixture.ctx, { ...decision, verification: sameRun }), /request/)
})

test('a stored receipt is revalidated before reuse and fails closed on drift or tampering', (t) => {
  const fixture = setup(t)
  const { ctx, dir } = fixture
  const record = review(ctx, { ...decision, verification: request })
  const receipt = present(record.verification)
  const [control, source] = fixture.attestation.runs
  const drifted = { ...present(source), resultHash: hash('drifted') }
  withAttestation(fixture, { runs: [present(control), drifted] })
  assert.throws(() => reviewAssurance(ctx, record), /receipt/)
  assert.throws(() => exportKnowledge(ctx, rule), /receipt/)
  fixture.sessions.set('S-review', fixture.attestation)
  const altered = { ...receipt, sealedAt: '2026-01-03T00:00:00.000Z' }
  const tampered = { ...record, verification: altered }
  assert.throws(() => reviewAssurance(ctx, tampered), /receipt/)
  save(join(dir, 'reviews.json'), [tampered])
  assert.throws(() => exportKnowledge(ctx, rule), /receipt/)
  const stale = { ...record, reportHash: hash('previous report') }
  assert.throws(() => reviewAssurance(ctx, stale), /stale/)
  const withoutHost = { ...ctx, reviewEvidence: { reviewSession: () => undefined } }
  assert.throws(() => reviewAssurance(withoutHost, record), /attestation/)
})

test('an attested refutation cannot become a confirmation by editing the decision', (t) => {
  const fixture = setup(t)
  withAttestation(fixture, { verdict: 'refuted' })
  const receipt = review(fixture.ctx, { ...decision, verdict: 'refuted', verification: request })
  assert.throws(() => reviewAssurance(fixture.ctx, { ...receipt, verdict: 'confirmed' }), /receipt/)
})

test('external readers cannot credit a changed host or swapped run roles', (t) => {
  const fixture = setup(t)
  const { ctx } = fixture
  assert.throws(
    () => review(ctx, { ...decision, verification: { ...request, control: 'E2', source: 'E1' } }),
    /roles/,
  )
  const entry = { ...review(ctx, { ...decision, verification: request }) }
  assert.equal(currentReview(ctx.reviewEvidence, ctx.state, entry), true)
  assert.equal(currentReview(undefined, ctx.state, entry), false)
  assert.equal(
    currentReview(ctx.reviewEvidence, { ...ctx.state, closed: '2999-01-01T00:00:00Z' }, entry),
    false,
  )
  assert.equal(
    currentReview(
      ctx.reviewEvidence,
      { ...ctx.state, runs: [{ planHash: hash('control-plan') }] },
      entry,
    ),
    false,
  )
  assert.equal(currentReview(ctx.reviewEvidence, { ...ctx.state, id: 'other' }, entry), false)
  assert.equal(
    currentReview(ctx.reviewEvidence, ctx.state, { ...entry, verdict: 'refuted' }),
    false,
  )
  fixture.sessions.clear()
  assert.equal(currentReview(ctx.reviewEvidence, ctx.state, entry), false)
})

test('losing an attestation cannot resurrect a previous confirmation in metrics or previews', (t) => {
  const { ctx, sessions } = setup(t)
  review(ctx, decision)
  review(ctx, { ...decision, verification: request })
  assert.equal(cost(ctx).confirmed, 1)
  assert.equal(readReportPreview(ctx).reviews.at(-1)?.verdict, 'confirmed')
  sessions.clear()
  assert.equal(cost(ctx).confirmed, 0)
  assert.equal(cost(ctx).pending, 1)
  assert.equal(readReportPreview(ctx).reviews.at(-1)?.verdict, 'inconclusive')
})

test('a library rule stops being current if the host withdraws its attestation', (t) => {
  const { ctx, dir, attestation, sessions } = setup(t)
  const previous = process.env.QA_MEMORY_DIR
  process.env.QA_MEMORY_DIR = join(dir, 'memory')
  t.after(() => {
    if (previous === undefined) delete process.env.QA_MEMORY_DIR
    else process.env.QA_MEMORY_DIR = previous
  })
  const folder = join(dir, '.qa')
  mkdirSync(folder)
  const file = join(folder, 'report.json')
  save(file, {
    id: ctx.state.id,
    closed: ctx.state.closed,
    runs: [],
    findings: [{ id: 'F1', title: 'Reviewed amount' }],
  })
  const reportHash = digest(readFileSync(file))
  const linked = {
    ...ctx,
    dir: folder,
    state: { ...ctx.state, reportHash },
    mission: { ...ctx.mission, project: 'synthetic-review', version: 'v1' },
  }
  sessions.set(attestation.session, {
    ...attestation,
    target: { ...attestation.target, reportHash },
  })
  review(linked, { ...decision, verification: request })
  const { id } = remember(linked, rule)
  assert.deepEqual(
    recall(linked).map((entry) => entry.id),
    [id],
  )
  sessions.clear()
  assert.deepEqual(recall(linked), [])
  assert.deepEqual(auditLibrary(linked), [{ id, status: 'unavailable' }])
  assert.throws(() => remember(linked, rule), /attestation/)
})
