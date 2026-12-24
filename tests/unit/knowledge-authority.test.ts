import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'

import { refutationsOf } from '../../src/context/knowledge/authority.js'
import {
  ingestKnowledge,
  type KnowledgeDecision,
  type KnowledgeItem,
  type KnowledgeRecord,
  type KnowledgeScope,
  type KnowledgeView,
  readKnowledge,
} from '../../src/context/knowledge/index.js'
import { type PlanEvent, previewPlan, recordPlan } from '../../src/context/knowledge/plans.js'
import { ruleStatus } from '../../src/context/knowledge/tickets.js'
import { digest } from '../../src/core/shared/hash.js'
import { taskContext } from '../../src/modules/knowledge/task.js'
import { knowledgeAuthority } from '../../src/modules/product-map/evidence/knowledge.js'
import { present } from '../support/fixtures.js'

const scope: KnowledgeScope = {
  organization: 'north',
  product: 'orders',
  version: '2.1',
  blind: false,
  asOf: '2026-01-05',
  sources: ['rules', 'summaries', 'decisions', 'audits'],
}
const today = new Date('2026-01-05T10:00:00.000Z')
const key = 'refund.window'
const query = { text: 'refund' }
const rule: KnowledgeItem = {
  id: 'fee',
  source: 'rules',
  kind: 'rule',
  origin: 'rules.md',
  line: 1,
  version: scope.version,
  text: 'Refund window is thirty days',
  claim: { key, value: 'thirty days' },
}
const summary: KnowledgeItem = {
  id: 'overview',
  source: 'summaries',
  kind: 'document',
  origin: 'overview.md',
  line: 1,
  version: scope.version,
  text: 'Quarterly overview',
  derivedFrom: [rule.id],
}

type Verdict = 'confirmed' | 'refuted'

function find(view: KnowledgeView, id: string): KnowledgeRecord {
  return present(view.items.find((item) => item.id === id))
}

/** Cite the complete ancestor graph, exactly as the store requires. */
function decide(view: KnowledgeView, id: string, verdict: Verdict, targets: string[]) {
  const cited = new Set(targets)
  for (const parent of cited)
    for (const ancestor of find(view, parent).derivedFrom ?? []) cited.add(ancestor)
  const { organization, product, asOf, version } = scope
  const decision: KnowledgeDecision = {
    id,
    source: verdict === 'confirmed' ? 'decisions' : 'audits',
    kind: 'decision',
    origin: 'reviews.md',
    line: 1,
    version,
    text: 'Independent assessment',
    derivedFrom: targets,
    validFrom: asOf,
    validTo: verdict === 'confirmed' ? '2026-01-31' : '2026-01-10',
    review: {
      organization,
      product,
      revision: view.revision,
      reviewedOn: asOf,
      author: 'operator',
      reviewer: 'auditor',
      verdict,
      reason: 'Private audit rationale',
      references: [...cited].map((parent) => ({ id: parent, digest: find(view, parent).digest })),
    },
  }
  return decision
}

function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'authority '))
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 3 }))
  const save = (...items: KnowledgeItem[]) => ingestKnowledge(root, scope, { items })
  const initial = save(rule, summary)
  const confirmed = save(decide(initial, 'yes', 'confirmed', [rule.id]))
  return { root, save, confirmed }
}

function mapped(view: KnowledgeView) {
  const { organization, product, version } = scope
  const delivery = { organization, product, version, environment: 'lab', profile: 'synthetic' }
  const ref = { item: rule.id, decision: 'yes', digest: find(view, rule.id).digest }
  return knowledgeAuthority(view, { ...delivery, components: {} }, ref, rule.text)?.authority
}

function handoff(view: KnowledgeView): PlanEvent {
  return {
    deliveryHash: digest('delivery'),
    session: 'sessions/producer',
    missionHash: digest('mission'),
    criterion: 'CR-1',
    revision: 'r1',
    item: rule.id,
    decision: 'yes',
    ruleDigest: find(view, rule.id).digest,
    decisionDigest: find(view, 'yes').digest,
    knowledgeRevision: view.revision,
    actor: 'operator',
    risk: 'R1',
    riskDigest: digest('risk'),
  }
}

const direct = (...decisions: string[]) => ({
  kind: 'direct-refutation',
  rule: rule.id,
  count: decisions.length,
  decisions,
})

function assertBlocked(root: string, view: KnowledgeView, ...decisions: string[]) {
  const status = ruleStatus(view, key)
  assert.equal(status.state, 'disputed')
  assert.equal(status.current, undefined)
  assert.deepEqual(status.refuted, [rule.id])
  assert.equal(mapped(view), 'conflict')
  assert.throws(() => previewPlan(root, scope, handoff(view), today), /disputed/)
  const context = taskContext(view, 'plan', query)
  assert.deepEqual(context.alerts, [direct(...decisions)])
  assert.equal(context.nextAction, 'review-refutation')
}

function assertApproved(view: KnowledgeView) {
  assert.equal(ruleStatus(view, key).current?.id, rule.id)
  assert.deepEqual(ruleStatus(view, key).refuted, [])
  assert.equal(mapped(view), 'approved')
}

test('a direct refutation blocks every consumer in any identity or publication order', (t) => {
  for (const id of ['a-no', 'z-no']) {
    const { root, save, confirmed } = fixture(t)
    assertBlocked(root, save(decide(confirmed, id, 'refuted', [rule.id])), id)
    const later = fixture(t)
    const refuted = later.save(decide(later.confirmed, id, 'refuted', [rule.id]))
    const again = later.save(decide(refuted, 'yes', 'confirmed', [rule.id]))
    assert.ok(again.revision > refuted.revision)
    assertBlocked(later.root, again, id)
  }
})

test('refuting only a derived summary cautions about its rule without revoking it', (t) => {
  const { root, save, confirmed } = fixture(t)
  const view = save(decide(confirmed, 'no', 'refuted', [summary.id]))
  assertApproved(view)
  const event = handoff(view)
  const token = previewPlan(root, scope, event, today)
  assert.ok(recordPlan(root, scope, event, { token, now: today }).receipt)
  const context = taskContext(view, 'plan', { ...query, mode: 'lexical' })
  assert.deepEqual(
    context.hits.map(({ id }) => id),
    [rule.id],
  )
  assert.deepEqual(context.alerts, [
    { kind: 'indirect-refutation', rule: rule.id, count: 1, decisions: ['no'] },
  ])
  assert.equal(context.nextAction, 'design-scenarios')
})

test('direct and indirect refutations of one rule stay separate and bounded', (t) => {
  const { save, confirmed } = fixture(t)
  const against = (id: string, target: string) => decide(confirmed, id, 'refuted', [target])
  const many = [1, 2, 3, 4, 5, 6].map((index) => against('no-' + index, rule.id))
  const context = taskContext(save(...many, against('other', summary.id)), 'investigate', query)
  const [first, second, ...rest] = present(context.alerts)
  assert.deepEqual([first?.kind, first?.count], ['direct-refutation', 6])
  assert.equal(first?.decisions.length, 5)
  assert.deepEqual([second?.kind, second?.decisions], ['indirect-refutation', ['other']])
  assert.deepEqual(rest, [])
})

test('a mixed target or a refuted confirmation still blocks the rule', (t) => {
  const mixed = fixture(t)
  const both = decide(mixed.confirmed, 'no', 'refuted', [summary.id, rule.id])
  assertBlocked(mixed.root, mixed.save(both), 'no')
  const chained = fixture(t)
  const overturned = decide(chained.confirmed, 'no', 'refuted', ['yes'])
  assertBlocked(chained.root, chained.save(overturned), 'no')
})

test('confirming a derived summary neither confirms its rule nor offsets a refutation', (t) => {
  const { save, confirmed } = fixture(t)
  const view = save(decide(confirmed, 'yes', 'confirmed', [summary.id]))
  assert.equal(ruleStatus(view, key).state, 'observed')
  assert.equal(mapped(view), 'candidate')
  const refuted = save(decide(view, 'no', 'refuted', [rule.id]))
  assert.equal(ruleStatus(refuted, key).state, 'disputed')
  assert.notEqual(mapped(refuted), 'approved')
})

test('the refutation is signaled when limit, budget or lexical mode omits its review', (t) => {
  const { save, confirmed } = fixture(t)
  const view = save(decide(confirmed, 'no', 'refuted', [rule.id]))
  const limited = taskContext(view, 'plan', { ...query, limit: 1 })
  const budget = taskContext(view, 'plan', { ...query, maxChars: limited.usedChars })
  const lexical = taskContext(view, 'plan', { ...query, mode: 'lexical' })
  assert.ok(limited.omitted.limit > 0)
  assert.ok(budget.omitted.budget > 0)
  for (const context of [limited, budget, lexical]) {
    assert.deepEqual(
      context.hits.map(({ id }) => id),
      [rule.id],
    )
    assert.deepEqual(context.alerts, [direct('no')])
    assert.equal(context.nextAction, 'review-refutation')
    assert.doesNotMatch(JSON.stringify(context), /rationale|assessment|auditor/)
  }
  const empty = taskContext(view, 'plan', { ...query, maxChars: 1 })
  assert.equal(empty.nextAction, 'no-context')
  assert.equal('alerts' in empty, false)
})

test('a claim conflict keeps priority while the direct refutation stays visible', (t) => {
  const { save, confirmed } = fixture(t)
  save(decide(confirmed, 'no', 'refuted', [rule.id]))
  const rival = { ...rule, id: 'rival', line: 2, claim: { key, value: 'sixty days' } }
  const view = save(rule, rival)
  assert.equal(ruleStatus(view, key).state, 'disputed')
  assert.equal(mapped(view), 'conflict')
  const context = taskContext(view, 'plan', query)
  assert.equal(context.nextAction, 'resolve-conflict')
  assert.deepEqual(context.alerts, [direct('no')])
})

test('expired, stale, revoked or ungranted refutations neither block nor leak', (t) => {
  const { root, save, confirmed } = fixture(t)
  assert.equal('alerts' in taskContext(confirmed, 'plan', query), false)
  save(decide(confirmed, 'no', 'refuted', [rule.id]))
  const expired = readKnowledge(root, { ...scope, asOf: '2026-01-11' })
  const sources = scope.sources.filter((source) => source !== 'audits')
  const ungranted = readKnowledge(root, { ...scope, sources })
  const stale = ingestKnowledge(root, scope, { items: [], unavailable: ['audits'] })
  const revoked = ingestKnowledge(root, scope, { items: [], revoked: ['audits'] })
  assert.equal(find(stale, 'no').stale, true)
  for (const view of [expired, ungranted, stale, revoked]) {
    assertApproved(view)
    const context = taskContext(view, 'plan', query)
    assert.equal('alerts' in context, false)
    assert.doesNotMatch(JSON.stringify(context), /refuted|"no"/)
  }
})

test('an assembled view ignores foreign refutations and fails closed on ambiguous targets', (t) => {
  const { save, confirmed } = fixture(t)
  const view = save(decide(confirmed, 'no', 'refuted', [summary.id]))
  const negative = find(view, 'no')
  const review = present(negative.review)
  const { derivedFrom: _targets, ...legacy } = negative
  const lookup = (item: KnowledgeRecord) => {
    const items = [...view.items.filter(({ id }) => id !== item.id), item]
    return refutationsOf({ ...view, items })(find(view, rule.id))
  }
  const altered = review.references.map(({ id }) => ({ id, digest: digest('altered') }))
  for (const item of [
    { ...negative, version: '9' },
    { ...negative, validTo: '2026-01-04' },
    { ...negative, validFrom: '2026-01-06' },
    { ...negative, stale: true },
    { ...negative, review: { ...review, product: 'other' } },
    { ...negative, review: { ...review, organization: 'south' } },
    { ...negative, review: { ...review, references: altered } },
  ])
    assert.deepEqual(lookup(item), { direct: [], indirect: [] })
  assert.deepEqual(lookup(negative), { direct: [], indirect: ['no'] })
  for (const item of [legacy, { ...negative, derivedFrom: ['absent'] }])
    assert.deepEqual(lookup(item), { direct: ['no'], indirect: [] })
})

test('a refutation landing after the preview blocks the recording transaction', (t) => {
  const { root, save, confirmed } = fixture(t)
  const event = handoff(confirmed)
  const token = previewPlan(root, scope, event, today)
  const refuted = save(decide(confirmed, 'no', 'refuted', [rule.id]))
  const record = (candidate: PlanEvent) => recordPlan(root, scope, candidate, { token, now: today })
  assert.throws(() => record(event), /revision changed/)
  assert.throws(() => record(handoff(refuted)), /disputed/)
  const indirect = save(decide(refuted, 'no', 'refuted', [summary.id]))
  const renewed = handoff(indirect)
  assert.throws(() => record(renewed), /Preview again/)
  const fresh = previewPlan(root, scope, renewed, today)
  assert.ok(recordPlan(root, scope, renewed, { token: fresh, now: today }).receipt)
})
