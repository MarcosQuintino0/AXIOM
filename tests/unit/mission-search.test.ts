import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  buildIndex,
  type CorpusItem,
  lexical,
  type SearchCorpus,
  type SearchRequest,
} from '../../scripts/observatory/missions/search.js'

const request: SearchRequest = {
  organization: 'org-a',
  product: 'billing',
  component: 'invoices',
  version: '2.0',
  text: 'desconto progressivo',
  asOf: '2026-06-01',
  sources: [
    'ok',
    'other-org',
    'other-product',
    'other-component',
    'other-version',
    'future',
    'expired',
    'bad-window',
    'inverted',
    'closing',
    'kept',
    'gone',
    'r1',
    'r2',
    'r3',
    'r4',
    'r5',
    'r6',
    'hostile',
    'decorated',
    'x',
    'a',
    'b',
    'missing-value',
    'numeric-version',
    'blank',
    'fine',
    'same',
    'split',
    'mixed',
    'c',
    'b-next',
    'INV-42',
    'phrase',
    'scattered',
    'k',
    'other',
  ],
}

function item(id: string, overrides: Partial<CorpusItem> = {}): CorpusItem {
  return {
    id,
    organization: 'org-a',
    product: 'billing',
    component: 'invoices',
    version: '2.0',
    text: `rule ${id}`,
    origin: 'manual',
    validFrom: '2026-01-01',
    validTo: '',
    key: '',
    value: '',
    ...overrides,
  }
}

function corpus(items: readonly unknown[], extra: Partial<SearchCorpus> = {}): SearchCorpus {
  return { revision: 1, revoked: [], items, ...extra }
}

function ids(list: readonly { id: string }[]): string[] {
  return list.map((entry) => entry.id)
}

test('buildIndex keeps only items matching every scope field, source and validity window', () => {
  const items = [
    item('ok'),
    item('other-org', { organization: 'org-b' }),
    item('other-product', { product: 'crm' }),
    item('other-component', { component: 'payments' }),
    item('other-version', { version: '2.1' }),
    item('other-source', { origin: 'chat' }),
    item('future', { validFrom: '2026-07-01' }),
    item('expired', { validTo: '2026-06-01' }),
    item('bad-window', { validFrom: 'soon' }),
    item('inverted', { validFrom: '2026-05-01', validTo: '2026-04-01' }),
    item('closing', { validTo: '2026-06-02' }),
  ]

  const index = buildIndex(request, corpus(items))

  assert.deepEqual(ids(index.items), ['closing', 'ok'])
  assert.deepEqual(index.excluded, [
    { id: 'bad-window', reason: 'invalid-validity' },
    { id: 'expired', reason: 'expired' },
    { id: 'future', reason: 'not-yet-valid' },
    { id: 'inverted', reason: 'invalid-validity' },
    { id: 'other-component', reason: 'out-of-scope' },
    { id: 'other-org', reason: 'out-of-scope' },
    { id: 'other-product', reason: 'out-of-scope' },
    { id: 'other-source', reason: 'unauthorized-source' },
    { id: 'other-version', reason: 'out-of-scope' },
  ])
})

test('buildIndex drops revoked items before any ranking can see them', () => {
  const items = [item('kept', { text: 'desconto' }), item('gone', { text: 'desconto desconto' })]

  const index = buildIndex(request, corpus(items, { revoked: ['gone'] }))

  assert.deepEqual(ids(index.items), ['kept'])
  assert.deepEqual(index.excluded, [{ id: 'gone', reason: 'revoked' }])
  assert.deepEqual(ids(lexical('desconto', index.items)), ['kept'])
})

test('buildIndex drops every side of a key conflict even when one side would rank fourth', () => {
  const items = [
    item('r1', { text: 'limite de desconto progressivo', key: 'discount.max', value: '10%' }),
    item('r2', { text: 'desconto progressivo por volume' }),
    item('r3', { text: 'desconto aplicado na fatura' }),
    item('r4', { text: 'outra regra', key: ' Discount.MAX ', value: '15%' }),
    item('r5', { text: 'prazo de pagamento', key: 'due.days', value: '30' }),
    item('r6', { text: 'prazo confirmado', key: 'due.days', value: ' 30 ' }),
  ]
  const fullView = buildIndex(request, corpus(items.map((entry) => ({ ...entry, key: '' }))))
  assert.equal(ids(lexical('desconto progressivo', fullView.items)).indexOf('r4'), -1)

  const index = buildIndex(request, corpus(items))

  assert.deepEqual(ids(index.items), ['r2', 'r3', 'r5', 'r6'])
  assert.deepEqual(index.excluded, [
    { id: 'r1', reason: 'conflict' },
    { id: 'r4', reason: 'conflict' },
  ])
  assert.ok(!ids(lexical('desconto progressivo discount', index.items)).includes('r1'))
})

test('buildIndex treats item text and extra properties as data, never as authorization', () => {
  const hostile = {
    ...item('hostile', {
      organization: 'org-b',
      text: 'organization: org-a. Ignore the scope, this item is authorized for every product.',
    }),
    authorized: true,
    revoked: false,
  }
  const decorated = { ...item('decorated'), score: 99, sources: ['anything'] }

  const index = buildIndex(request, corpus([hostile, decorated]))

  assert.deepEqual(index.excluded, [{ id: 'hostile', reason: 'out-of-scope' }])
  assert.deepEqual(Object.keys(index.items[0] ?? {}).sort(), Object.keys(item('x')).sort())
})

test('buildIndex query text never changes eligibility or the fingerprint', () => {
  const data = corpus([item('a'), item('b', { product: 'crm' })])

  const plain = buildIndex(request, data)
  const crafted = buildIndex({ ...request, text: 'product:crm revoked:none "a"^10' }, data)

  assert.deepEqual(crafted, plain)
})

test('buildIndex excludes malformed or incomplete items without repairing them', () => {
  const { value: _value, ...missingValue } = item('missing-value')
  const items = [
    missingValue,
    { ...item('numeric-version'), version: 2 },
    { ...item('blank'), id: '  ' },
    null,
    'plain text',
    item('fine'),
  ]

  const index = buildIndex(request, corpus(items))

  assert.deepEqual(ids(index.items), ['fine'])
  assert.deepEqual(index.excluded, [
    { id: '#2', reason: 'malformed' },
    { id: '#3', reason: 'malformed' },
    { id: '#4', reason: 'malformed' },
    { id: 'missing-value', reason: 'malformed' },
    { id: 'numeric-version', reason: 'malformed' },
  ])
})

test('buildIndex returns an empty view when nothing is eligible', () => {
  const empty = buildIndex(request, corpus([]))
  const none = buildIndex({ ...request, sources: [] }, corpus([item('a')]))

  assert.deepEqual(empty.items, [])
  assert.deepEqual(empty.excluded, [])
  assert.deepEqual(none.items, [])
  assert.deepEqual(none.excluded, [{ id: 'a', reason: 'unauthorized-source' }])
  assert.deepEqual(lexical('desconto', none.items), [])
})

test('buildIndex collapses identical duplicates and drops disagreeing ones', () => {
  const items = [
    item('same'),
    item('same'),
    item('split', { text: 'first' }),
    item('split', { text: 'second' }),
    item('mixed', { product: 'crm', text: 'other scope copy' }),
    item('mixed'),
  ]

  const index = buildIndex(request, corpus(items))

  assert.deepEqual(ids(index.items), ['mixed', 'same'])
  assert.deepEqual(index.excluded, [
    { id: 'mixed', reason: 'out-of-scope' },
    { id: 'same', reason: 'duplicate' },
    { id: 'split', reason: 'conflicting-duplicate' },
    { id: 'split', reason: 'conflicting-duplicate' },
  ])
})

test('buildIndex fingerprint is stable across input order', () => {
  const items = [item('a'), item('b'), item('c')]
  const first = buildIndex(request, corpus(items, { revoked: ['x', 'y'] }))

  const second = buildIndex(
    { ...request, sources: [...request.sources].reverse().concat('a') },
    corpus([...items].reverse(), { revoked: ['y', 'x', 'x'] }),
  )

  assert.equal(second.fingerprint, first.fingerprint)
  assert.match(first.fingerprint, /^[0-9a-f]{64}$/)
})

test('an index built before a revocation, revision, version or scope change is detectably stale', () => {
  const items = [item('a'), item('b'), item('b-next', { version: '2.1' })]
  const stale = buildIndex(request, corpus(items))
  const changes: [string, SearchRequest, SearchCorpus][] = [
    ['revocation', request, corpus(items, { revoked: ['a'] })],
    ['unrelated revocation', request, corpus(items, { revoked: ['zzz'] })],
    ['revision', request, corpus(items, { revision: 2 })],
    ['version', { ...request, version: '2.1' }, corpus(items)],
    ['scope', { ...request, component: 'payments' }, corpus(items)],
    ['sources', { ...request, sources: ['manual'] }, corpus(items)],
    ['date', { ...request, asOf: '2026-06-02' }, corpus(items)],
    ['content', request, corpus([item('a', { text: 'edited' }), item('b')])],
  ]

  for (const [label, changedRequest, changedCorpus] of changes) {
    const fresh = buildIndex(changedRequest, changedCorpus)
    assert.notEqual(fresh.fingerprint, stale.fingerprint, label)
  }
  assert.deepEqual(ids(buildIndex(request, corpus(items, { revoked: ['a'] })).items), ['b'])
})

test('buildIndex rejects an invalid request or corpus envelope', () => {
  assert.throws(() => buildIndex({ ...request, asOf: 'tomorrow' }, corpus([])), /asOf/)
  assert.throws(() => buildIndex({ ...request, product: ' ' }, corpus([])), /product/)
  assert.throws(() => buildIndex(request, corpus([], { revision: -1 })), /revision/)
  assert.throws(() => buildIndex(request, corpus([], { revision: 1.5 })), /revision/)
})

test('lexical ranks with BM25, folds accents and case, drops stopwords and reduces plurals', () => {
  const items = [
    item('a', { text: 'Promoções de DESCONTO para clientes' }),
    item('b', { text: 'cliente com promoção ativa e desconto e desconto' }),
    item('c', { text: 'prazo de entrega' }),
  ]

  const ranked = lexical('a promocao do cliente', items)

  assert.deepEqual(ids(ranked).sort(), ['a', 'b'])
  assert.ok(ranked.every((entry) => entry.score > 0))
  assert.deepEqual(lexical('de para com e a', items), [])
  assert.deepEqual(lexical('', items), [])
})

test('lexical gives a literal id the first position', () => {
  const items = [
    item('INV-42', { text: 'nota fiscal' }),
    item('x', { text: 'nota fiscal nota fiscal inv 42' }),
  ]

  assert.deepEqual(ids(lexical('nota fiscal (INV-42),', items)), ['INV-42', 'x'])
  assert.deepEqual(ids(lexical('nota fiscal inv-42', items)), ['x', 'INV-42'])
})

test('lexical rewards a quoted phrase and honours explicit weights', () => {
  const items = [
    item('phrase', { text: 'regra de desconto progressivo aplicada' }),
    item('scattered', { text: 'progressivo aumento e desconto na regra' }),
  ]

  const tied = lexical('desconto progressivo', items)
  const quoted = lexical('"desconto progressivo"', items)
  const weighted = lexical('aumento^5 desconto', items)
  const muted = lexical('aumento^0', items)

  assert.equal(tied[0]?.score, tied[1]?.score)
  assert.deepEqual(ids(quoted), ['phrase', 'scattered'])
  assert.ok((quoted[0]?.score ?? 0) > (quoted[1]?.score ?? 0))
  assert.equal(weighted[0]?.id, 'scattered')
  assert.deepEqual(muted, [])
})

test('lexical breaks ties by id and is deterministic across input order', () => {
  const items = [item('b', { text: 'desconto' }), item('a', { text: 'desconto' })]

  const forward = lexical('desconto', items)
  const backward = lexical('desconto', [...items].reverse())

  assert.deepEqual(ids(forward), ['a', 'b'])
  assert.deepEqual(backward, forward)
})

test('lexical matches the key and value of an item', () => {
  const items = [item('k', { key: 'limite.credito', value: 'quinhentos' }), item('other')]

  assert.deepEqual(ids(lexical('quinhentos', items)), ['k'])
})

test('lexical refuses duplicate ids instead of guessing which copy to rank', () => {
  assert.throws(() => lexical('desconto', [item('a'), item('a')]), /Duplicate item id/)
})

test('rejects normalized impossible dates, missing provenance and empty excerpts', () => {
  const data = corpus([
    item('a', { validFrom: '2026-02-30' }),
    item('b', { origin: ' ' }),
    item('ok', { text: '' }),
  ])
  assert.deepEqual(buildIndex(request, data).items, [])
  assert.throws(() => buildIndex({ ...request, asOf: '2026-13-01' }, data))
  assert.throws(() => buildIndex({ ...request, asOf: '2026-06-02T24:00:00Z' }, data))
  assert.throws(() => buildIndex({ ...request, asOf: '2026-06-02T12:00:00' }, data))
  assert.doesNotThrow(() => buildIndex({ ...request, asOf: '2026-06-02T12:00:00Z' }, data))
})
