import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'

import {
  knowledgeHistory,
  type KnowledgeScope,
  type KnowledgeView,
  readKnowledge,
} from '../../src/context/knowledge/index.js'
import { applyPreview, preview, readCollection } from '../../src/context/knowledge/onboarding.js'
import { taskContext } from '../../src/modules/knowledge/task.js'
import { present } from '../support/fixtures.js'

// Synthetic, open data only: a fictitious product whose catalogued document changes revision.
const identity = { organization: 'synthetic-south', product: 'billing', version: '1.2' }
const grant: KnowledgeScope = { ...identity, asOf: '2026-06-01', blind: false, sources: ['rules'] }
const later: KnowledgeScope = { ...grant, asOf: '2026-06-10' }
const file = 'catalog.json'
const query = { text: 'invoices' }

function workspace(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'qa continuidade fontes '))
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 3 }))
  mkdirSync(join(root, 'inputs'))
  const register = (revision: string) =>
    writeFileSync(
      join(root, file),
      JSON.stringify({
        products: [
          {
            ...identity,
            name: 'Billing',
            sources: [
              { id: 'rules', kind: 'rule', component: 'api', revision, path: 'inputs/rules.md' },
            ],
          },
        ],
      }),
    )
  writeFileSync(join(root, 'inputs/rules.md'), 'Invoices close after 10 days')
  register('r3')
  return { root, register }
}

const revisions = (view: KnowledgeView) => view.items.map((item) => item.origin.split('@').at(-1))

test('a preview from the previous document revision never feeds planning and a new approval keeps origin and history', (t) => {
  const { root, register } = workspace(t)
  assert.equal(
    applyPreview(root, grant, file, present(preview(root, grant, file).token)).revision,
    1,
  )
  const approved = readKnowledge(root, grant)
  assert.deepEqual(revisions(approved), ['r3'])

  // The document revision changes between the preview and the application.
  const stale = present(preview(root, later, file).token)
  register('r4')
  assert.throws(() => applyPreview(root, later, file, stale), /Incomplete or changed preview/)
  assert.throws(() => readCollection(root, later, file), /Catalog differs/)
  assert.deepEqual(readKnowledge(root, later).items, approved.items)
  assert.equal(readKnowledge(root, later).revision, 1)

  // A new approval moves planning to r4 while the r3 origin stays in history.
  assert.equal(
    applyPreview(root, later, file, present(preview(root, later, file).token)).revision,
    2,
  )
  const current = readCollection(root, later, file)
  assert.deepEqual(revisions(current), ['r4'])
  const plan = taskContext(current, 'plan', query)
  assert.ok(plan.hits.some((hit) => hit.source === 'rules'))
  assert.equal(plan.nextAction, 'design-scenarios')
  assert.deepEqual(
    plan.hits.filter((hit) => hit.source === 'rules').map((hit) => hit.origin),
    ['inputs/rules.md · api@r4'],
  )
  assert.deepEqual(readKnowledge(root, grant).items, approved.items)
  const history = knowledgeHistory(root, later).map(revisions)
  assert.ok(history.some((row) => row.includes('r3')))
  assert.ok(history.some((row) => row.includes('r4')))
})
