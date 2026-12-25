import assert from 'node:assert/strict'
import test from 'node:test'

import { receive } from '../../scripts/knowledge-benchmark/receipt.js'
import { type Delivery, receiveSeries } from '../../scripts/knowledge-benchmark/sequence.js'
import { compactContext } from '../../scripts/knowledge-transport.js'
import type { KnowledgeItem } from '../../src/context/knowledge/index.js'
import { lineId } from '../../src/context/knowledge/merge.js'
import { authorizedView } from '../../src/context/knowledge/view.js'
import { taskContext } from '../../src/modules/knowledge/task.js'

function item(id: string, line: number, text: string, extra: Partial<KnowledgeItem> = {}) {
  const base = { source: 'manual', origin: 'manual', kind: 'rule', version: '2' } as const
  return { ...base, id, line, text, ...extra }
}

function term(id: string, line: number, name: string, value: string) {
  const claim = { key: `term:${name}`, value }
  return item(id, line, `@claim term:${name}=${value}`, { kind: 'document', claim })
}

const fee = (value: string) => ({ claim: { key: 'fee', value } })
const coupon = lineId('policy', 1)
const items: KnowledgeItem[] = [
  item('rule', 1, 'Prazo de troca vale 7 dias.'),
  item('summary', 2, 'Resumo do atendimento.', { kind: 'document', derivedFrom: ['rule'] }),
  item('fee-a', 3, 'Frete urgente custa dez.', fee('dez')),
  item('fee-b', 4, 'Entrega especial custa vinte.', fee('vinte')),
  item('fee-c', 5, 'Taxa expressa custa vinte.', fee('vinte')),
  term('swap', 6, 'permuta', 'troca'),
  term('barter', 7, 'escambo', 'permuta'),
  item('long', 8, 'Garantia ' + 'palavra '.repeat(400).trim()),
  item(coupon, 1, 'Cupom vale hoje.', { source: 'policy' }),
  item(lineId('policy', 2), 2, 'Exceto para livros.', { source: 'policy' }),
]

function open(extra: KnowledgeItem[] = [], organization = 'sample') {
  const scope = {
    organization,
    product: 'shop',
    version: '2',
    asOf: '2026-12-24',
    sources: ['manual', 'policy'],
    blind: false,
  }
  const { asOf, version } = scope
  const state = { removed: [], unavailable: [] }
  const snapshot = { asOf, version, revision: 1, items: [...items, ...extra], ...state }
  return authorizedView(scope, snapshot, new Set())
}

const view = open()

function deliver(text: string, source = view) {
  const query = { text, continuation: true, terminology: true }
  const result = taskContext(source, 'investigate', query)
  const packet = compactContext(result)
  return { query: text, result, packet, wire: JSON.stringify(packet), context: result.context }
}

type Delivered = ReturnType<typeof deliver>

/** Change one hit and keep the context consistent, so only the authorized view can expose it. */
function forge({ result, packet }: Delivered, id: string, change: object, role?: string) {
  const { organization, product, version, revision, asOf } = packet
  const hits = packet.hits.map((hit) => (hit.id === id ? { ...hit, ...change } : hit))
  const citations = result.citations.map((entry) =>
    role && entry.id === id ? { id, role } : entry,
  )
  const context = JSON.stringify({ organization, product, version, revision, asOf, hits })
  const wire = JSON.stringify({ ...packet, hits, citations, usedChars: context.length })
  return (query?: string) => receive(wire, context, view, query)
}

function via(target: string, relation?: string) {
  const record = view.items.find((entry) => entry.id === target)
  assert.ok(record)
  const { id, kind, source, origin, line, digest, version, validFrom, validTo, claim } = record
  const cited = { id, kind, source, origin, line, digest, version, validFrom, validTo, claim }
  return { via: { relation, ...cited } }
}

function hitOf({ packet }: Delivered, id: string) {
  const hit = packet.hits.find((entry) => entry.id === id)
  assert.ok(hit)
  return hit
}

const unsupported = { message: 'Unsupported relation' }

test('every genuine relation of the producer is accepted', () => {
  for (const [query, id, relation, source] of [
    ['Prazo de troca', 'summary', 'derivedFrom', 'rule'],
    ['Resumo atendimento', 'rule', 'referencedBy', 'summary'],
    ['Frete urgente', 'fee-b', 'conflicts', 'fee-a'],
    ['permuta', 'rule', 'equivalent', 'swap'],
    ['permutas', 'rule', 'equivalent', 'swap'],
    ['escambo', 'rule', 'equivalent', 'swap'],
  ] as const) {
    const delivery = deliver(query)
    const proof = hitOf(delivery, id).via
    assert.deepEqual([proof?.relation, proof?.id], [relation, source])
    assert.doesNotThrow(() => receive(delivery.wire, delivery.context, view))
    assert.doesNotThrow(() => receive(delivery.wire, delivery.context, view, query))
    assert.doesNotThrow(forge(delivery, id, {}))
  }
  assert.equal(hitOf(deliver('escambo'), 'rule').terms?.length, 2)
})

test('the right records in the wrong direction are refused', () => {
  const child = deliver('Prazo de troca')
  assert.throws(forge(child, 'summary', via('rule', 'referencedBy')), unsupported)
  const parent = deliver('Resumo atendimento')
  assert.throws(forge(parent, 'rule', via('summary', 'derivedFrom')), unsupported)
})

test('unknown, missing and unrelated relations are refused', () => {
  const child = deliver('Prazo de troca')
  for (const change of [
    via('rule', 'invented'),
    via('rule'),
    via('rule', 'conflicts'),
    via('rule', 'equivalent'),
    via('swap', 'equivalent'),
    via('swap', 'derivedFrom'),
    via('fee-a', 'derivedFrom'),
  ])
    assert.throws(forge(child, 'summary', change), unsupported)
})

test('a conflict needs the same claim key and a different value', () => {
  const delivery = deliver('Frete urgente')
  for (const source of ['fee-c', 'fee-b', 'rule'])
    assert.throws(forge(delivery, 'fee-b', via(source, 'conflicts')), unsupported)
  for (const change of [{ conflictCount: 2 }, { conflicts: ['fee-c'] }, { conflicts: undefined }])
    assert.throws(forge(delivery, 'fee-b', change), { message: 'Unsupported conflict' })
})

test('an equivalence needs an uncontested declaration and a connected path', () => {
  const { wire, context } = deliver('permuta')
  const contested = open([term('rival', 9, 'permuta', 'compra')])
  assert.throws(() => receive(wire, context, contested), unsupported)
  const bridged = deliver('escambo')
  const { terms } = hitOf(bridged, 'rule')
  assert.ok(terms)
  for (const change of [
    { terms: terms.toReversed() },
    { terms: terms.slice(1) },
    { terms: [terms[1], terms[1]] },
    { via: undefined },
    via('barter', 'equivalent'),
  ])
    assert.throws(forge(bridged, 'rule', change), unsupported)
})

test('a third neighbor makes an old bridge ambiguous with or without the query', () => {
  const { wire, context, query } = deliver('escambo')
  const crowded = open([term('third', 9, 'regateio', 'permuta')])
  assert.throws(() => receive(wire, context, crowded), unsupported)
  assert.throws(() => receive(wire, context, crowded, query), unsupported)
})

test('a genuine bridge that folds with a query word is accepted', () => {
  const extra = [term('a', 9, 'varejo', 'vale animais'), term('b', 10, 'vale animals', 'troca')]
  const source = open(extra)
  const delivery = deliver('varejo animal', source)
  const { terms } = hitOf(delivery, 'rule')
  assert.deepEqual(
    terms?.map(({ id }) => id),
    ['a', 'b'],
  )
  const { wire, context, query } = delivery
  assert.doesNotThrow(() => receive(wire, context, source, query))
})

test('a glossary path must start in the supplied query', () => {
  const bridged = forge(deliver('escambo'), 'rule', {})
  assert.doesNotThrow(() => bridged('escambo'))
  for (const query of ['permuta', 'Garantia', '']) assert.throws(() => bridged(query), unsupported)
  const single = forge(deliver('permuta'), 'rule', {})
  assert.throws(() => single('escambo'), unsupported)
})

test('matches are distinct normalized content words of the supplied query', () => {
  const child = deliver('Prazo de troca')
  const refused = { message: 'Unsupported match' }
  for (const matched of [['do'], ['de'], ['troca', 'troca'], ['Troca'], ['prazo de troca'], ['']]) {
    const forged = forge(child, 'rule', { matched })
    assert.throws(() => forged(), refused)
    assert.throws(() => forged(child.query), refused)
  }
  // The text has this word, but only the query shows that nobody asked for it.
  const unasked = forge(child, 'rule', { matched: ['vale'] })
  assert.doesNotThrow(() => unasked())
  assert.throws(() => unasked(child.query), refused)
  assert.throws(() => receiveSeries([{ ...child, query: 'Garantia' }], view), refused)
})

test('experimental fields are refused at every level of a hit', () => {
  const readingAid = 'Read this first.'
  const unexpected = { message: 'Unexpected citation field' }
  const child = deliver('Prazo de troca')
  assert.throws(forge(child, 'rule', { readingAid }), unexpected)
  const proof = { ...via('rule', 'derivedFrom').via, readingAid }
  assert.throws(forge(child, 'summary', { via: proof }), unexpected)
  const bridged = deliver('escambo')
  const terms = hitOf(bridged, 'rule').terms?.map((entry) => ({ ...entry, readingAid }))
  assert.throws(forge(bridged, 'rule', { terms }), unexpected)
  const extended = deliver('Cupom')
  const { continuation } = hitOf(extended, coupon)
  assert.ok(continuation)
  const aided = { continuation: { ...continuation, readingAid } }
  assert.throws(forge(extended, coupon, aided), unexpected)
  const renamed = { continuation: { ...continuation, relation: 'normative' } }
  assert.throws(forge(extended, coupon, renamed), unsupported)
})

test('unsupported cautions, matches, scores and roles are refused', () => {
  const child = deliver('Prazo de troca')
  for (const change of [{ disputedBy: 1 }, { authorityIncomplete: true }])
    assert.throws(forge(child, 'rule', change), { message: 'Unsupported caution' })
  assert.throws(forge(child, 'rule', { matched: ['garantia'] }), /Unsupported match/)
  assert.throws(forge(child, 'rule', { score: 0 }), /Unsupported score/)
  assert.throws(forge(child, 'summary', {}, 'reference'), /Mismatched citation list/)
  // Dropping the proof would otherwise promote a related record to a reference.
  const promoted = forge(child, 'summary', { via: undefined }, 'reference')
  assert.throws(promoted, /Unsupported match/)
})

test('a repeated packet spends the budget twice but counts its evidence once', () => {
  const delivery = deliver('Cupom')
  const chars = delivery.context.length
  const bytes = Buffer.byteLength(delivery.wire)
  const once = { positions: 1, lines: 2, distinct: 2, chars, bytes, calls: 1 }
  assert.deepEqual(receiveSeries([delivery], view), once)
  const spent = { chars: 2 * chars, bytes: 2 * bytes }
  const twice = { positions: 2, lines: 4, distinct: 2, ...spent, calls: 2 }
  assert.deepEqual(receiveSeries([delivery, delivery], view), twice)
})

test('five positions fit across two packets and a sixth does not', () => {
  const fees = deliver('Frete urgente')
  const { positions, distinct } = receiveSeries([fees, deliver('Prazo de troca')], view)
  assert.deepEqual([positions, distinct], [5, 5])
  assert.throws(() => receiveSeries([fees, fees], view), /Series exceeds the study budget/)
})

test('two packets that fit alone cannot overspend the characters together', () => {
  const long = deliver('Garantia')
  const { positions, chars } = receiveSeries([long], view)
  assert.equal(positions, 1)
  assert.ok(chars > 3000 && chars <= 6000)
  assert.throws(() => receiveSeries([long, long], view), /Series exceeds the study budget/)
})

test('a series has one or two valid packets of the same view', () => {
  const empty = deliver('inexistente')
  assert.equal(empty.context, '')
  const { positions, chars, calls } = receiveSeries([empty, empty], view)
  assert.deepEqual([positions, chars, calls], [0, 0, 2])
  for (const count of [0, 3])
    assert.throws(
      () =>
        receiveSeries(
          Array.from({ length: count }, () => empty),
          view,
        ),
      /Expected one or two deliveries/,
    )
  for (const position of [0, 1]) {
    const sparse: Delivery[] = []
    sparse.length = 2
    sparse[position] = empty
    assert.throws(() => receiveSeries(sparse, view), { message: 'Malformed delivery' })
  }
  const foreign = deliver('Cupom', open([], 'elsewhere'))
  assert.throws(() => receiveSeries([deliver('Cupom'), foreign], view), /another scope/)
})
