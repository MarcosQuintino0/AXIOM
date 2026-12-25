import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'

import { renderKnowledgeMap } from '../../scripts/knowledge-map/index.js'
import {
  hiddenBlockOf,
  refutationsOf,
  supportedReview,
} from '../../src/context/knowledge/authority.js'
import {
  ingestKnowledge,
  type KnowledgeBatch,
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
  sources: ['rules', 'lab', 'notes', 'summaries', 'decisions', 'audits', 'appeals'],
}
const today = new Date('2026-01-05T10:00:00.000Z')
const key = 'refund.window'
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
const observed: KnowledgeItem = {
  id: 'observed',
  source: 'lab',
  kind: 'evidence',
  origin: 'lab.md',
  line: 1,
  version: scope.version,
  text: 'Forty accepted in the synthetic run',
}
const note: KnowledgeItem = { ...observed, id: 'note', source: 'notes', text: 'Setup of the run' }
const summary: KnowledgeItem = {
  ...observed,
  id: 'overview',
  source: 'summaries',
  kind: 'document',
  text: 'Quarterly overview',
  derivedFrom: [rule.id],
}

interface Opinion {
  id: string
  source: string
  verdict: 'confirmed' | 'refuted'
  parents: string[]
  target?: string
}

/** The rule approval that no opinion about the observation may change. */
const approval: Opinion = {
  id: 'yes',
  source: 'decisions',
  verdict: 'confirmed',
  parents: [rule.id],
}
const pair = [observed.id, rule.id]
const rejection: Opinion = {
  id: 'no',
  source: 'audits',
  verdict: 'refuted',
  parents: pair,
  target: observed.id,
}
const agreement: Opinion = { ...rejection, id: 'agree', source: 'appeals', verdict: 'confirmed' }

function untargeted({ target: _target, ...opinion }: Opinion): Opinion {
  return opinion
}

function find(view: KnowledgeView, id: string): KnowledgeRecord {
  return present(view.items.find((item) => item.id === id))
}

/** Cite the complete ancestor graph, exactly as the store requires. */
function decide(view: KnowledgeView, opinion: Opinion): KnowledgeDecision {
  const { id, source, verdict, parents, target } = opinion
  const cited = new Set(parents)
  for (const parent of cited)
    for (const ancestor of find(view, parent).derivedFrom ?? []) cited.add(ancestor)
  return {
    id,
    source,
    kind: 'decision',
    origin: 'reviews.md',
    line: 1,
    version: scope.version,
    text: 'Independent assessment',
    derivedFrom: parents,
    validFrom: scope.asOf,
    validTo: '2026-01-31',
    review: {
      organization: scope.organization,
      product: scope.product,
      revision: view.revision,
      reviewedOn: scope.asOf,
      author: 'operator',
      reviewer: 'auditor',
      verdict,
      reason: 'Private audit rationale',
      references: [...cited].map((parent) => ({ id: parent, digest: find(view, parent).digest })),
      ...(target !== undefined && { target }),
    },
  }
}

function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'review-target '))
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 3 }))
  const apply = (batch: Partial<KnowledgeBatch>) =>
    ingestKnowledge(root, scope, { items: [], ...batch })
  const read = () => readKnowledge(root, scope)
  /** Each opinion replaces its own source, reviewed against the current revision. */
  const publish = (...opinions: Opinion[]) => {
    const view = read()
    return apply({ items: opinions.map((opinion) => decide(view, opinion)) })
  }
  apply({ items: [rule, observed, note, summary] })
  return { root, apply, read, publish }
}

function mapped(view: KnowledgeView, decision = approval.id) {
  const { organization, product, version } = scope
  const delivery = { organization, product, version, environment: 'lab', profile: 'synthetic' }
  const ref = { item: rule.id, decision, digest: find(view, rule.id).digest }
  return knowledgeAuthority(view, { ...delivery, components: {} }, ref, rule.text)?.authority
}

function handoff(view: KnowledgeView, decision = approval.id): PlanEvent {
  return {
    deliveryHash: digest('delivery'),
    session: 'sessions/producer',
    missionHash: digest('mission'),
    criterion: 'CR-1',
    revision: 'r1',
    item: rule.id,
    decision,
    ruleDigest: find(view, rule.id).digest,
    decisionDigest: find(view, decision).digest,
    knowledgeRevision: view.revision,
    actor: 'operator',
    risk: 'R1',
    riskDigest: digest('risk'),
  }
}

const refutations = (view: KnowledgeView, id: string) => refutationsOf(view)(find(view, id))
const hidden = (view: KnowledgeView, id: string) => hiddenBlockOf(view)(find(view, id))
const has = (view: KnowledgeView, id: string) => view.items.some((item) => item.id === id)

function assertApproved(root: string, view: KnowledgeView) {
  assert.equal(ruleStatus(view, key).current?.id, rule.id)
  assert.deepEqual(ruleStatus(view, key).refuted, [])
  assert.equal(mapped(view), 'approved')
  assert.ok(previewPlan(root, scope, handoff(view), today))
}

function assertBlocked(root: string, view: KnowledgeView) {
  assert.equal(ruleStatus(view, key).state, 'disputed')
  assert.equal(mapped(view), 'conflict')
  assert.throws(() => previewPlan(root, scope, handoff(view), today), /disputed/)
}

test('a target must be one cited direct dependency and never relaxes the citation graph', (t) => {
  const { root, publish, read } = fixture(t)
  const before = read()
  const submit = (change: object, opinion: Opinion = rejection) => {
    const decision = decide(before, opinion)
    const item = { ...decision, review: { ...decision.review, ...change } }
    const batch: KnowledgeBatch = JSON.parse(JSON.stringify({ items: [item] }))
    return () => ingestKnowledge(root, scope, batch)
  }
  for (const target of ['', ' ', null, 7, [observed.id], { id: observed.id }, 'absent', note.id])
    assert.throws(submit({ target }), /target must be a cited record/, JSON.stringify(target))

  const about: Opinion = { ...rejection, parents: [summary.id], target: rule.id }
  assert.throws(submit({}, about), /target must be a direct dependency/)

  const { references } = decide(before, rejection).review
  const only = (id: string) => references.filter((entry) => entry.id === id)
  assert.throws(submit({ references: only(rule.id) }), /target must be a cited record/)
  assert.throws(submit({ references: only(observed.id) }), /citation graph/)
  const altered = [...only(observed.id), { id: rule.id, digest: '0'.repeat(64) }]
  assert.throws(submit({ references: altered }), /citation graph/)
  const extra = [...references, { id: note.id, digest: find(before, note.id).digest }]
  assert.throws(submit({ references: extra }), /Unrelated review citations/)

  const document = JSON.parse(JSON.stringify({ ...note, review: { target: rule.id } }))
  assert.throws(() => ingestKnowledge(root, scope, { items: [document] }), /Only decisions/)
  assert.deepEqual(read(), before)
  assert.equal(find(publish(rejection), 'no').review?.target, observed.id)
})

test('a review without a target keeps its earlier fingerprint and gains no field', (t) => {
  const { publish, read } = fixture(t)
  const before = read()
  const stored = find(publish(untargeted(rejection)), 'no')
  assert.equal(Object.hasOwn(present(stored.review), 'target'), false)
  // The literal field order is the persisted contract, so it is written out on purpose.
  const body = {
    id: 'no',
    source: 'audits',
    kind: 'decision',
    origin: 'reviews.md',
    line: 1,
    version: scope.version,
    text: 'Independent assessment',
    validFrom: scope.asOf,
    validTo: '2026-01-31',
    review: {
      organization: scope.organization,
      product: scope.product,
      revision: before.revision,
      reviewedOn: scope.asOf,
      author: 'operator',
      reviewer: 'auditor',
      verdict: 'refuted',
      reason: 'Private audit rationale',
      references: [rule.id, observed.id].map((id) => ({ id, digest: find(before, id).digest })),
    },
    derivedFrom: [rule.id, observed.id],
  }
  assert.equal(stored.digest, digest(JSON.stringify(body)))
  assert.notEqual(find(publish(rejection), 'no').digest, stored.digest)
})

test('refuting an observation only cautions about the rule that grounds the verdict', (t) => {
  const { root, publish } = fixture(t)
  publish(approval)
  const view = publish(rejection)
  assertApproved(root, view)
  assert.deepEqual(refutations(view, rule.id), { direct: [], indirect: ['no'] })
  assert.deepEqual(refutations(view, observed.id), { direct: ['no'], indirect: [] })
  // A refuted opinion about the observation is not a verdict about the rule either.
  assert.equal(mapped(view, 'no'), 'candidate')
  const event = handoff(view)
  const token = previewPlan(root, scope, event, today)
  assert.ok(recordPlan(root, scope, event, { token, now: today }).receipt)

  const context = taskContext(view, 'plan', { text: 'refund', mode: 'lexical' })
  assert.deepEqual(context.alerts, [
    { kind: 'indirect-refutation', rule: rule.id, count: 1, decisions: ['no'] },
  ])
  assert.notEqual(context.nextAction, 'review-refutation')
  const about = taskContext(view, 'plan', { text: 'forty', mode: 'lexical' })
  assert.equal(about.alerts?.[0]?.kind, 'direct-refutation')
  assert.equal(about.nextAction, 'review-refutation')
})

test('the same refutation without a target still blocks every judged parent', (t) => {
  const { root, publish } = fixture(t)
  publish(approval)
  const view = publish(untargeted(rejection))
  assertBlocked(root, view)
  for (const id of pair) assert.deepEqual(refutations(view, id), { direct: ['no'], indirect: [] })
})

test('confirming an observation never approves its rule, unlike an untargeted review', (t) => {
  const { root, publish } = fixture(t)
  const view = publish(agreement)
  const records = new Map(view.items.map((item) => [item.id, item]))
  const decision = find(view, 'agree')
  assert.equal(supportedReview(records, decision, find(view, rule.id)), undefined)
  assert.equal(supportedReview(records, decision, find(view, observed.id))?.verdict, 'confirmed')
  assert.equal(ruleStatus(view, key).state, 'observed')
  assert.equal(mapped(view, 'agree'), 'candidate')
  const event = handoff(view, 'agree')
  assert.throws(() => previewPlan(root, scope, event, today), /does not confirm/)

  const legacy = publish(untargeted(agreement))
  assert.equal(ruleStatus(legacy, key).state, 'confirmed')
  assert.equal(mapped(legacy, 'agree'), 'approved')
})

test('a normative refutation of the rule blocks it and spares the cited observation', (t) => {
  const { root, publish } = fixture(t)
  publish(approval)
  const view = publish({ ...rejection, target: rule.id })
  assertBlocked(root, view)
  assert.deepEqual(refutations(view, rule.id), { direct: ['no'], indirect: [] })
  assert.deepEqual(refutations(view, observed.id), { direct: [], indirect: ['no'] })
})

test('refuting a targeted confirmation reaches only what it confirmed', (t) => {
  const { root, publish } = fixture(t)
  publish(approval, agreement)
  const overturned = publish({ ...untargeted(rejection), parents: ['agree'] })
  assertApproved(root, overturned)
  for (const id of ['agree', observed.id])
    assert.deepEqual(refutations(overturned, id), { direct: ['no'], indirect: [] })
  assert.deepEqual(refutations(overturned, rule.id), { direct: [], indirect: ['no'] })

  const chosen = publish({ ...rejection, parents: ['agree', 'yes'], target: 'agree' })
  assertApproved(root, chosen)
  assert.deepEqual(refutations(chosen, 'yes'), { direct: [], indirect: ['no'] })

  const legacy = fixture(t)
  legacy.publish(approval, untargeted(agreement))
  const spread = legacy.publish({ ...untargeted(rejection), parents: ['agree'] })
  assertBlocked(legacy.root, spread)
})

test('a verdict inherits the challenge to its grounds but not to what it rejected', (t) => {
  const { publish } = fixture(t)
  const overrule: Opinion = { ...approval, id: 'overrule', verdict: 'refuted' }
  publish(rejection, agreement)
  const view = publish(overrule)
  assert.deepEqual(refutations(view, 'no').direct, ['overrule'])
  assert.deepEqual(refutations(view, 'agree').direct.toSorted(), ['no', 'overrule'])
  assert.deepEqual(refutations(view, observed.id).direct, ['no'])

  const legacy = fixture(t)
  legacy.publish(untargeted(rejection))
  assert.deepEqual(refutations(legacy.publish(overrule), 'no').direct, [])
})

test('a stale verdict hides a block of its target only, and any stale ground makes it stale', (t) => {
  const { root, apply, publish } = fixture(t)
  publish(approval)
  publish(rejection)
  const outage = apply({ unavailable: ['audits'] })
  assert.equal(find(outage, 'no').stale, true)
  assert.deepEqual([hidden(outage, observed.id), hidden(outage, rule.id)], [true, false])
  assertApproved(root, outage)

  const legacy = fixture(t)
  legacy.publish(untargeted(rejection))
  assert.equal(hidden(legacy.apply({ unavailable: ['audits'] }), rule.id), true)

  const grounds = fixture(t)
  grounds.publish(agreement)
  const unavailable = grounds.apply({ unavailable: ['rules'] })
  const records = new Map(unavailable.items.map((item) => [item.id, item]))
  assert.equal(find(unavailable, 'agree').stale, true)
  const target = find(unavailable, observed.id)
  assert.equal(target.stale, false)
  assert.equal(supportedReview(records, find(unavailable, 'agree'), target), undefined)
})

test('changing, removing or revoking a ground withdraws the verdict about the target', (t) => {
  const changed = { ...rule, text: 'Refund window is sixty days' }
  for (const batch of [{ items: [changed] }, { removed: ['rules'] }, { revoked: ['rules'] }]) {
    const { apply, publish } = fixture(t)
    publish(agreement)
    const view = apply(batch)
    assert.equal(has(view, 'agree'), false)
    assert.equal(has(view, observed.id), true)
  }
})

test('a grant without one ground neither shows nor accepts the verdict', (t) => {
  const { root, publish, read } = fixture(t)
  publish(rejection)
  for (const source of ['rules', 'lab']) {
    const narrow = { ...scope, sources: scope.sources.filter((name) => name !== source) }
    const view = readKnowledge(root, narrow)
    assert.equal(has(view, 'no'), false)
    assert.doesNotMatch(JSON.stringify(view), /rationale|auditor/)
    const items = [decide(read(), agreement)]
    assert.throws(() => ingestKnowledge(root, narrow, { items }), /authorization/)
  }
})

test('losing a targeted refutation retires only the approvals of what it opposed', (t) => {
  const evidence = { ...note, text: 'Setup of the run, revised' }
  const challenges: Opinion[] = [
    { ...rejection, parents: [observed.id, note.id, rule.id] },
    { ...rejection, parents: ['agree', note.id], target: 'agree' },
  ]
  for (const challenge of challenges) {
    const { root, apply, publish } = fixture(t)
    publish(approval, agreement)
    publish(challenge)
    const view = apply({ items: [evidence] })
    assert.deepEqual([has(view, 'no'), has(view, 'agree'), has(view, 'yes')], [false, false, true])
    assertApproved(root, view)
  }

  const legacy = fixture(t)
  legacy.publish(approval)
  legacy.publish({ ...untargeted(rejection), parents: [observed.id, note.id, rule.id] })
  const view = legacy.apply({ items: [evidence] })
  assert.equal(has(view, 'yes'), false)
  assert.equal(ruleStatus(view, key).state, 'observed')
})

test('an assembled review with a foreign target blocks if refuted and never approves', (t) => {
  const { publish } = fixture(t)
  publish(approval)
  const view = publish(rejection, agreement)
  const damaged = {
    ...view,
    items: view.items.map((item) =>
      item.review?.target ? { ...item, review: { ...item.review, target: 'absent' } } : item,
    ),
  }
  for (const id of pair) assert.deepEqual(refutations(damaged, id).direct, ['no'])
  const records = new Map(damaged.items.map((item) => [item.id, item]))
  for (const id of pair)
    assert.equal(supportedReview(records, find(damaged, 'agree'), find(damaged, id)), undefined)
})

test('the offline map carries the target of a verdict only when it was declared', (t) => {
  const { publish } = fixture(t)
  assert.match(renderKnowledgeMap(publish(rejection)), /"target":"observed"/)
  assert.doesNotMatch(renderKnowledgeMap(publish(untargeted(rejection))), /"target":"observed"/)
})

test('an unresolved intermediate target cannot turn a direct rejection into a caution', (t) => {
  const { publish } = fixture(t)
  publish(approval)
  publish({ ...agreement, target: rule.id })
  const view = publish({ ...rejection, parents: [agreement.id], target: agreement.id })
  const damaged = {
    ...view,
    items: view.items.map((item) =>
      item.id === agreement.id && item.review
        ? { ...item, review: { ...item.review, target: 'absent' } }
        : item,
    ),
  }
  for (const input of [view, damaged]) {
    assert.deepEqual(refutations(input, rule.id).direct, [rejection.id])
    assert.equal(ruleStatus(input, key).state, 'disputed')
  }
})
