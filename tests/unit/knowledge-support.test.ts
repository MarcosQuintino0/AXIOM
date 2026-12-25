import assert from 'node:assert/strict'
import test from 'node:test'

import type { KnowledgeRecord, KnowledgeView } from '../../src/context/knowledge/index.js'
import { lineId } from '../../src/context/knowledge/merge.js'
import { digest } from '../../src/core/shared/hash.js'
import { searchKnowledge } from '../../src/modules/knowledge/index.js'
import { taskContext } from '../../src/modules/knowledge/task.js'
import { present } from '../support/fixtures.js'

function managed(line: number, text: string, extras: Partial<KnowledgeRecord> = {}) {
  const item = {
    id: lineId(extras.source ?? 'manual', line),
    source: 'manual',
    origin: 'inputs/manual.md · app@r1',
    kind: 'rule' as const,
    line,
    version: '2',
    text,
    stale: false,
    ...extras,
  }
  const result: KnowledgeRecord = { ...item, digest: digest(JSON.stringify(item)) }
  return result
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

/** Refute the first record and cite the others as its ancestors. */
function refute(source: string, target: KnowledgeRecord, ...ancestors: KnowledgeRecord[]) {
  return managed(1, 'Parecer independente.', {
    source,
    kind: 'decision',
    derivedFrom: [target.id],
    validFrom: '2026-12-01',
    validTo: '2026-12-31',
    review: {
      organization: 'aurora',
      product: 'gestao',
      revision: 3,
      reviewedOn: '2026-12-01',
      author: 'operator',
      reviewer: 'auditor',
      verdict: 'refuted',
      reason: 'Synthetic reason',
      references: [target, ...ancestors].map((item) => ({ id: item.id, digest: item.digest })),
    },
  })
}

const rule = managed(4, 'Cancelar venda devolve o estoque após o marco inicial.')
const definition = managed(9, 'O marco inicial é a data de liberação.')
const summary = managed(1, 'Visão trimestral.', {
  source: 'notes',
  kind: 'document',
  derivedFrom: [rule.id],
})
const audit = refute('audits', summary, rule)
const query = { text: 'cancelar venda' }
const definitions = { ...query, definitions: true }
const reviews = { ...query, reviews: true }
const both = { ...definitions, reviews: true }

type Result = ReturnType<typeof searchKnowledge>

function supported({ hits }: Result) {
  return hits.filter((hit) => hit.support)
}

test('a term of a matched line brings its definition from an earlier or later line', () => {
  for (const line of [1, 30]) {
    const defined = managed(line, definition.text)
    const result = searchKnowledge(snapshot(rule, defined), definitions)
    assert.deepEqual(
      result.hits.map(({ id }) => id),
      [rule.id, defined.id],
    )
    const hit = present(result.hits[1])
    assert.deepEqual(hit.support, { relation: 'definition', anchor: rule.id })
    assert.deepEqual([hit.line, hit.digest, hit.text], [line, defined.digest, defined.text])
    assert.deepEqual([hit.score, hit.matched, hit.via], [0, [], undefined])
    assert.deepEqual(result.omitted.support, { budget: 0, limit: 0 })
    assert.equal(result.usedChars, result.context.length)
  }
})

const properties = [
  'O marco inicial é um campo obrigatório.',
  'O marco inicial é o campo obrigatório do formulário.',
  'O marco inicial é um campo que deve ser preenchido.',
  'O marco inicial é um dos requisitos da venda.',
  'O marco inicial é um direito do cliente.',
  'O marco inicial é uma informação opcional.',
  'O marco inicial é definido como obrigatório.',
  'O marco inicial corresponde a um campo obrigatório.',
  'Considera-se marco inicial um campo obrigatório.',
]

test('only sentences that explicitly define the term are accepted', () => {
  const accepted = [
    'Marco inicial significa data de liberação.',
    'Entende-se por marco inicial a data de liberação.',
    'Considera-se marco inicial o dia da liberação.',
    '- **Marco inicial** é definido como data de liberação.',
    'O "marco inicial" corresponde à data de liberação.',
    'O marco inicial é o primeiro dia útil do mês.',
    'O marco inicial é um campo que registra a data de liberação.',
    'O marco inicial é o direito de exigir a entrega.',
  ]
  const rejected = [
    'O marco inicial é obrigatório.',
    'O marco inicial é o mesmo.',
    'O marco inicial não é a data de liberação.',
    'O marco inicial é a data de liberação?',
    'Quando o marco inicial é a data de liberação, avise.',
    'O marco final é a data de liberação.',
    'Marco inicial: data de liberação.',
    'Considera-se o marco inicial a partir da liberação.',
    'O marco inicial é o  mesmo.',
    ...properties,
  ]
  const found = (text: string) =>
    supported(searchKnowledge(snapshot(rule, managed(9, text)), definitions)).length
  for (const text of accepted) assert.equal(found(text), 1, text)
  for (const text of rejected) assert.equal(found(text), 0, text)
})
test('a definition with another identity, validity or lineage is never used', () => {
  const variants: Partial<KnowledgeRecord>[] = [
    { stale: true },
    { version: '1' },
    { kind: 'document' },
    { origin: 'inputs/manual.md · app@r2' },
    { source: 'memo' },
    { id: 'curated' },
    { validTo: '2026-12-13' },
    { validFrom: '2026-12-10' },
    { claim: { key: 'start', value: 'release' } },
    { derivedFrom: [rule.id] },
  ]
  for (const extras of variants) {
    const view = snapshot(rule, managed(9, definition.text, extras))
    const result = searchKnowledge(view, definitions)
    assert.deepEqual(supported(result), [], JSON.stringify(extras))
    if (extras.claim) assert.equal(result.omitted.support?.withheld, 1)
    if (extras.derivedFrom) assert.ok(result.hits.some((hit) => hit.line === 9))
  }
})
test('conflicting definitions are ambiguous and a longer term hides a shorter one', () => {
  const rival = managed(12, 'O marco inicial é a data de assinatura.')
  const shorter = managed(13, 'O marco é a pedra do terreno.')
  const ambiguous = searchKnowledge(snapshot(rule, definition, rival, shorter), definitions)
  assert.deepEqual(supported(ambiguous), [])
  assert.deepEqual(ambiguous.omitted.support, { budget: 0, limit: 0, ambiguous: 1 })
  const longest = searchKnowledge(snapshot(rule, definition, shorter), definitions)
  assert.deepEqual(longest.omitted.support, { budget: 0, limit: 0 })
  assert.deepEqual(
    supported(longest).map(({ id }) => id),
    [definition.id],
  )
  const repeated = managed(20, definition.text)
  const same = searchKnowledge(snapshot(rule, repeated, definition), definitions)
  assert.deepEqual(
    supported(same).map(({ id }) => id),
    [definition.id],
  )
})
test('operators, signs and separators distinguish definitions, but typography does not', () => {
  const pairs = [
    ['> 10', '< 10'],
    ['+5', '-5'],
    ['1.5', '1,5'],
    ['10%', '10'],
  ]
  for (const pair of pairs) {
    const [first, second] = pair.map((value, index) =>
      managed(9 + index, `O marco inicial é o saldo ${value}.`),
    )
    const result = searchKnowledge(snapshot(rule, present(first), present(second)), definitions)
    assert.deepEqual(supported(result), [], pair.join(' and '))
    assert.equal(result.omitted.support?.ambiguous, 1, pair.join(' and '))
  }
  const { text } = definition
  for (const copy of [text.normalize('NFD'), text.toUpperCase(), text.replaceAll(' ', '  ')]) {
    const result = searchKnowledge(snapshot(rule, managed(12, copy), definition), definitions)
    assert.equal(supported(result)[0]?.id, definition.id, copy)
    assert.deepEqual(result.omitted.support, { budget: 0, limit: 0 }, copy)
  }
})
test('a property does not compete with a definition and an unknown rival is reported', () => {
  for (const text of properties) {
    const result = taskContext(snapshot(rule, definition, managed(12, text)), 'plan', definitions)
    assert.equal(result.hits.at(-1)?.id, definition.id, text)
    assert.equal(result.nextAction, 'design-scenarios', text)
  }
  const unknown = managed(12, 'O marco inicial é uma novidade.')
  const result = taskContext(snapshot(rule, definition, unknown), 'plan', definitions)
  assert.equal(result.hits.length, 1)
  assert.equal(result.omitted.support?.ambiguous, 1)
  assert.equal(result.nextAction, 'review-omissions')
})
test('an ambiguous term is counted once per scope and not when its rivals are visible', () => {
  const rival = managed(12, 'O marco inicial é a data de assinatura.')
  const ambiguous = (...items: KnowledgeRecord[]) =>
    searchKnowledge(snapshot(definition, rival, ...items), definitions).omitted.support?.ambiguous
  assert.equal(ambiguous(rule, managed(6, 'Cancelar venda altera o marco inicial.')), 1)
  const twoTerms = managed(4, 'Cancelar venda após o marco inicial gera estorno.')
  const refund = managed(20, 'O estorno é a devolução do valor.')
  const credit = managed(21, 'O estorno é o crédito em conta.')
  assert.equal(ambiguous(twoTerms, refund, credit), 2)
  const memo = [rule, definition, rival].map(({ line, text }) =>
    managed(line, text, { source: 'memo' }),
  )
  assert.equal(ambiguous(rule, ...memo), 2)
  const visible = { ...definitions, text: 'marco inicial' }
  const all = searchKnowledge(snapshot(rule, definition, rival), visible)
  assert.equal(all.hits.length, 3)
  assert.deepEqual(all.omitted.support, { budget: 0, limit: 0 })
})
test('a contested definition is withheld without exposing it, its copy or its rival', () => {
  const review = refute('audits', definition)
  const copy = managed(20, definition.text)
  const rival = managed(12, 'O marco inicial é a data de assinatura.')
  const views = [
    snapshot(rule, definition, review),
    snapshot(rule, definition, { ...review, stale: true }),
    snapshot(rule, definition, review, copy),
    snapshot(rule, definition, review, rival),
  ]
  for (const view of views) {
    for (const options of [definitions, both]) {
      const result = taskContext(view, 'plan', options)
      assert.deepEqual(
        result.hits.map(({ id }) => id),
        [rule.id],
      )
      assert.deepEqual(result.omitted.support, { budget: 0, limit: 0, withheld: 1 })
      assert.equal(result.nextAction, 'review-omissions')
      const output = JSON.stringify(result)
      for (const { id, text } of view.items.filter((item) => item.id !== rule.id))
        assert.ok(!output.includes(JSON.stringify(id)) && !output.includes(text), text)
    }
  }
})
test('a contested definition that matched the query is not also counted as withheld', () => {
  const view = snapshot(rule, definition, refute('audits', definition))
  const matching = { ...definitions, text: 'marco inicial' }
  const full = searchKnowledge(view, matching)
  assert.equal(full.hits.find(({ id }) => id === definition.id)?.disputedBy, 1)
  assert.deepEqual(full.omitted.support, { budget: 0, limit: 0 })
  const short = searchKnowledge(view, { ...matching, limit: 1 })
  assert.equal(short.omitted.limit, 2)
  assert.deepEqual(short.omitted.support, { budget: 0, limit: 0 })
})
test('a term never crosses punctuation or starts from a related or observational hit', () => {
  const split = managed(4, 'Cancelar venda exige marco, inicial ou final.')
  assert.deepEqual(supported(searchKnowledge(snapshot(split, definition), definitions)), [])
  const ticket = managed(4, rule.text, { kind: 'ticket' })
  const local = managed(9, definition.text, { kind: 'ticket' })
  assert.deepEqual(supported(searchKnowledge(snapshot(ticket, local), definitions)), [])
  const parent = managed(4, 'Estorno após o marco inicial.')
  const child = managed(1, 'Cancelar venda.', { source: 'other', derivedFrom: [parent.id] })
  const related = searchKnowledge(snapshot(parent, definition, child), definitions)
  assert.equal(related.hits.length, 2)
  assert.deepEqual(supported(related), [])
})
test('a missing refutation of a delivered summary is added without a further hop', () => {
  const counter = refute('counters', audit, summary, rule)
  const view = snapshot(rule, summary, audit, counter)
  const base = searchKnowledge(view, query)
  assert.deepEqual(
    base.hits.map(({ id }) => id),
    [rule.id, summary.id],
  )
  const result = searchKnowledge(view, reviews)
  assert.deepEqual(result.hits.slice(0, 2), base.hits)
  const [review, ...rest] = supported(result)
  assert.deepEqual(rest, [])
  assert.equal(review?.id, audit.id)
  assert.equal(review?.review?.verdict, 'refuted')
  assert.equal(review?.disputedBy, 1)
  assert.deepEqual(review?.support, { relation: 'review', anchor: summary.id })
})
test('inactive, foreign, altered or incompletely cited reviews are not added', () => {
  const review = present(audit.review)
  const altered = review.references.map(({ id }) => ({ id, digest: digest('altered') }))
  const partial = review.references.filter(({ id }) => id === summary.id)
  const variants: KnowledgeRecord[] = [
    { ...audit, stale: true },
    { ...audit, version: '1' },
    { ...audit, validTo: '2026-12-13' },
    { ...audit, review: { ...review, verdict: 'confirmed' } },
    { ...audit, review: { ...review, product: 'other' } },
    { ...audit, review: { ...review, references: altered } },
    { ...audit, review: { ...review, references: partial } },
    { ...audit, derivedFrom: [summary.id, 'absent'] },
  ]
  for (const item of variants) {
    const result = searchKnowledge(snapshot(rule, summary, item), reviews)
    assert.deepEqual(supported(result), [], JSON.stringify(item))
  }
})
test('the refutation of an undelivered summary stays out', () => {
  const result = searchKnowledge(snapshot(rule, summary, audit), { ...reviews, limit: 1 })
  assert.deepEqual(
    result.hits.map(({ id }) => id),
    [rule.id],
  )
  assert.equal(result.hits[0]?.disputedDerivatives, 1)
  assert.equal(result.omitted.limit, 1)
  assert.deepEqual(result.omitted.support, { budget: 0, limit: 0 })
})
test('a refuted continuation is a delivered record and is not repeated', () => {
  const exception = managed(5, 'Exceto pedido faturado.')
  const review = refute('audits', exception)
  const view = snapshot(rule, exception, review)
  assert.deepEqual(supported(searchKnowledge(view, reviews)), [])
  const result = searchKnowledge(view, { ...reviews, continuation: true })
  assert.equal(result.hits[0]?.continuation?.id, exception.id)
  assert.deepEqual(
    supported(result).map(({ id, support }) => [id, support?.anchor]),
    [[review.id, exception.id]],
  )
  assert.equal(result.usedChars, result.context.length)
})
test('both options prefer reviews and count the definition that exceeds the limit', () => {
  const view = snapshot(rule, definition, summary, audit)
  const relations = (result: Result) => supported(result).map(({ support }) => support?.relation)
  assert.deepEqual(relations(searchKnowledge(view, both)), ['review', 'definition'])
  assert.deepEqual(relations(searchKnowledge(view, definitions)), ['definition'])
  assert.deepEqual(relations(searchKnowledge(view, reviews)), ['review'])
  const limited = searchKnowledge(view, { ...both, limit: 3 })
  assert.deepEqual(relations(limited), ['review'])
  assert.equal(limited.omitted.limit, 0)
  assert.deepEqual(limited.omitted.support, { budget: 0, limit: 1 })
})
test('the exact budget fits a support and one character less counts it', () => {
  const view = snapshot(rule, definition)
  const full = searchKnowledge(view, definitions)
  const exact = searchKnowledge(view, { ...definitions, maxChars: full.usedChars })
  assert.equal(exact.context, full.context)
  const short = searchKnowledge(view, { ...definitions, maxChars: full.usedChars - 1 })
  assert.equal(short.context, searchKnowledge(view, query).context)
  assert.equal(short.omitted.budget, 0)
  assert.deepEqual(short.omitted.support, { budget: 1, limit: 0 })
})
test('no limit or budget lets a support displace a ranked hit or exceed the maximum', () => {
  const view = snapshot(
    rule,
    managed(5, 'Exceto pedido "faturado" 🧾.'),
    definition,
    summary,
    audit,
  )
  const options = { ...query, continuation: true }
  const total = searchKnowledge(view, { ...both, ...options }).usedChars
  for (const limit of [1, 3, 5]) {
    for (let maxChars = 1; maxChars <= total; maxChars++) {
      const base = searchKnowledge(view, { ...options, limit, maxChars })
      const result = searchKnowledge(view, { ...both, ...options, limit, maxChars })
      assert.deepEqual(result.hits.slice(0, base.hits.length), base.hits)
      assert.equal(supported(result).length, result.hits.length - base.hits.length)
      assert.ok(result.hits.length <= limit)
      assert.ok(result.context.length <= maxChars)
      assert.equal(result.usedChars, result.context.length)
    }
  }
})
test('a ranked review skipped by budget is charged once or returned in a smaller form', () => {
  const direct = refute('audits', rule)
  const view = snapshot(rule, direct)
  const base = searchKnowledge(view, query)
  assert.equal(base.hits.length, 2)
  assert.deepEqual(searchKnowledge(view, reviews).hits, base.hits)
  const maxChars = base.usedChars - 1
  assert.equal(searchKnowledge(view, { ...query, maxChars }).omitted.budget, 1)
  const compact = searchKnowledge(view, { ...reviews, maxChars })
  assert.equal(supported(compact)[0]?.id, direct.id)
  assert.equal(compact.omitted.budget, 0)
  const single = searchKnowledge(view, { ...query, limit: 1 }).usedChars
  const omitted = searchKnowledge(view, { ...reviews, maxChars: single }).omitted
  assert.equal(omitted.budget, 1)
  assert.deepEqual(omitted.support, { budget: 0, limit: 0 })
})
test('a task cites a definition as related and reports the one that did not fit', () => {
  const view = snapshot(rule, definition)
  const result = taskContext(view, 'plan', definitions)
  assert.deepEqual(result.citations, [
    { id: rule.id, role: 'reference' },
    { id: definition.id, role: 'related' },
  ])
  assert.equal(result.nextAction, 'design-scenarios')
  const base = taskContext(view, 'plan', query)
  for (const bound of [{ limit: 1 }, { maxChars: base.usedChars }]) {
    const short = taskContext(view, 'plan', { ...definitions, ...bound })
    assert.equal(short.context, base.context)
    assert.equal(short.nextAction, 'review-omissions')
  }
  const disputed = taskContext(snapshot(rule, summary, audit), 'investigate', reviews)
  assert.equal(disputed.citations.at(-1)?.role, 'review')
  assert.equal(disputed.nextAction, 'review-refutation')
})
test('disabled options and lexical mode keep the previous output', () => {
  const view = snapshot(rule, definition, summary, audit)
  const base = searchKnowledge(view, query)
  const disabled = { definitions: false, reviews: false, terminology: false }
  assert.deepEqual(searchKnowledge(view, { ...query, ...disabled }), base)
  assert.deepEqual(Object.keys(base.omitted), ['inactive', 'budget', 'limit'])
  assert.doesNotMatch(base.context, /"support"|liberação/)
  const lexical = searchKnowledge(view, { ...query, mode: 'lexical' })
  assert.deepEqual(searchKnowledge(view, { ...both, mode: 'lexical' }), lexical)
})
test('each new option accepts only booleans', () => {
  for (const name of ['definitions', 'reviews', 'terminology']) {
    for (const value of ['true', 1, null]) {
      const invalid = { ...query }
      Object.assign(invalid, { [name]: value })
      assert.throws(
        () => searchKnowledge(snapshot(rule), invalid),
        new RegExp('Expected a boolean ' + name + ' option'),
      )
    }
  }
})
