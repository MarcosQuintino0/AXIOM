import assert from 'node:assert/strict'
import test from 'node:test'

import type {
  KnowledgeItem,
  KnowledgeRecord,
  KnowledgeScope,
  KnowledgeView,
} from '../../src/context/knowledge/index.js'
import { authorizedView } from '../../src/context/knowledge/view.js'
import { searchKnowledge } from '../../src/modules/knowledge/index.js'
import { rank } from '../../src/modules/knowledge/rank.js'

const scope: KnowledgeScope = {
  organization: 'aurora',
  product: 'gestao',
  version: '2',
  asOf: '2026-12-14',
  sources: ['manual'],
  blind: false,
}

function line(id: string, text: string, extras: Partial<KnowledgeItem> = {}): KnowledgeItem {
  return {
    id,
    text,
    source: 'manual',
    origin: 'manual.md',
    kind: 'document',
    line: 1,
    version: '2',
    ...extras,
  }
}

function term(id: string, name: string, value: string, extras: Partial<KnowledgeItem> = {}) {
  return line(id, 'Vocabulário', { claim: { key: 'term:' + name, value }, ...extras })
}

/** Project through the real grant, so conflicts and hidden sources behave as in production. */
function grant(items: KnowledgeItem[], unavailable: string[] = []): KnowledgeView {
  const { asOf, version } = scope
  const snapshot = { asOf, version, revision: 1, items, removed: [], unavailable }
  return authorizedView(scope, snapshot, new Set())
}

function search(view: KnowledgeView, text: string) {
  return rank(view, text, 'hybrid', true).candidates
}

function ids(rows: { item: KnowledgeRecord }[]) {
  return rows.map((row) => row.item.id)
}

const undo = term('undo', 'desfazer pagamento', 'estorno')
const refund = term('refund', 'estorno', 'devolução')
const target = line('target', 'Devolução ocorre em cinco dias', { kind: 'rule' })

test('a natural question follows two declarations and keeps both sources in order', () => {
  const view = grant([refund, undo, target])
  const [hit, ...others] = search(view, 'Como desfazer um pagamento?')
  assert.deepEqual(others, [])
  assert.equal(hit?.item.id, 'target')
  assert.deepEqual(
    hit?.terms?.map((item) => item.id),
    ['undo', 'refund'],
  )
  assert.equal(hit?.proof?.relation, 'equivalent')
  assert.equal(hit?.proof?.record.id, 'refund')
  assert.equal(hit?.terms?.[0]?.digest, view.items.find((item) => item.id === 'undo')?.digest)
})

test('two hops work backwards and through a shared meaning', () => {
  const back = grant([undo, refund, line('back', 'Desfazer o pagamento exige conferência')])
  for (const text of ['devolução', 'Quais devoluções?'])
    assert.deepEqual(
      search(back, text)[0]?.terms?.map((item) => item.id),
      ['refund', 'undo'],
    )
  const shared = grant([undo, term('synonym', 'devolução', 'estorno'), target])
  assert.deepEqual(
    search(shared, 'desfazer pagamento')[0]?.terms?.map((item) => item.id),
    ['undo', 'synonym'],
  )
})

test('one hop accepts inflection and contractions without a two-hop trace', () => {
  const view = grant([
    term('cancel', 'cancelamento de venda', 'estorno'),
    line('rule', 'O estorno é integral'),
    line('note', 'Uma venda por dia'),
  ])
  const hit = search(view, 'quando ocorre o cancelamento das vendas?').find(
    (row) => row.item.id === 'rule',
  )
  assert.equal(hit?.proof?.record.id, 'cancel')
  assert.equal(hit?.terms, undefined)
})

test('regular plurals match their attested singular in both directions', () => {
  const pairs = [
    ['cupom', 'cupons'],
    ['devolução', 'devoluções'],
    ['canal', 'canais'],
    ['papel', 'papéis'],
    ['perfil', 'perfis'],
    ['valor', 'valores'],
    ['nota', 'notas'],
    ['policy', 'policies'],
  ]
  for (const [singular = '', plural = ''] of pairs) {
    for (const [query, text] of [
      [singular, plural],
      [plural, singular],
    ] as const) {
      const [hit] = search(grant([line('found', text + ' registrado')]), query)
      assert.equal(hit?.item.id, 'found', query + ' -> ' + text)
      assert.equal(hit?.proof, undefined)
      assert.ok(hit && hit.score < 1)
      assert.equal(hit?.matched.length, 1)
    }
  }
})

test('short, ambiguous and merely similar words are not folded', () => {
  for (const [query, text] of [
    ['país', 'pai'],
    ['bens', 'bem'],
    ['estorno', 'estornou'],
    ['process', 'proces'],
    ['cores', 'cor e core'],
  ] as const)
    assert.deepEqual(search(grant([line('other', text)]), query), [], query)
})

test('conflicting declarations never form a path in either direction', () => {
  const dispute = term('dispute', 'estorno', 'cancelamento')
  const view = grant([undo, refund, dispute, target, line('other', 'Cancelamento imediato')])
  assert.equal(view.conflicts.length, 1)
  for (const text of ['desfazer pagamento', 'estorno', 'estornos'])
    assert.deepEqual(search(view, text), [], text)
  const reversed = grant([undo, refund, dispute, line('undoing', 'Desfazer pagamento')])
  assert.deepEqual(search(reversed, 'devolução'), [])
  const [warning] = rank(view, 'estornos', 'hybrid', true).warnings
  assert.deepEqual(warning, { key: 'term:estorno', ids: ['dispute', 'refund'] })
  assert.deepEqual(rank(view, 'estornos', 'hybrid').warnings, [])
})

test('declarations that disagree only after folding plurals are ambiguous', () => {
  const plural = term('plural', 'estornos', 'cancelamento')
  const view = grant([undo, refund, plural, target, line('other', 'Cancelamento imediato')])
  assert.deepEqual(view.conflicts, [])
  assert.deepEqual(search(view, 'desfazer pagamento'), [])
})

test('a contested word cannot join two otherwise valid declarations', () => {
  const view = grant([
    undo,
    term('synonym', 'devolução', 'estorno'),
    term('one', 'estorno', 'baixa'),
    term('two', 'estorno', 'quitação'),
    target,
  ])
  assert.deepEqual(search(view, 'desfazer pagamento'), [])
})

test('a bridge with several continuations stops at the direct synonym', () => {
  const view = grant([
    undo,
    refund,
    term('extra', 'reversão', 'estorno'),
    target,
    line('direct', 'Estorno integral'),
    line('extra-target', 'Reversão manual'),
  ])
  assert.deepEqual(ids(search(view, 'desfazer pagamento')), ['direct'])
})

test('a third hop is never followed', () => {
  const view = grant([
    undo,
    refund,
    term('third', 'devolução', 'ressarcimento'),
    target,
    line('far', 'Ressarcimento parcial'),
  ])
  assert.deepEqual(ids(search(view, 'desfazer pagamento')), ['target'])
})

test('cycles and duplicate declarations end and cite the shortest path once', () => {
  const view = grant([
    undo,
    refund,
    term('loop', 'devolução', 'desfazer pagamento'),
    { ...undo, id: 'undo-copy' },
    term('mirror', 'devolução', 'desfazer pagamento'),
    target,
  ])
  const hits = search(view, 'desfazer um pagamento')
  assert.deepEqual(ids(hits), ['target'])
  assert.equal(hits[0]?.proof?.record.id, 'loop')
  assert.equal(hits[0]?.terms, undefined)
})

test('a broad term cannot flood the result through second hops', () => {
  const items = Array.from({ length: 6 }, (_, index) => {
    const name = 'sinonimo' + index
    return [
      term('near' + index, name, 'operação'),
      term('far' + index, 'distante' + index, name),
      line('text' + index, 'Distante' + index),
    ]
  }).flat()
  assert.deepEqual(search(grant(items), 'operação'), [])
  assert.equal(search(grant(items.slice(0, 9)), 'operação').length, 3)
})

test('tickets, ungranted, expired and unavailable declarations supply no terminology', () => {
  const blocked: Partial<KnowledgeItem>[] = [
    { kind: 'ticket' },
    { kind: 'evidence' },
    { source: 'private' },
    { validTo: '2026-12-13' },
    { validFrom: '2026-12-15' },
  ]
  for (const extras of blocked) {
    const view = grant([undo, { ...refund, ...extras }, target])
    assert.ok(!ids(search(view, 'desfazer pagamento')).includes('target'), JSON.stringify(extras))
  }
  const stale = grant([undo, refund, target], ['manual'])
  assert.deepEqual(search(stale, 'desfazer pagamento'), [])
})

/** Add an independent review that refutes one record of the view. */
function refute(view: KnowledgeView, id: string): KnowledgeRecord[] {
  const cited = view.items.find((item) => item.id === id)
  assert.ok(cited)
  const refutation = line('refutation', 'Definição rejeitada', {
    kind: 'decision',
    derivedFrom: [id],
    review: {
      organization: scope.organization,
      product: scope.product,
      revision: 1,
      reviewedOn: '2026-12-14',
      author: 'author',
      reviewer: 'reviewer',
      verdict: 'refuted',
      reason: 'Synthetic refutation',
      references: [{ id, digest: cited.digest }],
    },
  })
  return [...view.items, { ...refutation, stale: false, digest: 'synthetic' }]
}

test('a refuted declaration cannot complete a path', () => {
  const view = grant([undo, refund, target])
  const items = refute(view, 'refund')
  assert.deepEqual(search({ ...view, items }, 'desfazer pagamento'), [])
  for (const stale of [false, true]) {
    const challenged = {
      ...view,
      items: items.map((item) => (item.id === 'refutation' ? { ...item, stale } : item)),
    }
    for (const enabled of [true, false]) {
      const result = searchKnowledge(challenged, {
        text: 'estorno',
        mode: 'hybrid',
        terminology: enabled,
      })
      assert.equal(result.omitted.withheldTerms, 1)
      const hits = rank(challenged, 'estorno', 'hybrid', enabled).candidates
      assert.ok(!ids(hits).includes('target'))
      const backward = grant([line('reverse', 'Estorno rápido')]).items
      const reverse = rank(
        { ...challenged, items: [...challenged.items, ...backward] },
        'devolução',
        'hybrid',
        enabled,
      )
      assert.ok(!ids(reverse.candidates).includes('reverse'))
    }
  }
})

test('the longest declared term prevents expansion of a word inside it', () => {
  const view = grant([
    term('invoice', 'nota fiscal', 'documento tributário'),
    term('grade', 'nota', 'avaliação'),
    line('tax', 'Documento tributário emitido'),
    line('course', 'Avaliações do curso'),
  ])
  assert.deepEqual(ids(search(view, 'notas fiscais')), ['tax'])
  const literal = grant([...view.items, line('course-single', 'Avaliação do curso')])
  assert.deepEqual(ids(search(literal, 'nota fiscal')), ['tax'])
  assert.deepEqual(ids(search(view, 'notas')), ['course'])
})

const invoice = term('invoice', 'nota fiscal', 'documento tributário')
const grade = term('grade', 'nota', 'avaliação')
const tax = line('tax', 'Documento tributário emitido')
const course = line('course', 'Avaliação do curso')

test('a longer term with an unusable declaration still prevents expansion inside it', () => {
  const unusable = [
    [invoice, term('dispute', 'nota fiscal', 'cupom')],
    [invoice, term('dispute', 'notas fiscais', 'cupom')],
    [term('left', 'tributo', 'nota fiscal'), term('right', 'tributo', 'cupom')],
  ]
  for (const declarations of unusable) {
    const view = grant([...declarations, grade, tax, course])
    for (const text of ['nota fiscal', 'notas fiscais'])
      assert.deepEqual(search(view, text), [], text)
    assert.deepEqual(ids(search(view, 'nota')), ['course'])
    // Without the option, literal expansion keeps its previous behavior.
    assert.ok(ids(rank(view, 'nota fiscal', 'hybrid').candidates).includes('course'))
  }
  const valid = grant([invoice, grade, tax, course])
  const refuted = { ...valid, items: refute(valid, 'invoice') }
  assert.deepEqual(search(refuted, 'nota fiscal'), [])
  assert.deepEqual(ids(search(refuted, 'nota')), ['course'])
})

test('separate mentions of a short term and a longer term both expand', () => {
  const view = grant([invoice, grade, tax, course])
  for (const text of [
    'diferença entre nota e nota fiscal',
    'diferença entre nota fiscal e nota',
    'diferença entre notas e notas fiscais',
  ]) {
    const hits = search(view, text)
    assert.deepEqual(ids(hits), ['course', 'tax'], text)
    assert.deepEqual(
      hits.map((hit) => hit.proof?.record.id),
      ['grade', 'invoice'],
      text,
    )
  }
  assert.deepEqual(ids(search(view, 'nota fiscal e outra nota fiscal')), ['tax'])
})

test('separate mentions expand only the terms with a usable declaration', () => {
  const text = 'diferença entre nota e nota fiscal'
  const longer = grant([invoice, term('dispute', 'nota fiscal', 'cupom'), grade, tax, course])
  assert.deepEqual(ids(search(longer, text)), ['course'])
  const shorter = grant([invoice, grade, term('dispute', 'nota', 'melodia'), tax, course])
  assert.deepEqual(ids(search(shorter, text)), ['tax'])
})

test('an article inside a contested term does not release the same words without it', () => {
  const view = grant([
    undo,
    term('one', 'desfazer o pagamento', 'baixa'),
    term('two', 'desfazer o pagamento', 'quitação'),
    line('direct', 'Estorno integral'),
  ])
  assert.deepEqual(search(view, 'desfazer o pagamento'), [])
  assert.deepEqual(ids(search(view, 'desfazer pagamento')), ['direct'])
})

test('stronger evidence keeps its score, proof and position', () => {
  const view = grant([
    undo,
    refund,
    target,
    line('exact', 'Desfazer pagamento exige senha'),
    line('words', 'Pagamento que se pode desfazer'),
    line('direct', 'Estorno integral'),
    line('child', 'Senha expirada', { derivedFrom: ['exact'] }),
  ])
  const before = rank(view, 'desfazer pagamento', 'hybrid').candidates
  const after = search(view, 'desfazer pagamento')
  assert.deepEqual(
    after.filter((row) => row.item.id !== 'target'),
    before,
  )
  assert.deepEqual(ids(after), ['exact', 'direct', 'child', 'words', 'target'])
})

test('a synonym exposes an opposing claim but does not expand lineage', () => {
  const view = grant([
    undo,
    refund,
    { ...target, claim: { key: 'prazo', value: '5' } },
    line('opposed', 'Conclusão tardia', { claim: { key: 'prazo', value: '9' } }),
    line('child', 'Consequência', { derivedFrom: ['target'] }),
  ])
  const result = rank(view, 'desfazer pagamento', 'hybrid', true)
  assert.deepEqual(ids(result.candidates), ['target', 'opposed'])
  assert.equal(result.candidates[1]?.proof?.relation, 'conflicts')
  assert.deepEqual(result.conflicts.get('target')?.conflicts, ['opposed'])
  assert.deepEqual(result.warnings, [{ key: 'prazo', ids: ['opposed', 'target'] }])
})

test('lexical mode and calls without the option are unchanged', () => {
  const view = grant([undo, refund, target, line('direct', 'Estorno integral')])
  for (const text of ['desfazer pagamento', 'estornos', 'devolução', '---', 'o de a']) {
    assert.deepEqual(rank(view, text, 'lexical', true), rank(view, text, 'lexical'))
    assert.deepEqual(rank(view, text, 'hybrid', false), rank(view, text, 'hybrid'))
  }
  assert.deepEqual(ids(rank(view, 'desfazer pagamento', 'hybrid').candidates), ['direct'])
  assert.deepEqual(rank(view, 'estornos', 'hybrid').candidates, [])
})

test('input order does not change the selected path or ranking', () => {
  const items = [undo, refund, { ...refund, id: 'refund-copy' }, target]
  const forward = search(grant(items), 'desfazer pagamento')
  const reverse = search(grant([...items].reverse()), 'desfazer pagamento')
  assert.deepEqual(forward, reverse)
  assert.deepEqual(
    forward[0]?.terms?.map((item) => item.id),
    ['undo', 'refund'],
  )
})

test('queries without content and snapshots without a glossary stay empty', () => {
  for (const text of ['---', 'o de a'])
    assert.deepEqual(search(grant([undo, refund, target]), text), [])
  assert.deepEqual(search(grant([]), 'estorno'), [])
  assert.deepEqual(search(grant([target]), 'desfazer pagamento'), [])
})
