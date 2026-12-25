import assert from 'node:assert/strict'
import test from 'node:test'

import type { KnowledgeRecord, KnowledgeView } from '../../src/context/knowledge/index.js'
import type { Authority, Criterion, Delivery } from '../../src/contracts/product-map.js'
import {
  authorizedCriterion,
  prepareAuthorizedCriterion,
} from '../../src/modules/product-map/connections.js'

const organization = 'north'
const product = 'orders'
const version = '2.1'
const delivery: Delivery = {
  organization,
  product,
  version,
  environment: 'lab',
  profile: 'synthetic',
  components: {},
}
const digestOf = (id: string) => 'digest-' + id
const textOf = (id: string) => 'Statement of ' + id

function record(id: string, change: Partial<KnowledgeRecord> = {}): KnowledgeRecord {
  return {
    id,
    source: 'rules',
    kind: 'rule',
    origin: 'rules.md',
    line: 1,
    version,
    text: textOf(id),
    stale: false,
    digest: digestOf(id),
    ...change,
  }
}

function review(
  id: string,
  verdict: 'confirmed' | 'refuted',
  parents: string[],
  stale = false,
): KnowledgeRecord {
  return record(id, {
    kind: 'decision',
    stale,
    derivedFrom: parents,
    review: {
      organization,
      product,
      revision: 1,
      reviewedOn: '2026-01-05',
      author: 'operator',
      reviewer: 'auditor',
      verdict,
      reason: 'Synthetic assessment',
      references: parents.map((parent) => ({ id: parent, digest: digestOf(parent) })),
    },
  })
}

const view: KnowledgeView = {
  organization,
  product,
  version,
  asOf: '2026-01-05',
  revision: 1,
  items: [
    ...['first', 'second', 'contested', 'withheld', 'rival', 'other', 'paired'].map((id) =>
      record(id),
    ),
    record('expired', { stale: true }),
    record('document', { kind: 'document' }),
    review('yes', 'confirmed', ['first', 'second']),
    review('yes-contested', 'confirmed', ['contested']),
    review('no', 'refuted', ['contested']),
    review('yes-withheld', 'confirmed', ['withheld']),
    review('no-withheld', 'refuted', ['withheld'], true),
    review('yes-rival', 'confirmed', ['rival']),
    review('yes-paired', 'confirmed', ['paired', 'contested']),
    review('yes-expired', 'confirmed', ['expired']),
    review('old-yes', 'confirmed', ['first'], true),
  ],
  conflicts: [{ key: 'window', ids: ['rival', 'other'] }],
  gaps: [],
}

interface Case {
  item: string
  decision: string
  authority: Authority | null
  digest?: string
  expected?: string
}

/** Literal outcomes, in the order of the checks. The paired rule falls with its review. */
const cases: Case[] = [
  { item: 'first', decision: 'yes', authority: 'approved' },
  { item: 'second', decision: 'yes', authority: 'approved' },
  { item: 'absent', decision: 'yes', authority: null },
  { item: 'first', decision: 'yes', digest: 'another', authority: 'stale' },
  { item: 'expired', decision: 'yes-expired', authority: 'stale' },
  { item: 'first', decision: 'yes', expected: 'Another statement', authority: 'candidate' },
  { item: 'document', decision: 'yes', authority: 'candidate' },
  { item: 'rival', decision: 'yes-rival', authority: 'conflict' },
  { item: 'other', decision: 'absent', authority: 'conflict' },
  { item: 'first', decision: 'absent', authority: 'stale' },
  { item: 'first', decision: 'old-yes', authority: 'stale' },
  { item: 'first', decision: 'yes-contested', authority: 'candidate' },
  { item: 'withheld', decision: 'yes-withheld', authority: 'stale' },
  { item: 'contested', decision: 'yes-contested', authority: 'conflict' },
  { item: 'paired', decision: 'yes-paired', authority: 'conflict' },
]

function criterion(id: string, expected: string): Criterion {
  return {
    id,
    revision: 'r1',
    layer: 'backend',
    module: 'orders',
    area: 'listing',
    expected,
    source: 'rules.md',
    authority: 'candidate',
    mode: 'automated',
    risk: 'low',
  }
}

type Authorize = ReturnType<typeof prepareAuthorizedCriterion>

function assertCase(authorize: Authorize, entry: Case) {
  const { item, decision, authority } = entry
  const plain = criterion(item, entry.expected ?? textOf(item))
  const declared: Criterion = { ...plain, reviewer: 'declared' }
  const ref = { item, decision, digest: entry.digest ?? digestOf(item) }
  const wanted = authority && {
    ...plain,
    authority,
    ...(authority === 'approved' && { reviewer: 'auditor' }),
  }
  assert.deepEqual(authorize(ref, declared), wanted, `${item} by ${decision}`)
  assert.equal(declared.reviewer, 'declared')
}

test('one preparation gives every outcome in any order, as single calls do', () => {
  const before = structuredClone(view)
  const single: Authorize = (ref, row) => authorizedCriterion(view, delivery, ref, row)
  for (const order of [cases, cases.toReversed()]) {
    const prepared = prepareAuthorizedCriterion(view, delivery)
    for (const authorize of [prepared, prepared, single])
      for (const entry of order) assertCase(authorize, entry)
  }
  assert.deepEqual(view, before)
})

/** Count how often the collections of a view are read. */
function counted() {
  const reads = { total: 0 }
  const observed: KnowledgeView = {
    ...view,
    get items() {
      reads.total += 1
      return view.items
    },
    get conflicts() {
      reads.total += 1
      return view.conflicts
    },
  }
  return { observed, reads }
}

test('later criteria reuse the indexes of the first approved one', () => {
  const { observed, reads } = counted()
  const authorize = prepareAuthorizedCriterion(observed, delivery)
  assert.equal(reads.total, 0)
  const [first, ...others] = cases
  assert.ok(first)
  assertCase(authorize, first)
  const initial = reads.total
  assert.ok(initial > 0)
  for (const entry of others) assertCase(authorize, entry)
  assert.equal(reads.total, initial)
})

test('another preparation sees a new refutation instead of an earlier approval', () => {
  const [approved] = cases
  assert.ok(approved)
  assertCase(prepareAuthorizedCriterion(view, delivery), approved)
  const items = [...view.items, review('no-first', 'refuted', ['first'])]
  const renewed = prepareAuthorizedCriterion({ ...view, items }, delivery)
  assertCase(renewed, { ...approved, authority: 'conflict' })
})

test('a delivery outside the scope authorizes nothing and reads no record', () => {
  const { observed, reads } = counted()
  for (const change of [{ organization: 'south' }, { product: 'other' }, { version: '9' }]) {
    const authorize = prepareAuthorizedCriterion(observed, { ...delivery, ...change })
    for (const entry of cases) assertCase(authorize, { ...entry, authority: null })
  }
  assert.equal(reads.total, 0)
})
