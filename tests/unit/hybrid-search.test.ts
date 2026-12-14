import assert from 'node:assert/strict'
import test from 'node:test'

import type { KnowledgeRecord, KnowledgeView } from '../../src/context/knowledge/index.js'
import { digest } from '../../src/core/shared/hash.js'
import { searchKnowledge } from '../../src/modules/knowledge/index.js'

function record(id: string, text: string, extras: Partial<KnowledgeRecord> = {}): KnowledgeRecord {
  const item = {
    id,
    text,
    origin: 'manual.md',
    source: 'manual',
    kind: 'document' as const,
    line: 7,
    version: '2',
    stale: false,
    ...extras,
  }
  return { ...item, digest: digest(JSON.stringify(item)) }
}

function snapshot(...items: KnowledgeRecord[]): KnowledgeView {
  return {
    organization: 'aurora',
    product: 'gestao',
    version: '2',
    revision: 3,
    asOf: '2026-12-14',
    items,
    conflicts: [],
    gaps: [],
  }
}

const term = record('glossary', 'Vocabulário do produto', {
  claim: { key: 'term:desfazer pagamento', value: 'estorno' },
})
const rule = record('rule', 'O estorno é integral.', { kind: 'rule' })

test('a local phrase expansion cites the authorized definition and respects token boundaries', () => {
  const view = snapshot(term, rule, record('another', 'Estornou uma venda'))
  const result = searchKnowledge(view, { text: 'como desfazer pagamento?' })
  assert.deepEqual(
    result.hits.map((item) => item.id),
    ['rule'],
  )
  assert.equal(result.hits[0]?.via?.id, 'glossary')
  assert.equal(result.hits[0]?.via?.relation, 'equivalent')
  assert.equal(result.hits[0]?.digest, rule.digest)
  assert.equal(result.hits[0]?.origin, 'manual.md')
  assert.equal(result.hits[0]?.line, 7)
  assert.deepEqual(searchKnowledge(view, { text: 'desfazer pagamento', mode: 'lexical' }).hits, [])
  assert.deepEqual(searchKnowledge(view, { text: 'desfazer' }).hits, [])
  const reverse = snapshot(term, record('back', 'Desfazer pagamento exige conferência'))
  assert.equal(searchKnowledge(reverse, { text: 'estorno' }).hits[0]?.id, 'back')
})

test('a single documented relation reaches a cause or consequence without introducing transitive guesses', () => {
  const parent = record('original', 'Bloqueio do cupom após fechamento')
  const child = record('change', 'Crédito indisponível', {
    kind: 'release',
    derivedFrom: ['original'],
  })
  const grandchild = record('test', 'Conferência do carrinho', {
    kind: 'test',
    derivedFrom: ['change'],
  })
  const view = snapshot(parent, child, grandchild)
  const fromParent = searchKnowledge(view, { text: 'cupom' })
  assert.deepEqual(
    fromParent.hits.map((item) => item.id),
    ['original', 'change'],
  )
  assert.equal(fromParent.hits[1]?.via?.relation, 'derivedFrom')
  assert.equal(fromParent.hits[1]?.via?.id, 'original')
  const fromChild = searchKnowledge(view, { text: 'CREDITO' })
  assert.equal(fromChild.hits.find((item) => item.id === 'original')?.via?.relation, 'referencedBy')
  assert.equal(fromChild.hits.find((item) => item.id === 'test')?.via?.relation, 'derivedFrom')
  assert.equal(searchKnowledge(view, { text: 'carrinho', mode: 'lexical' }).hits.length, 1)
})

test('conflicting claims remain visible when the context contains only one position', () => {
  const first = record('first', 'Calcular comissão por categoria', {
    claim: { key: 'percentual', value: '4%' },
  })
  const second = record('second', 'Aplicar adicional', {
    claim: { key: 'percentual', value: '5%' },
  })
  const view = snapshot(first, second)
  view.conflicts = [{ key: 'percentual', ids: ['first', 'second'] }]
  const result = searchKnowledge(view, { text: 'comissao', limit: 1 })
  assert.deepEqual(result.conflicts, view.conflicts)
  assert.deepEqual(result.hits[0]?.conflicts, ['second'])
  assert.equal(result.hits[0]?.conflictCount, 1)
  assert.equal(result.omitted.limit, 1)
  assert.match(result.context, /second/)
  const full = searchKnowledge(view, { text: 'comissao' })
  assert.equal(full.hits[1]?.via?.relation, 'conflicts')
  assert.equal(full.hits[1]?.claim?.value, '5%')
})

test('a conflicting, stale or unofficial definition cannot silently broaden a query', () => {
  const conflict = record('other', 'Vocabulário alternativo', {
    claim: { key: 'term:desfazer pagamento', value: 'devolução' },
  })
  const view = snapshot(term, rule, conflict)
  view.conflicts = [{ key: 'term:desfazer pagamento', ids: ['glossary', 'other'] }]
  const blocked = searchKnowledge(view, { text: 'desfazer pagamento' })
  assert.deepEqual(blocked.hits, [])
  assert.deepEqual(blocked.conflicts, view.conflicts)
  const spelling = snapshot(term, rule, {
    ...conflict,
    claim: { key: 'term:DESFAZER PAGAMENTO', value: 'outro' },
  })
  assert.deepEqual(searchKnowledge(spelling, { text: 'desfazer pagamento' }).hits, [])
  const agreement = snapshot(term, rule, { ...term, id: 'copy' }, { ...conflict, stale: true })
  agreement.conflicts = [{ key: 'term:desfazer pagamento', ids: ['glossary', 'copy', 'other'] }]
  assert.equal(searchKnowledge(agreement, { text: 'desfazer pagamento' }).hits[0]?.id, 'rule')
  for (const entry of [
    { ...term, stale: true },
    { ...term, kind: 'ticket' as const },
  ]) {
    const result = searchKnowledge(snapshot(entry, rule), { text: 'desfazer pagamento' })
    assert.ok(!result.hits.some((item) => item.id === 'rule'))
  }
})

test('inactive or wrong-version sources never supply terms, relations or hidden identifiers', () => {
  const view = snapshot(
    record('active', 'Estorno', { validFrom: '2026-12-14', validTo: '2026-12-14' }),
    record('old', 'Estorno', { validTo: '2026-12-13' }),
    record('later', 'Estorno', { validFrom: '2026-12-15' }),
    record('wrong', 'Estorno', { version: '1' }),
    record('unavailable', 'Estorno', { stale: true }),
  )
  view.conflicts = [{ key: 'rate', ids: ['active', 'wrong'] }]
  view.gaps = [{ source: 'archive', reason: 'unavailable' }]
  const result = searchKnowledge(view, { text: 'estorno' })
  assert.equal(result.omitted.inactive, 4)
  assert.deepEqual(
    result.hits.map((row) => row.id),
    ['active'],
  )
  assert.deepEqual(result.gaps, view.gaps)
  assert.deepEqual(result.conflicts, [])
  assert.doesNotMatch(result.context, /wrong|unavailable|later/)
})

test('character budgets count serialized scope and citations, skip large excerpts and preserve exact boundaries', () => {
  const long = record('a', 'Tarifa ' + '🧾'.repeat(600))
  const short = record('b', 'Tarifa "simples"\\n')
  const reference = searchKnowledge(snapshot(short), { text: 'tarifa' })
  const view = snapshot(long, short)
  const fit = searchKnowledge(view, { text: 'tarifa', maxChars: reference.usedChars })
  assert.equal(fit.context, reference.context)
  assert.equal(fit.context.length, fit.usedChars)
  assert.equal(fit.omitted.budget, 1)
  const excluded = searchKnowledge(view, { text: 'tarifa', maxChars: reference.usedChars - 1 })
  assert.deepEqual(excluded.hits, [])
  assert.equal(excluded.context, '')
  assert.equal(excluded.usedChars, 0)
  assert.equal(excluded.omitted.budget, 2)
  const full = searchKnowledge(view, { text: 'tarifa' })
  assert.deepEqual(
    searchKnowledge(view, { text: 'tarifa', maxChars: full.usedChars }).hits,
    full.hits,
  )
  assert.equal(
    searchKnowledge(view, { text: 'tarifa', maxChars: full.usedChars - 1 }).hits.length,
    1,
  )
})

test('input order, punctuation, limits and unrelated data never create incidental matches', () => {
  const first = record('a', 'Preço mínimo')
  const second = record('b', 'Preço mínimo')
  const view = snapshot(second, first)
  const result = searchKnowledge(view, { text: 'preco MINIMO' })
  assert.deepEqual(
    result.hits.map((item) => item.id),
    ['a', 'b'],
  )
  assert.deepEqual(result, searchKnowledge(snapshot(first, second), { text: 'preco MINIMO' }))
  assert.equal(view.items[0]?.id, 'b')
  for (const text of ['o de a', '---', 'reembolso'])
    assert.equal(searchKnowledge(view, { text }).hits.length, 0)
  for (const options of [
    { limit: 0 },
    { maxChars: 0 },
    { maxChars: Infinity },
    { limit: 1.5 },
    { product: 'other' },
    { text: ' ' },
  ]) {
    assert.throws(() => searchKnowledge(view, { text: 'preço', ...options }))
  }
})

test('a minority claim stays visible when many sources agree with the strongest match', () => {
  const majority = Array.from({ length: 7 }, (_, index) =>
    record('A' + index, index === 0 ? 'Comissão' : 'Taxa usual', {
      claim: { key: 'rate', value: '5%' },
    }),
  )
  const minority = record('Z', 'Valor previsto', { claim: { key: 'rate', value: '10%' } })
  const view = snapshot(...majority, minority)
  view.conflicts = [{ key: 'rate', ids: view.items.map((item) => item.id) }]
  const result = searchKnowledge(view, { text: 'comissão', limit: 2 })
  assert.deepEqual(
    result.hits.map((hit) => hit.id),
    ['A0', 'Z'],
  )
  assert.deepEqual(result.hits[0]?.conflicts, ['Z'])
  assert.equal(result.hits[0]?.conflictCount, 1)
  assert.equal(result.hits[1]?.via?.relation, 'conflicts')
  assert.deepEqual(result.hits[1]?.conflicts, ['A0', 'A1', 'A2', 'A3', 'A4'])
  assert.equal(result.hits[1]?.conflictCount, 7)
  assert.deepEqual(result.conflicts, view.conflicts)
})
