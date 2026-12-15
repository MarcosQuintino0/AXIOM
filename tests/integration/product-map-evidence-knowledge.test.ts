import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'

import { main } from '../../src/cli.js'
import {
  ingestKnowledge,
  type KnowledgeDecision,
  type KnowledgeItem,
  type KnowledgeScope,
  readKnowledge,
} from '../../src/context/knowledge/index.js'
import type { Delivery, ProductReport } from '../../src/contracts/product-map.js'
import { knowledgeAuthority } from '../../src/modules/product-map/evidence/knowledge.js'
import { present } from '../support/fixtures.js'

const scope: KnowledgeScope = {
  organization: 'north',
  product: 'cart',
  version: '2.7',
  asOf: '2026-07-01',
  sources: ['guide', 'rules', 'reviews', 'observations', 'exceptions'],
  blind: false,
}
const delivery: Delivery = {
  organization: scope.organization,
  product: scope.product,
  version: scope.version,
  environment: 'lab',
  profile: 'synthetic',
  components: { api: 'api-39' },
}
const guide: KnowledgeItem = {
  kind: 'document',
  id: 'guide',
  source: 'guide',
  version: scope.version,
  origin: 'guide.md',
  line: 3,
  text: 'Cart total is kept exactly after saving a price change',
}
const rule: KnowledgeItem = {
  kind: 'rule',
  id: 'order-total',
  source: 'rules',
  version: scope.version,
  origin: 'rule.md',
  line: 6,
  text: 'Saved cart total equals the new input',
  claim: { key: 'cart-total', value: 'new input' },
  derivedFrom: [guide.id],
}
const observation: KnowledgeItem = {
  kind: 'evidence',
  id: 'seen-total',
  source: 'observations',
  version: scope.version,
  origin: 'scenario.md',
  line: 4,
  text: 'Saved cart total observed as 18',
}

function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'product-map-knowledge-'))
  t.after(() => rmSync(root, { force: true, recursive: true, maxRetries: 3 }))
  const save = (...items: KnowledgeItem[]) => ingestKnowledge(root, scope, { items })
  const initial = save(guide, rule, observation)
  const records = new Map(initial.items.map(({ id, digest }) => [id, digest]))
  const digest = present(records.get(rule.id))
  const decision: KnowledgeDecision = {
    kind: 'decision',
    id: 'review-7',
    source: 'reviews',
    version: scope.version,
    origin: 'review.md',
    line: 3,
    text: 'Confirmed cart total rule',
    derivedFrom: [rule.id],
    validFrom: scope.asOf,
    validTo: '2026-07-12',
    review: {
      organization: scope.organization,
      product: scope.product,
      reviewedOn: scope.asOf,
      revision: initial.revision,
      author: 'marina',
      reviewer: 'anita',
      verdict: 'confirmed',
      references: [rule.id, guide.id].map((id) => ({ id, digest: present(records.get(id)) })),
      reason: 'Matches the accepted checkout requirements',
    },
  }
  const ref = { item: rule.id, decision: decision.id, digest }
  const current = (grant = scope) => readKnowledge(root, grant)
  return { root, initial, save, decision, ref, current }
}

test('only an authorized confirmation of the exact normative statement provides approval', (t) => {
  const { initial, decision, ref, save } = fixture(t)
  assert.deepEqual(knowledgeAuthority(initial, delivery, ref, rule.text), { authority: 'stale' })
  const view = save(decision)
  assert.deepEqual(knowledgeAuthority(view, delivery, ref, rule.text), {
    authority: 'approved',
    reviewer: 'anita',
  })
  assert.deepEqual(knowledgeAuthority(view, delivery, ref, 'History lists the original total'), {
    authority: 'candidate',
  })
  const observed = present(view.items.find(({ id }) => id === observation.id))
  assert.deepEqual(
    knowledgeAuthority(
      view,
      delivery,
      {
        ...ref,
        item: observed.id,
        digest: observed.digest,
      },
      observation.text,
    ),
    { authority: 'candidate' },
  )
  assert.equal(
    knowledgeAuthority(view, { ...delivery, organization: 'south' }, ref, rule.text),
    null,
  )
})

test('a normative conflict or opposing current verdict prevents approval', (t) => {
  const { decision, ref, save } = fixture(t)
  const approved = save(decision)
  const contrary: KnowledgeItem = {
    ...rule,
    id: 'exception',
    source: 'exceptions',
    text: 'During the pilot the old total is kept',
    claim: { key: 'cart-total', value: 'old total' },
  }
  assert.deepEqual(knowledgeAuthority(save(contrary), delivery, ref, rule.text), {
    authority: 'conflict',
  })
  const { claim: _claim, ...neutral } = contrary
  const confirmation = save(neutral)
  const refuted = save(decision, {
    ...decision,
    id: 'review-8',
    review: { ...decision.review, revision: confirmation.revision, verdict: 'refuted' },
  })
  assert.ok(refuted.revision > approved.revision)
  assert.deepEqual(knowledgeAuthority(refuted, delivery, ref, rule.text), { authority: 'conflict' })
})

test('expiry, changed or missing support, and revocation remove the review credit', (t) => {
  const { root, decision, ref, save, current } = fixture(t)
  save(decision)
  const expired = current({ ...scope, asOf: '2026-07-13' })
  assert.deepEqual(knowledgeAuthority(expired, delivery, ref, rule.text), { authority: 'stale' })
  const restricted = current({ ...scope, sources: ['rules', 'reviews'] })
  assert.equal(knowledgeAuthority(restricted, delivery, ref, rule.text), null)
  const outage = ingestKnowledge(root, scope, { items: [], unavailable: ['guide'] })
  assert.deepEqual(knowledgeAuthority(outage, delivery, ref, rule.text), { authority: 'stale' })
  const changed = save(guide, { ...rule, text: 'Confirm saved cart total after a fresh read' })
  assert.deepEqual(knowledgeAuthority(changed, delivery, ref, rule.text), { authority: 'stale' })
  const revoked = ingestKnowledge(root, scope, { items: [], revoked: ['guide'] })
  assert.equal(knowledgeAuthority(revoked, delivery, ref, rule.text), null)
})

test('the CLI applies a cited review and drops its dependent output after a grant is revoked', async (t) => {
  const { root, decision, ref, save } = fixture(t)
  save(decision)
  const criterion = {
    id: 'total',
    revision: '1',
    source: 'policy',
    expected: rule.text,
    module: 'Cart',
    area: 'Save',
    layer: 'backend',
    mode: 'automated',
    authority: 'candidate',
    risk: 'high',
  }
  const data = {
    schema: 1,
    delivery,
    criteria: [criterion],
    bindings: [],
    observations: [],
    knowledge: { scopeFile: 'grant.json', references: [{ criterion: criterion.id, ...ref }] },
  }
  writeFileSync(join(root, 'grant.json'), JSON.stringify(scope))
  writeFileSync(join(root, 'review.json'), JSON.stringify(data))
  async function render() {
    const out = await main<{ directory: string; withheld: number }>(root, [
      'product-map',
      'render',
      'review.json',
    ])
    const report = JSON.parse(
      readFileSync(join(out.directory, 'report.json'), 'utf8'),
    ) as ProductReport
    return { ...out, report }
  }
  const approved = await render()
  assert.equal(approved.report.backend.eligible, 1)
  assert.equal(
    approved.report.backend.modules[0]?.areas[0]?.rows[0]?.reviewer,
    decision.review.reviewer,
  )
  ingestKnowledge(root, scope, { items: [], revoked: ['guide'] })
  const revoked = await render()
  assert.equal(revoked.report.backend.eligible, 0)
  assert.equal(revoked.withheld, 1)
  assert.ok(!JSON.stringify(revoked.report).includes(rule.text))
})
