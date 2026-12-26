import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'

import { ingestKnowledge } from '../../src/context/knowledge/index.js'
import { Center } from '../../src/modules/axiom/center.js'
import { knowledge } from '../../src/modules/axiom/views/knowledge.js'
import { reviewDate } from '../../src/modules/axiom/views/knowledge-parts.js'
import { rule } from '../../src/modules/axiom/views/knowledge-rule.js'
import {
  contents,
  hostile,
  item,
  knowledgeFixture,
  scopeFor,
  seedBase,
} from '../support/axiom-knowledge.js'

function linked(t: TestContext) {
  const made = knowledgeFixture(t)
  seedBase(made.home('loja'), scopeFor('loja'))
  made.link(made.entry('loja'))
  return { ...made, loja: made.space('loja') }
}

function demo(t: TestContext) {
  const made = knowledgeFixture(t)
  const space = made.space('demo')
  Object.assign(space.options, { demo: true })
  return { ...made, space }
}

test('the list orders what needs a decision and counts rules and sources', (t) => {
  const { props, loja } = linked(t)
  const html = knowledge(props(loja))
  assert.equal(html.match(/<h1>/g)?.length, 1)
  assert.match(html, />Regras <span>4<\/span>[\s\S]*>Fontes <span>5<\/span>/)
  assert.match(html, /Divergência[\s\S]*Hipótese[\s\S]*Aprovada/)
  assert.match(html, /href="\?view=rule&amp;id=fee"/)
  assert.match(html, /apenas regras aprovadas como resultado esperado/)
  assert.match(html, /05\/01\/2026/)
  assert.doesNotMatch(html, />Área<|C:\/private|Exemplo sintético/)
})

test('a clone registered later for another product blocks both the list and a direct rule link', (t) => {
  const { props, loja, root } = linked(t)
  const center = new Center(loja)
  const request = { ...props(loja, '', 'fee'), center }
  assert.match(knowledge(request), /view=rule&amp;id=fee/)
  assert.match(rule(request), /Regra e evidências/)
  center.registry.add({ name: 'Banco', base: '' })
  center.registry.connect('banco', {
    name: 'acme/banco',
    folder: root,
    host: 'github',
    role: 'product',
  })
  for (const html of [knowledge(request), rule(request)]) {
    assert.match(html, /base de conhecimento deste produto não foi lida/)
    assert.doesNotMatch(html, /Regra e evidências|view=rule&amp;id=fee/)
  }
})

test('search ignores accents and offers a way out', (t) => {
  const { props, loja } = linked(t)
  const found = knowledge(props(loja, 'q=APROVACAO'))
  assert.match(found, /1 resultado</)
  assert.match(found, />Regras <span>4</)
  const none = knowledge(props(loja, 'q=inexistente'))
  assert.match(none, /Nenhum resultado[\s\S]*href="\?view=knowledge">Limpar busca/)
  const sources = knowledge(props(loja, 'tab=sources&q=evidencias'))
  assert.match(sources, /1 resultado</)
  assert.match(sources, /view=knowledge&amp;source=proofs/)
})

test('sources show how they were read and filter the rules', (t) => {
  const { props, loja } = linked(t)
  const sources = knowledge(props(loja, 'tab=sources'))
  assert.match(sources, /Lida[\s\S]*Ausente/)
  assert.match(sources, /2 regras/)
  const filtered = knowledge(props(loja, 'source=proofs'))
  assert.match(filtered, /da fonte proofs[\s\S]*Limpar filtro/)
  assert.match(filtered, /id=fee/)
  assert.doesNotMatch(filtered, /id=guess/)
})

test('the detail keeps expected, hypothesis and observed apart', (t) => {
  const { props, loja } = linked(t)
  const fee = rule(props(loja, '', 'fee'))
  assert.match(fee, /<h3>Regra aprovada<\/h3>[\s\S]*<h3>Comportamento observado<\/h3>/)
  assert.match(fee, /Consultar fontes/)
  assert.doesNotMatch(fee, /O resultado corresponde|Repositório relacionado/)
  const guess = rule(props(loja, '', 'guess'))
  assert.match(guess, /<h3>Hipótese<\/h3>[\s\S]*Sem observação registrada/)
  assert.match(guess, /Não autorizada/)
  assert.doesNotMatch(guess, /Regra aprovada|Hipótese da IA/)
  const old = rule(props(loja, '', 'old'))
  assert.match(old, /A regra foi contestada[\s\S]*A política mudou\./)
  assert.doesNotMatch(old, /Regra aprovada|continua valendo/)
  const freight = rule(props(loja, '', 'freight'))
  assert.match(freight, /Uso suspenso até revisão[\s\S]*Aprovação anterior[\s\S]*core-observed/)
  assert.match(freight, /Referência[\s\S]*Suspensa por divergência/)
  assert.doesNotMatch(freight, /continua valendo|Vale como resultado esperado/)
  assert.doesNotMatch(fee, /pede revisão/)
})

test('the demonstration is labelled and its examples stay there', (t) => {
  const { props, space } = demo(t)
  const list = knowledge(props(space))
  assert.match(list, /Exemplo sintético/)
  assert.match(list, />Regras <span>6<\/span>[\s\S]*>Fontes <span>4</)
  assert.match(list, />Área</)
  assert.match(knowledge(props(space, 'q=beneficios')), /id=R01/)
  const first = rule(props(space, '', 'R01'))
  assert.match(first, /Uso suspenso até revisão[\s\S]*view=permissions&amp;name=demo%2Fapi/)
  assert.match(rule(props(space, '', 'R02')), /sugerida pela IA[\s\S]*Hipótese da IA/)
  const other = linked(t)
  assert.doesNotMatch(knowledge(other.props(other.loja)), /Teto dos benefícios|R01/)
})

test('unlinked, empty and failed bases are different screens without counts', (t) => {
  const { folder, home, space, entry, link, props } = knowledgeFixture(t)
  const loja = space('loja')
  assert.match(knowledge(props(loja)), /Base não ligada[\s\S]*knowledge\.json/)
  home('loja')
  link(entry('loja'))
  assert.match(knowledge(props(loja)), /Sem revisão para esta versão e data/)
  seedBase(home('loja'), scopeFor('loja'))
  home('loja', { ...scopeFor('loja'), version: '2.0' })
  assert.match(knowledge(props(loja)), /Sem revisão para esta versão e data[\s\S]*2\.0/)
  assert.doesNotMatch(knowledge(props(loja)), /primeira importação|ainda não tem registros/)
  writeFileSync(join(folder, 'knowledge.json'), '{')
  for (const html of [knowledge(props(loja)), rule(props(loja, '', 'fee'))]) {
    assert.match(html, /não foi lida/)
    assert.doesNotMatch(html, /<span>0<\/span>|axiom-knowledge-|JSON\./)
  }
})

test('independent observations with the same claim are visible and attributed once', (t) => {
  const { home, space, entry, link, props } = knowledgeFixture(t)
  const key = 'commission-rate'
  ingestKnowledge(home('loja'), scopeFor('loja'), {
    items: [
      item('rate', 'rules', 'Comissão de 5%.', { claim: { key, value: '5' } }),
      item('sale', 'proofs', 'Venda com 4%.', { kind: 'evidence', claim: { key, value: '4' } }),
      item('other', 'extra', 'Outro valor.', { kind: 'test', claim: { key: 'tax', value: '9' } }),
    ],
  })
  link(entry('loja'))
  const loja = space('loja')
  const detail = rule(props(loja, '', 'rate'))
  assert.equal(detail.match(/Venda com 4%/g)?.length, 1)
  assert.doesNotMatch(detail, /Sem observação registrada|Outro valor/)
  assert.match(knowledge(props(loja, 'source=proofs')), /id=rate/)
})

test('address parameters only filter what was already read', (t) => {
  const { root, props, loja } = linked(t)
  const before = contents(root)
  const query = 'source=../../loja&q=../scope.json&tab=../..'
  assert.match(knowledge(props(loja, query)), /não faz parte desta base[\s\S]*Nenhum resultado/)
  assert.match(rule(props(loja, '', '../../panel/knowledge.json')), /Regra não encontrada/)
  const unknown = rule(props(loja, '', hostile))
  assert.match(unknown, /Regra não encontrada/)
  assert.doesNotMatch(unknown, /<img/)
  assert.deepEqual(contents(root), before)
})

test('hostile text of the base and of the address is escaped', (t) => {
  const { home, space, entry, link, props } = knowledgeFixture(t)
  ingestKnowledge(home('loja'), scopeFor('loja'), {
    items: [
      item('bad', 'rules', hostile, { origin: hostile }),
      item('proof', 'proofs', hostile, { kind: 'evidence', derivedFrom: ['bad'] }),
    ],
  })
  link(entry('loja'))
  const loja = space('loja')
  const query = new URLSearchParams({ q: hostile, source: hostile }).toString()
  for (const html of [
    knowledge(props(loja)),
    knowledge(props(loja, 'tab=sources')),
    knowledge(props(loja, query)),
    rule(props(loja, '', 'bad')),
  ])
    assert.doesNotMatch(html, /<img/)
})

test('a day is written without an invented time', () => {
  assert.equal(reviewDate('2026-01-01'), '01/01/2026')
})
