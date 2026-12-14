import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'

import {
  ingestKnowledge,
  type KnowledgeDecision,
  knowledgeHistory,
  type KnowledgeItem,
  type KnowledgeScope,
  readKnowledge,
  readKnowledgeExport,
} from '../../src/context/knowledge/index.js'
import { searchKnowledge } from '../../src/modules/knowledge/index.js'
import { present } from '../support/fixtures.js'

const scope: KnowledgeScope = {
  organization: 'north',
  product: 'orders',
  version: '2.1',
  blind: false,
  asOf: '2026-01-05',
  sources: ['guide', 'tests', 'decisions', 'release'],
}
const manual: KnowledgeItem = {
  id: 'rate',
  kind: 'document',
  origin: 'manual.md',
  line: 4,
  text: 'Standard fee 5%',
  source: 'guide',
  version: scope.version,
}
const result: KnowledgeItem = {
  id: 'check',
  kind: 'evidence',
  origin: 'case.md',
  line: 6,
  text: 'Observed fee 4%',
  source: 'tests',
  version: scope.version,
  derivedFrom: ['rate'],
}
const setup = [manual, result]

function sample(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'review '))
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 3 }))
  const view = ingestKnowledge(root, scope, { items: setup })
  const decision: KnowledgeDecision = {
    id: 'review-1',
    kind: 'decision',
    line: 3,
    origin: 'decision.md',
    text: 'Standard fee discrepancy',
    source: 'decisions',
    version: scope.version,
    derivedFrom: ['check'],
    validFrom: scope.asOf,
    validTo: '2026-01-12',
    review: {
      organization: scope.organization,
      product: scope.product,
      reviewedOn: scope.asOf,
      revision: view.revision,
      author: 'operator',
      reviewer: 'auditor',
      reason: 'Reproduced with fresh data',
      verdict: 'confirmed',
      references: view.items.map(({ id, digest }) => ({ id, digest })).reverse(),
    },
  }
  const save = (...items: KnowledgeItem[]) => ingestKnowledge(root, scope, { items })
  return { root, view, decision, save }
}

test('publishing or refuting an explicit decision preserves provenance and never creates an approved rule', (t) => {
  const { root, view, decision, save } = sample(t)
  assert.ok(view.items.every((item) => !item.review))
  const first = save(decision)
  const reviewed = present(first.items.find((item) => item.kind === 'decision'))
  assert.deepEqual(reviewed.review, decision.review)
  assert.equal(reviewed.claim, undefined)
  assert.equal(save(decision).revision, first.revision)
  const reversed = save({
    ...decision,
    review: {
      ...decision.review,
      revision: first.revision,
      verdict: 'refuted',
      reason: 'Exception documented',
    },
  })
  assert.equal(reversed.items.find((item) => item.kind === 'decision')?.review?.verdict, 'refuted')
  assert.deepEqual(
    knowledgeHistory(root, scope).map(
      (entry) => entry.items.find((item) => item.review)?.review?.verdict,
    ),
    [undefined, 'confirmed', 'refuted'],
  )
  assert.ok(reversed.items.every((item) => item.kind !== 'rule'))
})

test('a reviewer, bounded validity, explicit verdict and exact references are mandatory even on the export path', (t) => {
  const { root, view, decision } = sample(t)
  const { review } = decision
  const first = present(review.references[0])
  const invalidReviews = [
    { reviewer: 'OPERATOR' },
    { reviewer: 'ＯＰＥＲＡＴＯＲ' },
    { author: '' },
    { reviewer: '' },
    { reason: ' ' },
    { verdict: 'suggested' },
    { reviewedOn: '2026-02-30' },
    { revision: 0 },
    { organization: 'west' },
    { product: 'other' },
    { references: [] },
    { references: [first, first] },
    { references: [{ id: first.id, digest: 'invalid' }] },
    { extra: true },
  ]
  for (const item of [
    ...invalidReviews.map((fields) => ({ ...decision, review: { ...review, ...fields } })),
    { ...decision, review: undefined },
    { ...decision, validFrom: undefined },
    { ...decision, validTo: undefined },
    { ...decision, validFrom: '2026-01-01' },
    { ...decision, derivedFrom: [] },
    { ...decision, claim: { key: 'fee', value: '4%' } },
    { ...manual, review },
  ]) {
    const batch = {
      organization: scope.organization,
      product: scope.product,
      version: scope.version,
      items: [item],
    }
    writeFileSync(join(root, 'review.json'), JSON.stringify(batch))
    assert.throws(() => readKnowledgeExport(root, scope, 'review.json'))
  }
  assert.deepEqual(readKnowledge(root, scope), view)
})

test('same-batch promotion, wrong dates, missing ancestors and altered or unrelated references roll back', (t) => {
  const { root, view, decision, save } = sample(t)
  const { review } = decision
  const first = present(review.references[0])
  for (const fields of [
    { revision: 22 },
    { reviewedOn: '2026-01-04' },
    { references: [first] },
    { references: [{ ...first, digest: '0'.repeat(64) }, ...review.references.slice(1)] },
    { references: [...review.references, { ...first, id: 'other' }] },
  ])
    assert.throws(() => save({ ...decision, review: { ...review, ...fields } }), /Review|citation/)
  assert.throws(() => save({ ...manual, text: 'Renamed' }, result, decision), /citation graph/)
  assert.throws(
    () =>
      ingestKnowledge(root, { ...scope, sources: ['decisions', 'tests'] }, { items: [decision] }),
    /authorization/,
  )
  const cold = mkdtempSync(join(tmpdir(), 'cold-review '))
  t.after(() => rmSync(cold, { recursive: true, force: true }))
  assert.throws(
    () => ingestKnowledge(cold, scope, { items: [...setup, decision] }),
    /previously published/,
  )
  assert.deepEqual(readKnowledge(root, scope), view)
})

test('stale or expired decisions cannot be used as active evidence and changed sources invalidate them transitively', (t) => {
  const { root, decision, save } = sample(t)
  const approved = save(decision)
  const decisions = (asOf: string) =>
    readKnowledge(root, { ...scope, asOf }).items.filter((item) => item.review)
  assert.equal(decisions('2026-01-12').length, 1)
  assert.deepEqual(decisions('2026-01-13'), [])
  const outage = ingestKnowledge(root, scope, { items: [], unavailable: ['guide'] })
  assert.equal(outage.items.find((item) => item.review)?.stale, true)
  assert.throws(
    () => save({ ...decision, review: { ...decision.review, revision: outage.revision } }),
    /citation graph/,
  )
  assert.deepEqual(save(manual).items, approved.items)
  const refreshed = save({ ...manual, text: 'Standard fee 4%' }, result)
  assert.ok(refreshed.items.every((item) => !item.review))
  assert.throws(
    () => save({ ...decision, review: { ...decision.review, revision: refreshed.revision } }),
    /citation graph/,
  )
})

test('a narrower grant hides review metadata and revocation scrubs every historical decision', (t) => {
  const { root, decision, save } = sample(t)
  save(decision)
  const restricted = { ...scope, sources: ['decisions', 'tests'] }
  assert.doesNotMatch(JSON.stringify(knowledgeHistory(root, restricted)), /auditor|Reproduced/)
  const removed = ingestKnowledge(root, scope, { items: [], removed: ['guide'] })
  assert.deepEqual(removed.items, [])
  assert.match(JSON.stringify(knowledgeHistory(root, scope)), /auditor/)
  ingestKnowledge(root, scope, { items: [], revoked: ['guide'] })
  assert.doesNotMatch(JSON.stringify(knowledgeHistory(root, scope)), /auditor|Reproduced/)
})

test('a local export exposes its explicit verdict in search only while its sources remain eligible', (t) => {
  const { root, decision } = sample(t)
  const batch = {
    organization: scope.organization,
    product: scope.product,
    version: scope.version,
    items: [{ ...decision, validFrom: '2026-01-06' }],
  }
  writeFileSync(join(root, 'review.json'), JSON.stringify(batch))
  const parsed = readKnowledgeExport(root, scope, 'review.json')
  const first = ingestKnowledge(root, scope, parsed)
  const query = { text: 'discrepancy' }
  assert.deepEqual(searchKnowledge(first, query).hits, [])
  const nextDay = { ...scope, asOf: '2026-01-06' }
  const result = searchKnowledge(readKnowledge(root, nextDay), query)
  assert.deepEqual(result.hits.find((hit) => hit.id === decision.id)?.review, decision.review)
  assert.match(result.context, /confirmed/)
  assert.doesNotMatch(
    searchKnowledge(readKnowledge(root, nextDay), { ...query, maxChars: 200 }).context,
    /confirmed|discrepancy/,
  )
  const stale = ingestKnowledge(root, nextDay, { items: [], unavailable: ['tests'] })
  assert.deepEqual(searchKnowledge(stale, query).hits, [])
})

test('a newer revision with unrelated additions still requires an explicit fresh review', (t) => {
  const { root, save, decision } = sample(t)
  const snapshot = save({ ...manual, id: 'note', source: 'release', kind: 'release' })
  assert.throws(() => save(decision), /current revision/)
  assert.throws(
    () => ingestKnowledge(root, scope, { items: [decision], unavailable: ['guide'] }),
    /current revision/,
  )
  assert.throws(
    () =>
      ingestKnowledge(root, scope, {
        items: [{ ...decision, review: { ...decision.review, revision: snapshot.revision } }],
        unavailable: ['guide'],
      }),
    /citation graph/,
  )
  assert.deepEqual(readKnowledge(root, scope), snapshot)
})
