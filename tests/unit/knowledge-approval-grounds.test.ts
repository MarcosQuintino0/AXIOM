import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'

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
import { previewPlan } from '../../src/context/knowledge/plans.js'
import { ruleStatus } from '../../src/context/knowledge/tickets.js'
import { digest } from '../../src/core/shared/hash.js'
import { knowledgeAuthority } from '../../src/modules/product-map/evidence/knowledge.js'
import { present } from '../support/fixtures.js'

const scope: KnowledgeScope = {
  organization: 'north',
  product: 'orders',
  version: '2.1',
  blind: false,
  asOf: '2026-01-05',
  sources: ['rules', 'lab', 'notes', 'decisions', 'panel', 'audits', 'appeals'],
}
const today = new Date('2026-01-05T10:00:00.000Z')
const key = 'refund.window'
const base = { origin: 'source.md', line: 1, version: scope.version }
const rule: KnowledgeItem = {
  ...base,
  id: 'window',
  source: 'rules',
  kind: 'rule',
  text: 'Refund window is thirty days',
  claim: { key, value: 'thirty days' },
}
const log: KnowledgeItem = {
  ...base,
  id: 'log',
  source: 'lab',
  kind: 'evidence',
  text: 'Raw output of the synthetic run',
}
/** The ground of the approval. The rule itself never depends on it. */
const trial: KnowledgeItem = {
  ...log,
  id: 'trial',
  line: 2,
  text: 'Day thirty accepted in the synthetic run',
  derivedFrom: [log.id],
}
const note: KnowledgeItem = { ...log, id: 'note', source: 'notes', text: 'Unrelated observation' }

interface Opinion {
  id: string
  source: string
  verdict: 'confirmed' | 'refuted'
  parents: string[]
  target?: string
}

const grounded: Opinion = {
  id: 'grounded',
  source: 'decisions',
  verdict: 'confirmed',
  parents: [rule.id, trial.id],
  target: rule.id,
}
const independent: Opinion = {
  id: 'independent',
  source: 'panel',
  verdict: 'confirmed',
  parents: [rule.id],
}
const challenge: Opinion = {
  id: 'challenge',
  source: 'audits',
  verdict: 'refuted',
  parents: [trial.id],
}
const rejection: Opinion = {
  id: 'rejection',
  source: 'appeals',
  verdict: 'refuted',
  parents: [rule.id],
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
  const { organization, product, asOf } = scope
  return {
    ...base,
    id,
    source,
    kind: 'decision',
    text: 'Independent assessment',
    derivedFrom: parents,
    validFrom: asOf,
    validTo: '2026-01-31',
    review: {
      ...{ organization, product, revision: view.revision, reviewedOn: asOf },
      ...{ author: 'operator', reviewer: 'auditor', verdict, reason: 'Checked in the lab' },
      references: [...cited].map((parent) => ({ id: parent, digest: find(view, parent).digest })),
      ...(target !== undefined && { target }),
    },
  }
}

function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'approval-grounds '))
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 3 }))
  const apply = (batch: Partial<KnowledgeBatch>) =>
    ingestKnowledge(root, scope, { items: [], ...batch })
  const publish = (...opinions: Opinion[]) => {
    const view = readKnowledge(root, scope)
    return apply({ items: opinions.map((opinion) => decide(view, opinion)) })
  }
  apply({ items: [rule, log, trial, note] })
  return { root, apply, publish }
}

function mapped(view: KnowledgeView, decision: string) {
  const { organization, product, version } = view
  const place = { environment: 'lab', profile: 'synthetic', components: {} }
  const reference = { item: rule.id, decision, digest: find(view, rule.id).digest }
  const delivery = { organization, product, version, ...place }
  return knowledgeAuthority(view, delivery, reference, rule.text)?.authority
}

function plan(root: string, view: KnowledgeView, decision: string, grant = scope) {
  const event = {
    ...{ deliveryHash: digest('delivery'), session: 'sessions/producer' },
    ...{ missionHash: digest('mission'), criterion: 'CR-1', revision: 'r1' },
    ...{ item: rule.id, ruleDigest: find(view, rule.id).digest },
    ...{ decision, decisionDigest: find(view, decision).digest },
    ...{ knowledgeRevision: view.revision, actor: 'operator' },
    ...{ risk: 'R1', riskDigest: digest('risk') },
  }
  return previewPlan(root, grant, event, today)
}

function assertStatus(view: KnowledgeView, state: string, refuted: string[] = []) {
  const status = ruleStatus(view, key)
  assert.equal(status.state, state)
  assert.equal(status.current?.id, state === 'confirmed' ? rule.id : undefined)
  assert.deepEqual(status.refuted, refuted)
}

function assertApproves(root: string, view: KnowledgeView, decision: string, grant = scope) {
  assertStatus(view, 'confirmed')
  assert.equal(mapped(view, decision), 'approved')
  assert.ok(plan(root, view, decision, grant))
}

function assertWithheld(
  root: string,
  view: KnowledgeView,
  decision: string,
  authority: 'conflict' | 'stale',
) {
  assert.equal(mapped(view, decision), authority)
  assert.throws(() => plan(root, view, decision), /disputed/)
}

test('a refuted ground withdraws only the confirmation that rests on it', (t) => {
  const { target: _target, ...untargeted } = grounded
  for (const approval of [grounded, untargeted])
    for (const parent of [trial.id, log.id]) {
      const { root, publish } = fixture(t)
      assertApproves(root, publish(approval), approval.id)

      const view = publish({ ...challenge, parents: [parent] })
      assertStatus(view, 'observed')
      assertWithheld(root, view, approval.id, 'conflict')

      const renewed = publish(independent)
      assertApproves(root, renewed, independent.id)
      assertWithheld(root, renewed, approval.id, 'conflict')
    }
})

test('a stale refutation of a ground withholds the confirmation but not the rule', (t) => {
  const { root, apply, publish } = fixture(t)
  publish(grounded)
  publish(challenge)
  const outage = apply({ unavailable: [challenge.source] })
  assert.equal(find(outage, challenge.id).stale, true)
  assert.equal(find(outage, grounded.id).stale, false)
  assertStatus(outage, 'observed')
  assertWithheld(root, outage, grounded.id, 'stale')

  const renewed = publish(independent)
  assertApproves(root, renewed, independent.id)
  assertWithheld(root, renewed, grounded.id, 'stale')
})

test('a refutation that only cites the ground or the confirmation withholds nothing', (t) => {
  for (const cited of [trial.id, grounded.id]) {
    const { root, apply, publish } = fixture(t)
    publish(grounded)
    const view = publish({ ...challenge, parents: [note.id, cited], target: note.id })
    assertApproves(root, view, grounded.id)
    assertApproves(root, apply({ unavailable: [challenge.source] }), grounded.id)
  }
})

test('a rejected rule stays disputed whatever happens to the grounds of its reviews', (t) => {
  const { root, apply, publish } = fixture(t)
  publish(grounded, independent)
  publish(challenge)
  const rejected = publish(rejection)
  function verify(view: KnowledgeView) {
    assertStatus(view, 'disputed', [rule.id])
    for (const { id } of [grounded, independent]) assertWithheld(root, view, id, 'conflict')
  }
  verify(rejected)
  verify(apply({ unavailable: [challenge.source] }))
})

test('a challenge outside the grant neither withholds the confirmation nor leaks', (t) => {
  const { root, publish } = fixture(t)
  publish(grounded)
  publish(challenge)
  const grant = {
    ...scope,
    sources: scope.sources.filter((source) => source !== challenge.source),
  }
  const view = readKnowledge(root, grant)
  assertApproves(root, view, grounded.id, grant)
  assert.doesNotMatch(JSON.stringify(view), /"challenge"|"refuted"/)
})
