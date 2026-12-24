import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'

import {
  ingestKnowledge,
  type KnowledgeBatch,
  type KnowledgeDecision,
  knowledgeHistory,
  type KnowledgeItem,
  type KnowledgeScope,
  type KnowledgeView,
  readKnowledge,
} from '../../src/context/knowledge/index.js'
import { ruleStatus } from '../../src/context/knowledge/tickets.js'
import { present } from '../support/fixtures.js'

const scope: KnowledgeScope = {
  organization: 'north',
  product: 'orders',
  version: '2.1',
  blind: false,
  asOf: '2026-01-05',
  sources: ['rules', 'notes', 'summaries', 'decisions', 'panel', 'audits', 'appeals'],
}
const on = (asOf: string): KnowledgeScope => ({ ...scope, asOf })
const without = (hidden: string, asOf: string): KnowledgeScope => ({
  ...on(asOf),
  sources: scope.sources.filter((source) => source !== hidden),
})

const fee: KnowledgeItem = {
  id: 'fee',
  source: 'rules',
  kind: 'rule',
  origin: 'rules.md',
  line: 1,
  version: scope.version,
  text: 'Refund window is thirty days',
  claim: { key: 'refund.window', value: 'thirty days' },
}
const cap: KnowledgeItem = {
  ...fee,
  id: 'cap',
  line: 2,
  text: 'Refunds stop at one hundred',
  claim: { key: 'refund.cap', value: 'one hundred' },
}
/** Independent evidence cited only by refutations. */
const note: KnowledgeItem = {
  id: 'note',
  source: 'notes',
  kind: 'document',
  origin: 'notes.md',
  line: 1,
  version: scope.version,
  text: 'Observed exception',
}
const changedNote = { ...note, text: 'Observed exception, revised' }
const brief: KnowledgeItem = {
  ...note,
  id: 'brief',
  source: 'summaries',
  text: 'Summary of the refund window',
  derivedFrom: [fee.id],
}

interface Opinion {
  id: string
  source: string
  verdict: 'confirmed' | 'refuted'
  targets: string[]
  reviewedOn?: string
  validFrom?: string
}

const yes: Opinion = { id: 'yes', source: 'decisions', verdict: 'confirmed', targets: [fee.id] }
const yes2: Opinion = { ...yes, id: 'yes2', source: 'panel' }
const no: Opinion = {
  id: 'no',
  source: 'audits',
  verdict: 'refuted',
  targets: ['yes', note.id],
}

/** Cite the complete ancestor graph seen in one view, as the store requires. */
function decide(view: KnowledgeView, opinion: Opinion): KnowledgeDecision {
  const { id, source, verdict, targets, reviewedOn = scope.asOf } = opinion
  const records = new Map(view.items.map((item) => [item.id, item]))
  const cited = new Set(targets)
  for (const parent of cited)
    for (const ancestor of present(records.get(parent)).derivedFrom ?? []) cited.add(ancestor)
  return {
    id,
    source,
    kind: 'decision',
    origin: 'reviews.md',
    line: 1,
    version: scope.version,
    text: 'Independent assessment',
    derivedFrom: targets,
    validFrom: opinion.validFrom ?? reviewedOn,
    validTo: verdict === 'confirmed' ? '2026-01-31' : '2026-01-10',
    review: {
      organization: scope.organization,
      product: scope.product,
      revision: view.revision,
      reviewedOn,
      author: 'operator',
      reviewer: 'auditor',
      verdict,
      reason: verdict === 'refuted' ? 'Withheld challenge' : 'Matches the contract',
      references: [...cited].map((parent) => ({
        id: parent,
        digest: present(records.get(parent)).digest,
      })),
    },
  }
}

function fixture(t: TestContext, evidence = note) {
  const root = mkdtempSync(join(tmpdir(), 'retirement '))
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 3 }))
  const apply = (batch: Partial<KnowledgeBatch>, asOf = scope.asOf) =>
    ingestKnowledge(root, on(asOf), { items: [], ...batch })
  const initial = apply({ items: [fee, cap, evidence, brief] })
  const confirmed = apply({ items: [decide(initial, yes), decide(initial, yes2)] })
  return { root, apply, confirmed }
}

/** Two confirmations of one rule, with a challenge to only one of them and to the note. */
function challenged(t: TestContext, evidence = note, challenge = no) {
  const base = fixture(t, evidence)
  const disputed = base.apply({ items: [decide(base.confirmed, challenge)] })
  return { ...base, disputed }
}

function confirmations(view: KnowledgeView) {
  return view.items
    .filter((item) => item.review?.verdict === 'confirmed')
    .map((item) => item.id)
    .sort()
}

function assertRule(view: KnowledgeView, state: string, expected: string[]) {
  assert.equal(ruleStatus(view, 'refund.window').state, state)
  assert.deepEqual(confirmations(view), expected)
}

test('changed evidence of a challenge retires every confirmation of the challenged rule', (t) => {
  const { root, apply, disputed } = challenged(t)
  assertRule(disputed, 'disputed', ['yes', 'yes2'])
  const changed = apply({ items: [changedNote] })
  assertRule(changed, 'observed', [])
  assert.deepEqual(changed.items.map((item) => item.id).sort(), ['brief', 'cap', 'fee', 'note'])
  assert.deepEqual(knowledgeHistory(root, scope).at(-2), disputed)
  assertRule(apply({ items: [decide(changed, yes2)] }), 'confirmed', ['yes2'])
})

test('a lost challenge never reaches a rule through a document or another refutation', (t) => {
  const summary = challenged(t, note, { ...no, targets: [brief.id, note.id] })
  assertRule(summary.disputed, 'confirmed', ['yes', 'yes2'])
  assertRule(summary.apply({ items: [changedNote] }), 'confirmed', ['yes', 'yes2'])

  const countered = challenged(t, note, { ...no, targets: [fee.id] })
  const counter: Opinion = { ...no, id: 'counter', source: 'appeals', targets: ['no', note.id] }
  countered.apply({ items: [decide(countered.disputed, counter)] })
  const changed = countered.apply({ items: [changedNote] })
  assert.ok(!changed.items.some((item) => item.id === 'counter'))
  assertRule(changed, 'disputed', ['yes', 'yes2'])
})

test('a confirmation resting on a challenged document is retired while its rule stays', (t) => {
  const { apply, confirmed } = fixture(t)
  const about: Opinion = { ...yes, id: 'about', source: 'appeals', targets: [brief.id] }
  const extended = apply({ items: [decide(confirmed, about)] })
  apply({ items: [decide(extended, { ...no, targets: [brief.id, note.id] })] })
  assertRule(apply({ items: [changedNote] }), 'confirmed', ['yes', 'yes2'])
})

test('retiring one confirmation also accounts for the challenges that depended on it', (t) => {
  const { apply, disputed } = challenged(t)
  const other: Opinion = { ...yes, id: 'cap-yes', source: 'summaries', targets: [cap.id] }
  const extended = apply({ items: [brief, decide(disputed, other)] })
  const second: Opinion = { ...no, id: 'second', source: 'appeals', targets: ['yes', 'cap-yes'] }
  const both = apply({ items: [decide(extended, second)] })
  assert.equal(ruleStatus(both, 'refund.cap').state, 'disputed')
  const changed = apply({ items: [changedNote] })
  assertRule(changed, 'observed', [])
  assert.equal(ruleStatus(changed, 'refund.cap').state, 'observed')
})

test('replacing the review source or reviewing again in the same batch stays explicit', (t) => {
  const replaced = challenged(t)
  const view = replaced.apply({ items: [changedNote], removed: ['audits'] })
  assertRule(view, 'confirmed', ['yes', 'yes2'])

  const { root, apply, confirmed, disputed } = challenged(t)
  const initial = present(knowledgeHistory(root, scope)[0])
  const carried = decide(initial, yes)
  assert.equal(confirmed.revision, initial.revision + 1)
  assert.throws(() => apply({ items: [changedNote, carried] }), /Source dependency/)
  assert.deepEqual(readKnowledge(root, scope), disputed)
  const renewed = apply({ items: [changedNote, decide(disputed, yes)] })
  assertRule(renewed, 'confirmed', ['yes'])
})

test('revoking a dependency retires the opposed approvals in every affected revision', (t) => {
  const { root, apply, disputed } = challenged(t)
  const late = { ...yes, id: 'late', source: 'appeals' }
  const extended = apply({ items: [decide(disputed, late)] })
  const revoked = apply({ revoked: [note.source] })
  assert.ok(revoked.revision > extended.revision)
  assertRule(revoked, 'observed', [])
  assert.deepEqual(revoked.items.map((item) => item.id).sort(), ['brief', 'cap', 'fee'])
  assertRule(readKnowledge(root, scope), 'observed', [])
  const history = knowledgeHistory(root, scope)
  // The revision that preceded the challenge keeps its own approvals.
  assert.deepEqual(history.slice(0, 4).map(confirmations), [[], ['yes', 'yes2'], [], []])
  assert.doesNotMatch(JSON.stringify(history), /Withheld|Observed exception|"late"/)
  assertRule(apply({ items: [decide(revoked, yes2)] }), 'confirmed', ['yes2'])
})

test('revoking the challenge itself keeps the approvals, alone or with its evidence', (t) => {
  for (const revoked of [['audits'], ['audits', note.source]]) {
    const { apply } = challenged(t)
    assertRule(apply({ revoked }), 'confirmed', ['yes', 'yes2'])
  }
})

test('revocation honors scheduled challenges and ignores those already expired', (t) => {
  const scheduled = challenged(t, note, { ...no, validFrom: '2026-01-08' })
  assertRule(scheduled.disputed, 'confirmed', ['yes', 'yes2'])
  assertRule(readKnowledge(scheduled.root, on('2026-01-09')), 'disputed', ['yes', 'yes2'])
  assertRule(scheduled.apply({ revoked: [note.source] }, '2026-01-09'), 'observed', [])

  const expired = challenged(t)
  const extra = { ...note, id: 'extra', source: 'appeals' }
  expired.apply({ items: [extra] }, '2026-01-11')
  const view = expired.apply({ revoked: [note.source] }, '2026-01-11')
  assertRule(view, 'confirmed', ['yes', 'yes2'])
})

const expiring = { ...note, validTo: '2026-01-07' }

test('expired evidence does not restore approval while the challenge is in force', (t) => {
  const { root } = challenged(t, expiring)
  assertRule(readKnowledge(root, on('2026-01-07')), 'disputed', ['yes', 'yes2'])
  for (const date of ['2026-01-08', '2026-01-10']) {
    const view = readKnowledge(root, on(date))
    assertRule(view, 'observed', [])
    assert.ok(view.items.every((item) => item.id !== 'no'))
    assert.ok(view.gaps.some((gap) => gap.source === 'decisions' && gap.reason === 'dependency'))
  }
  // The end of the challenge itself keeps its previous meaning.
  assertRule(readKnowledge(root, on('2026-01-11')), 'confirmed', ['yes', 'yes2'])
})

test('a review made after the evidence expired restores approval and survives a refresh', (t) => {
  const { root, apply, disputed } = challenged(t, expiring)
  const reviewedOn = '2026-01-08'
  const citing = decide(disputed, { ...yes2, targets: ['yes'], reviewedOn })
  assert.throws(() => apply({ items: [citing] }, reviewedOn), /citation graph/)
  const current = readKnowledge(root, on(reviewedOn))
  const renewed = apply({ items: [decide(current, { ...yes2, reviewedOn })] }, reviewedOn)
  assertRule(renewed, 'confirmed', ['yes2'])
  assertRule(apply({ items: [changedNote] }, '2026-01-09'), 'confirmed', ['yes2'])
})

test('expiry never reveals a challenge or a dependency outside the grant', (t) => {
  const { root } = challenged(t, expiring)
  for (const hidden of ['audits', note.source]) {
    for (const date of ['2026-01-07', '2026-01-08']) {
      const view = readKnowledge(root, without(hidden, date))
      assertRule(view, 'confirmed', ['yes', 'yes2'])
      assert.ok(view.gaps.every((gap) => gap.source !== hidden && gap.source !== 'decisions'))
      assert.doesNotMatch(JSON.stringify(view), /Withheld|"no"/)
    }
  }
})

test('refresh cannot silently clear a scheduled challenge by changing another target', (t) => {
  for (const batch of [{ items: [changedNote] }, { removed: [note.source] }]) {
    const scheduled = challenged(t, note, { ...no, validFrom: '2026-01-08' })
    assertRule(scheduled.disputed, 'confirmed', ['yes', 'yes2'])
    assertRule(readKnowledge(scheduled.root, on('2026-01-08')), 'disputed', ['yes', 'yes2'])
    scheduled.apply(batch)
    assertRule(readKnowledge(scheduled.root, on('2026-01-08')), 'observed', [])

    const expired = challenged(t)
    assertRule(expired.apply(batch, '2026-01-11'), 'confirmed', ['yes', 'yes2'])
  }
})
