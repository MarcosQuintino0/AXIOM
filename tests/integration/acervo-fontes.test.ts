import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'

import {
  ingestKnowledge,
  knowledgeHistory,
  type KnowledgeItem,
  type KnowledgeScope,
  type KnowledgeView,
  readKnowledge,
} from '../../src/context/knowledge/index.js'
import { applyPreview, preview } from '../../src/context/knowledge/onboarding.js'
import { taskContext } from '../../src/modules/knowledge/task.js'
import { present } from '../support/fixtures.js'

// Synthetic, open data only: a fictitious product with two catalogued sources.
const identity = { organization: 'synthetic-north', product: 'ledger', version: '4.9' }
const grant: KnowledgeScope = {
  ...identity,
  asOf: '2026-05-01',
  blind: false,
  sources: ['rules', 'notes'],
}
const query = { text: 'refunds' }

function workspace(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'qa acervo fontes '))
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 3 }))
  mkdirSync(join(root, 'inputs'))
  const save = (path: string, data: string) => writeFileSync(join(root, path), data)
  const entry = (id: string, kind: string) => ({
    id,
    kind,
    component: 'api',
    revision: 'r3',
    path: `inputs/${id}.md`,
  })
  save(
    'catalog.json',
    JSON.stringify({
      products: [
        {
          ...identity,
          name: 'Ledger',
          sources: [entry('rules', 'rule'), entry('notes', 'document')],
        },
      ],
    }),
  )
  return { root, save }
}

const ruleDigests = (view: KnowledgeView) =>
  view.items.filter((item) => item.source === 'rules').map((item) => item.digest)

// Each read reopens the store from disk, as a fresh session would.
function session(root: string, asOf = grant.asOf) {
  const view = readKnowledge(root, { ...grant, asOf })
  return {
    view,
    plan: taskContext(view, 'plan', query),
    investigate: taskContext(view, 'investigate', query),
  }
}

test('an approved source guides plan and investigate in a new session and loses all credit after change or revocation', (t) => {
  const { root, save } = workspace(t)
  save('inputs/rules.md', 'Refunds close after 30 days')
  save('inputs/notes.md', 'Support notes for refunds')

  // Approved source: preview, then apply the same collection.
  const approved = applyPreview(
    root,
    grant,
    'catalog.json',
    present(preview(root, grant, 'catalog.json').token),
  )
  assert.equal(approved.revision, 1)

  const first = session(root)
  assert.equal(first.view.revision, 1)
  assert.deepEqual(first.view.gaps, [])
  const firstDigests = ruleDigests(first.view)
  assert.equal(firstDigests.length, 1)
  for (const context of [first.plan, first.investigate]) {
    assert.ok(context.hits.some((hit) => hit.source === 'rules'))
    assert.ok(context.citations.some((row) => row.role === 'reference'))
    assert.deepEqual(context.excluded, [])
  }
  assert.equal(first.plan.nextAction, 'design-scenarios')
  assert.equal(first.investigate.nextAction, 'check-observable-effects')

  // The source changes after a preview: the stale token cannot apply.
  const stale = present(preview(root, grant, 'catalog.json').token)
  save('inputs/rules.md', 'Refunds close after 45 days')
  assert.throws(() => applyPreview(root, grant, 'catalog.json', stale), /Preview again/)
  assert.deepEqual(readKnowledge(root, grant), first.view)

  // A reviewed change replaces the cited body; the earlier revision stays recorded.
  const changedAt = '2026-05-10'
  const changedGrant = { ...grant, asOf: changedAt }
  const token = present(preview(root, changedGrant, 'catalog.json').token)
  assert.equal(applyPreview(root, changedGrant, 'catalog.json', token).revision, 2)
  const changed = session(root, changedAt)
  const changedDigests = ruleDigests(changed.view)
  assert.equal(changedDigests.length, 1)
  assert.ok(changedDigests.every((value) => !firstDigests.includes(value)))
  for (const context of [changed.plan, changed.investigate]) {
    const rules = context.hits.filter((hit) => hit.source === 'rules')
    assert.deepEqual(
      rules.map((hit) => hit.digest),
      changedDigests,
    )
    assert.deepEqual(
      rules.map((hit) => hit.text),
      ['Refunds close after 45 days'],
    )
    assert.ok(!context.context.includes('Refunds close after 30 days'))
  }
  assert.equal(changed.plan.nextAction, 'design-scenarios')
  assert.deepEqual(session(root).view.items, first.view.items)

  // Revocation: no session, current or historical, keeps crediting the source.
  ingestKnowledge(root, changedGrant, { items: [], revoked: ['rules'] })
  const revoked = session(root, changedAt)
  assert.ok(revoked.view.revision > 2)
  assert.ok(revoked.view.gaps.some((gap) => gap.source === 'rules' && gap.reason === 'revoked'))
  for (const context of [revoked.plan, revoked.investigate]) {
    assert.ok(context.hits.every((hit) => hit.source !== 'rules'))
    assert.equal(context.nextAction, 'review-omissions')
  }
  assert.ok(session(root).view.items.every((item) => item.source !== 'rules'))
  const history = knowledgeHistory(root, changedGrant)
  assert.deepEqual(
    history.map((v) => v.revision),
    [1, 2, 3],
  )
  for (const view of history) assert.ok(view.items.every((item) => item.source !== 'rules'))

  // Neither synchronization nor a fresh preview restores the revoked source.
  const restored: KnowledgeItem = {
    id: 'refund-window',
    source: 'rules',
    kind: 'rule',
    origin: 'rules.md',
    line: 1,
    version: '4.9',
    text: 'Refunds close after 30 days',
  }
  const before = readKnowledge(root, changedGrant)
  assert.throws(() => ingestKnowledge(root, changedGrant, { items: [restored] }), /Revoked source/)
  assert.equal(preview(root, changedGrant, 'catalog.json').token, null)
  assert.deepEqual(readKnowledge(root, changedGrant), before)
})
