import assert from 'node:assert/strict'
import { rmSync } from 'node:fs'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'

import {
  ingestKnowledge,
  type KnowledgeBatch,
  type KnowledgeDecision,
  type KnowledgeItem,
  type KnowledgeScope,
} from '../../src/context/knowledge/index.js'
import type { Delivery } from '../../src/contracts/product-map.js'
import { save } from '../../src/core/persistence/json.js'
import {
  requiredResponseField,
  requiredResponseFields,
} from '../../src/modules/product-map/index.js'
import { present } from '../support/fixtures.js'
import { contents, temporary } from '../support/product-map-evidence.js'

const API = 'GET /orders'
const OTHER_API = 'GET /carts'
const REJECTED = { status: 'rejected' }
const UNAVAILABLE = { status: 'unavailable' }

const delivery: Delivery = {
  organization: 'north',
  product: 'orders-lab',
  version: '3.1',
  environment: 'lab',
  profile: 'synthetic',
  components: { api: 'api-7' },
}
const identity = {
  missionDigest: 'a'.repeat(64),
  originalDigest: 'b'.repeat(64),
  product: delivery.product,
}

const day = (offset = 0) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10)

const fieldKey = (field: string, api = API) => `response-field:${api}#${field}`

interface RuleSpec {
  id: string
  /** Without a key the rule has no structured claim. */
  key?: string
  value?: string
  kind?: 'rule' | 'evidence'
  source?: string
  /** False stores the rule without any decision. */
  reviewed?: boolean
  /** False leaves the rule out of the map. */
  mapped?: boolean
  layer?: 'backend' | 'frontend'
  operation?: string
}

const TOTAL: RuleSpec = { id: 'total', key: fieldKey('items[].total') }
const STATE: RuleSpec = { id: 'state', key: fieldKey('state') }

const statement = (id: string) => `Statement of ${id}`

function knowledgeItem(spec: RuleSpec): KnowledgeItem {
  return {
    kind: spec.kind ?? 'rule',
    id: spec.id,
    source: spec.source ?? 'rules',
    version: delivery.version,
    origin: 'rule.md',
    line: 1,
    text: statement(spec.id),
    ...(spec.key !== undefined && { claim: { key: spec.key, value: spec.value ?? 'required' } }),
  }
}

interface Verdict {
  rule: string
  digest: string
  revision: number
  on: string
  validTo: string
  verdict?: 'confirmed' | 'refuted'
}

function decision({ rule, digest, revision, on, validTo, verdict = 'confirmed' }: Verdict) {
  const item: KnowledgeDecision = {
    kind: 'decision',
    id: `${verdict}-${rule}`,
    source: verdict === 'confirmed' ? 'reviews' : 'audit',
    version: delivery.version,
    origin: 'review.md',
    line: 1,
    text: `Review of ${rule}`,
    derivedFrom: [rule],
    validFrom: on,
    validTo,
    review: {
      organization: delivery.organization,
      product: delivery.product,
      revision,
      reviewedOn: on,
      author: 'author-1',
      reviewer: 'reviewer-1',
      verdict,
      reason: 'Compared with the accepted requirement',
      references: [{ id: rule, digest }],
    },
  }
  return item
}

/** Store the rules and their approvals through the real API. */
function storeRules(root: string, rules: RuleSpec[], recordedOn: string, validTo: string) {
  const scope: KnowledgeScope = {
    organization: delivery.organization,
    product: delivery.product,
    version: delivery.version,
    asOf: recordedOn,
    sources: ['audit', 'extra', 'reviews', 'rules'],
    blind: false,
  }
  const { items, revision } = ingestKnowledge(root, scope, { items: rules.map(knowledgeItem) })
  const digests = new Map(items.map((item) => [item.id, item.digest]))
  const verdictOf = (rule: string, cited: number): Verdict => ({
    rule,
    digest: present(digests.get(rule)),
    revision: cited,
    on: recordedOn,
    validTo,
  })
  const reviewed = rules.filter((rule) => rule.reviewed !== false)
  let latest = revision
  if (reviewed.length) {
    const approvals = reviewed.map((rule) => decision(verdictOf(rule.id, revision)))
    latest = ingestKnowledge(root, scope, { items: approvals }).revision
  }
  const refute = (rule: string) => {
    const refutation = decision({ ...verdictOf(rule, latest), verdict: 'refuted' })
    ingestKnowledge(root, scope, { items: [refutation] })
  }
  return { scope, digests, refute }
}

function criterionOf({ id, layer = 'backend', operation = API }: RuleSpec) {
  return {
    id: `criterion-${id}`,
    revision: 'r1',
    layer,
    module: 'Orders',
    area: 'List',
    operation,
    expected: statement(id),
    source: 'policy',
    authority: 'candidate',
    mode: 'automated',
    risk: 'high',
  }
}

interface Dates {
  recordedOn?: string
  grantedOn?: string
  validTo?: string
}

/** QA root with a real store, a map and a schema 2 link, plus a schema 1 link to the first rule. */
function workspace(t: TestContext, rules: RuleSpec[], dates: Dates = {}) {
  const root = temporary(t, 'product-map-field-set-')
  const store = storeRules(root, rules, dates.recordedOn ?? day(), dates.validTo ?? day(1))
  const mapped = rules.filter((rule) => rule.mapped !== false)
  const criteria = mapped.map(criterionOf)
  const references = mapped.map(({ id }) => ({
    criterion: `criterion-${id}`,
    item: id,
    decision: `confirmed-${id}`,
    digest: present(store.digests.get(id)),
  }))
  const link = {
    blind: false,
    missionDigest: identity.missionDigest,
    originalDigest: identity.originalDigest,
    delivery,
    map: 'map.json',
  }
  const files: Record<string, Record<string, unknown>> = {
    'grant.json': { ...store.scope, asOf: dates.grantedOn ?? day() },
    'map.json': {
      schema: 1,
      delivery,
      criteria,
      bindings: [],
      observations: [],
      knowledge: { scopeFile: 'grant.json', references },
    },
    'link.json': { ...link, schema: 2, scopeFile: 'grant.json', operations: [API, OTHER_API] },
    'single.json': { ...link, schema: 1, request: 'request.json', api: API },
    'request.json': {
      schema: 1,
      blind: false,
      delivery,
      criterion: criteria[0]?.id,
      revision: 'r1',
      scopeFile: 'grant.json',
    },
  }
  /** Rewrite one file with some of its fields changed. Without fields, restore it. */
  const change = (name: string, patch: Record<string, unknown> = {}) =>
    save(join(root, name), { ...present(files[name]), ...patch })
  for (const name of Object.keys(files)) change(name)
  const resolve = (api = API, file = 'link.json') =>
    requiredResponseFields(root, file, { ...identity, api })
  return { root, store, criteria, references, change, resolve }
}

type Workspace = ReturnType<typeof workspace>

const approved = (fields: string[], schema = 2) => ({ status: 'approved', fields, schema })

test('every approved field of the measured operation is returned, one operation at a time', async (t) => {
  const lab = workspace(t, [
    TOTAL,
    STATE,
    { id: 'cart-owner', key: fieldKey('owner', OTHER_API), operation: OTHER_API },
  ])
  assert.deepEqual(await lab.resolve(), approved(['items[].total', 'state']))
  assert.deepEqual(await lab.resolve(OTHER_API), approved(['owner']))
})

test('an unapproved rule of another operation does not block the measured one', async (t) => {
  const pending = { id: 'cart-owner', key: fieldKey('owner', OTHER_API), operation: OTHER_API }
  const lab = workspace(t, [TOTAL, { ...pending, reviewed: false }])
  assert.deepEqual(await lab.resolve(), approved(['items[].total']))
  assert.deepEqual(await lab.resolve(OTHER_API), UNAVAILABLE)
})

test('criteria of another nature and longer paths stay out of the set', async (t) => {
  const lab = workspace(t, [
    TOTAL,
    { id: 'ordering' },
    { id: 'limit', key: 'page-limit', value: '50', reviewed: false },
    { id: 'archive', key: fieldKey('id', 'GET /orders/archive'), mapped: false, reviewed: false },
    { id: 'sample', kind: 'evidence', key: fieldKey('note'), mapped: false, reviewed: false },
    { id: 'optional', key: fieldKey('note'), value: 'optional', mapped: false },
  ])
  // The evidence and the rule disagree about "note", but no rule requires it.
  assert.deepEqual(await lab.resolve(), approved(['items[].total']))
})

test('two rules of the same field are joined only when both are approved', async (t) => {
  const twin = { ...TOTAL, id: 'total-twin' }
  assert.deepEqual(await workspace(t, [TOTAL, twin]).resolve(), approved(['items[].total']))
  const gaps: Partial<RuleSpec>[] = [{ reviewed: false }, { mapped: false }]
  for (const gap of gaps)
    assert.deepEqual(await workspace(t, [TOTAL, { ...twin, ...gap }]).resolve(), UNAVAILABLE)
})

test('one uncovered field rule refuses the whole set', async (t) => {
  const uncovered: [string, RuleSpec[]][] = [
    ['without a decision', [TOTAL, { ...STATE, reviewed: false }]],
    ['absent from the map', [TOTAL, { ...STATE, mapped: false }]],
    ['cited only by the screen', [TOTAL, { ...STATE, layer: 'frontend' }]],
    ['cited by another operation', [TOTAL, { ...STATE, operation: OTHER_API }]],
    ['naming another operation', [TOTAL, { ...STATE, key: fieldKey('state', OTHER_API) }]],
    ['without a field name', [TOTAL, { ...STATE, key: fieldKey('') }]],
    ['contradicted', [TOTAL, STATE, { ...STATE, id: 'loose', value: 'optional', mapped: false }]],
  ]
  for (const [name, rules] of uncovered)
    assert.deepEqual(await workspace(t, rules).resolve(), UNAVAILABLE, name)
})

test('an operation without any required field has no coverage to approve', async (t) => {
  assert.deepEqual(await workspace(t, [{ id: 'ordering' }]).resolve(), UNAVAILABLE)
})

test('a declared approval never replaces the decision', async (t) => {
  const lab = workspace(t, [TOTAL, { ...STATE, reviewed: false }])
  const criteria = lab.criteria.map((row) => ({ ...row, authority: 'approved', reviewer: 'anita' }))
  lab.change('map.json', { criteria })
  assert.deepEqual(await lab.resolve(), UNAVAILABLE)
})

test('a refutation or an unavailable source withdraws the whole set', async (t) => {
  const refuted = workspace(t, [TOTAL, STATE])
  assert.deepEqual(await refuted.resolve(), approved(['items[].total', 'state']))
  refuted.store.refute('state')
  assert.deepEqual(await refuted.resolve(), UNAVAILABLE)
  const losses: Partial<KnowledgeBatch>[] = [{ revoked: ['extra'] }, { unavailable: ['extra'] }]
  for (const loss of losses) {
    // Even a cited rule of another nature: its current version could be a field rule.
    const lab = workspace(t, [TOTAL, { id: 'ordering', source: 'extra' }])
    assert.deepEqual(await lab.resolve(), approved(['items[].total']))
    ingestKnowledge(lab.root, lab.store.scope, { items: [], ...loss })
    assert.deepEqual(await lab.resolve(), UNAVAILABLE, JSON.stringify(loss))
  }
})

test('an expired item cannot hide the loss of a current field dependency in the same source', async (t) => {
  const lab = workspace(t, [TOTAL])
  const old = { ...knowledgeItem({ id: 'a-ground', source: 'extra' }), validTo: day(-1) }
  const dependent = { ...knowledgeItem({ ...STATE, source: 'extra' }), derivedFrom: [old.id] }
  const saveItems = (items: KnowledgeItem[]) =>
    ingestKnowledge(lab.root, lab.store.scope, { items })
  saveItems([old])
  assert.deepEqual(await lab.resolve(), approved(['items[].total']))
  saveItems([old, dependent])
  assert.deepEqual(await lab.resolve(), UNAVAILABLE)
  saveItems([old, dependent, { ...old, id: 'z-expired' }])
  assert.deepEqual(await lab.resolve(), UNAVAILABLE)
})

test('the reference has to cite the exact rule version', async (t) => {
  const lab = workspace(t, [TOTAL, { id: 'ordering' }])
  for (const index of [0, 1]) {
    const references = lab.references.map((ref, position) =>
      position === index ? { ...ref, digest: 'c'.repeat(64) } : ref,
    )
    lab.change('map.json', { knowledge: { scopeFile: 'grant.json', references } })
    assert.deepEqual(await lab.resolve(), UNAVAILABLE)
  }
})

test('only a grant of today and a current approval count', async (t) => {
  assert.deepEqual(await workspace(t, [TOTAL], { grantedOn: day(1) }).resolve(), UNAVAILABLE)
  const past = { recordedOn: day(-2) }
  assert.deepEqual(await workspace(t, [TOTAL], past).resolve(), approved(['items[].total']))
  const expired = { ...past, validTo: day(-1) }
  assert.deepEqual(await workspace(t, [TOTAL], expired).resolve(), UNAVAILABLE)
  const backdated = { ...expired, grantedOn: day(-1) }
  assert.deepEqual(await workspace(t, [TOTAL], backdated).resolve(), UNAVAILABLE)
})

test('a blind or narrower grant closes the set', async (t) => {
  const lab = workspace(t, [TOTAL])
  for (const patch of [{ blind: true }, { sources: ['reviews'] }, { version: '3.2' }]) {
    lab.change('grant.json', patch)
    assert.deepEqual(await lab.resolve(), UNAVAILABLE)
  }
})

/** Changes that must be refused before the grant and the store are opened. */
const mismatches: [string, (lab: Workspace) => void][] = [
  ['blind link', ({ change }) => change('link.json', { blind: true })],
  ['unspecified blindness', ({ change }) => change('link.json', { blind: undefined })],
  ['unknown schema', ({ change }) => change('link.json', { schema: 3 })],
  ['schema as text', ({ change }) => change('link.json', { schema: '2' })],
  ['field of schema 1', ({ change }) => change('link.json', { api: API })],
  ['criterion in the link', ({ change }) => change('link.json', { criterion: 'criterion-total' })],
  ['another mission', ({ change }) => change('link.json', { missionDigest: '0'.repeat(64) })],
  ['another original', ({ change }) => change('link.json', { originalDigest: '0'.repeat(64) })],
  [
    'another delivery',
    ({ change }) =>
      change('link.json', { delivery: { ...delivery, components: { api: 'api-8' } } }),
  ],
  [
    'another product in both files',
    ({ change }) => {
      const other = { delivery: { ...delivery, product: 'carts-lab' } }
      change('link.json', other)
      change('map.json', other)
    },
  ],
  ['map outside the root', ({ change }) => change('link.json', { map: '../map.json' })],
  ['missing map', ({ change }) => change('link.json', { map: 'absent.json' })],
  ['scope outside the root', ({ change }) => change('link.json', { scopeFile: '../grant.json' })],
  ['another scope file', ({ change }) => change('link.json', { scopeFile: 'other.json' })],
  ['missing scope file', ({ change }) => change('link.json', { scopeFile: undefined })],
  ['invalid catalog', ({ change }) => change('map.json', { criteria: [{ id: 'x' }] })],
  ['map without knowledge', ({ change }) => change('map.json', { knowledge: undefined })],
  [
    'map without references',
    ({ change }) => change('map.json', { knowledge: { scopeFile: 'grant.json', references: [] } }),
  ],
  [
    'only screen criteria',
    ({ change, criteria }) =>
      change('map.json', { criteria: criteria.map((row) => ({ ...row, layer: 'frontend' })) }),
  ],
  [
    'only criteria of another operation',
    ({ change, criteria }) =>
      change('map.json', { criteria: criteria.map((row) => ({ ...row, operation: OTHER_API })) }),
  ],
]

const invalidOperations: unknown[] = [
  undefined,
  API,
  [],
  [OTHER_API],
  [API, API],
  ['GET /order'],
  ['GET /orders/'],
  ['get /orders'],
  [API, 'GET /orders/{id}'],
  [API, 'GET /orders/*'],
  [API, 'GET /orders/../carts'],
  [API, 'GET /orders?page=1'],
  [API, 'POST /orders'],
  [API, { api: OTHER_API }],
]

test('a link that does not match is refused without reading knowledge', async (t) => {
  const lab = workspace(t, [TOTAL])
  // Without the store and the grant, only a refusal that comes first can be "rejected".
  rmSync(join(lab.root, '.qa', 'knowledge'), { recursive: true })
  rmSync(join(lab.root, 'grant.json'))
  assert.deepEqual(await lab.resolve(), UNAVAILABLE)
  for (const [name, alter] of mismatches) {
    alter(lab)
    assert.deepEqual(await lab.resolve(), REJECTED, name)
    for (const file of ['link.json', 'map.json']) lab.change(file)
  }
  for (const operations of invalidOperations) {
    lab.change('link.json', { operations })
    assert.deepEqual(await lab.resolve(), REJECTED, JSON.stringify(operations))
  }
  lab.change('link.json')
  for (const api of ['GET /admin/orders', 'GET /orders/1', 'GET /'])
    assert.deepEqual(await lab.resolve(api), REJECTED, api)
  assert.deepEqual(await lab.resolve(API, '../link.json'), REJECTED)
  assert.deepEqual(await lab.resolve(API, 'absent.json'), REJECTED)
})

test('sessions and inventory are not read and nothing is written', async (t) => {
  const lab = workspace(t, [TOTAL])
  // Neither value is valid, so any attempt to interpret them would refuse the link.
  lab.change('map.json', { sessions: 'not read', inventory: 'not read' })
  const before = contents(lab.root)
  assert.deepEqual(await lab.resolve(), approved(['items[].total']))
  assert.deepEqual(contents(lab.root), before)
})

test('schema 1 still answers for its single criterion in both functions', async (t) => {
  const lab = workspace(t, [TOTAL, { ...STATE, reviewed: false }])
  const expected = { ...identity, api: API }
  const single = () => requiredResponseField(lab.root, 'single.json', expected)
  assert.deepEqual(await single(), { status: 'approved', field: 'items[].total' })
  assert.deepEqual(await lab.resolve(API, 'single.json'), approved(['items[].total'], 1))
  // The same map has a pending rule, which only the coverage of schema 2 has to notice.
  assert.deepEqual(await lab.resolve(), UNAVAILABLE)
  assert.deepEqual(await requiredResponseField(lab.root, 'link.json', expected), REJECTED)
  lab.change('single.json', { operations: [API] })
  assert.deepEqual(await single(), REJECTED)
  assert.deepEqual(await lab.resolve(API, 'single.json'), REJECTED)
  lab.change('single.json')
  lab.store.refute('total')
  assert.deepEqual(await single(), UNAVAILABLE)
  assert.deepEqual(await lab.resolve(API, 'single.json'), UNAVAILABLE)
})

test('a known source outage prevents a coverage claim even before its fields are mapped', async (t) => {
  for (const loss of [{ unavailable: ['extra'] }, { revoked: ['extra'] }]) {
    const lab = workspace(t, [TOTAL])
    assert.deepEqual(await lab.resolve(), approved(['items[].total']))
    ingestKnowledge(lab.root, lab.store.scope, { items: [], ...loss })
    assert.deepEqual(await lab.resolve(), UNAVAILABLE)
    // A targeted check of one approved field is still possible.
    assert.deepEqual(await lab.resolve(API, 'single.json'), approved(['items[].total'], 1))
  }
})
