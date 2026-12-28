import assert from 'node:assert/strict'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test, type TestContext } from 'node:test'

import type { AgentCall } from '../../src/modules/axiom/claude-agent.js'
import { applyAnswer, questionFor } from '../../src/modules/axiom/coverage/analysis.js'
import { deriveDraft, type Draft, type Material } from '../../src/modules/axiom/coverage/derive.js'
import { readingMark } from '../../src/modules/axiom/coverage/match-rules.js'
import { evidenceOf, readingOf, stillStates } from '../../src/modules/axiom/coverage/match-text.js'
import { distrustVersions } from '../../src/modules/axiom/coverage/match-versions.js'
import { acceptRule, keepRule, mergeDraft } from '../../src/modules/axiom/coverage/merge.js'
import {
  type Area,
  type Case,
  type CoverageMap,
  emptyMap,
  idOf,
  type KnownTest,
  markerOf,
  type Rule,
} from '../../src/modules/axiom/coverage/model.js'
import {
  definedCase,
  doubtCase,
  ruleOf,
  unplacedArea,
} from '../../src/modules/axiom/coverage/rule-cases.js'
import type { SourceFile } from '../../src/modules/axiom/coverage/sources.js'
import { credits } from '../../src/modules/axiom/coverage/tests.js'
import { findingBlock } from '../../src/modules/axiom/views/coverage-changes.js'
import { manual as shopManual, openShop, sandbox } from '../support/coverage-product.js'

const file = 'demo:docs/regras.md'
const screen = (id: string, name: string): Area => ({
  ...{ id, name, layer: 'frontend', module: 'Cadastro', detail: `/${id}`, path: `/${id}` },
  file: 'demo:index.html',
})
const clients = screen('clientes', 'Clientes')
const suppliers = screen('fornecedores', 'Fornecedores')
const carriers = screen('transportadoras', 'Transportadoras')
const screens = [clients, suppliers, carriers]

interface Entry {
  rule: Rule
  cases: Case[]
}
/** A sentence of the document, confirmed in the given screens. */
function said(text: string, areas: Area[], section = areas[0]?.name ?? '', line = 3): Entry {
  const statement = { text, file, title: 'regras.md', line, section, origin: 'document' } as const
  const rule = ruleOf(statement)
  return { rule, cases: areas.map((a) => definedCase(a, rule, statement, `rule:${a.id}`)) }
}
/** The same sentence with a doubt in place of its confirmed cases. */
function doubted(text: string, kind: string, area = unplacedArea): Entry {
  const { rule } = said(text, [area])
  const doubt = { kind, title: `Confirmar: ${text}`, missing: `Falta: ${kind}.`, next: 'Confirme.' }
  return { rule, cases: [doubtCase(area, rule, doubt)] }
}
const draftOf = (entries: Entry[], extra: Partial<Draft> = {}): Draft => ({
  areas: [...screens, unplacedArea],
  rules: entries.map(({ rule }) => rule),
  cases: entries.flatMap(({ cases }) => cases),
  ...{ files: {}, gaps: [], unread: [] },
  ...extra,
})

/** A map with its own clock, so that each reading and decision has a different time. */
function mapOf(...entries: Entry[]) {
  const map = emptyMap('1', ['documents'], 't0')
  let clock = 0
  const now = () => `t${String(++clock).padStart(3, '0')}`
  const read = (next: Entry[], extra?: Partial<Draft>, holds = false) =>
    mergeDraft(map, draftOf(next, extra), () => holds, now())
  const pending = () => map.decisions.filter(({ status }) => status === 'pending')
  const only = () => {
    const [first, ...rest] = pending()
    assert.ok(first)
    assert.deepEqual(rest, [])
    return first
  }
  read(entries)
  return {
    map,
    read,
    pending,
    only,
    accept: (tests: string[] = []) => acceptRule(map, only(), now(), () => tests),
    refuse: () => keepRule(map, only(), now()),
  }
}
const confirmed = (map: CoverageMap) =>
  map.cases
    .filter(({ state }) => state === 'defined')
    .map(({ area, expected }) => `${area}: ${expected}`)
    .toSorted()
const caseIn = (map: CoverageMap, area: Area) => {
  const item = map.cases.find((entry) => entry.area === area.id && entry.rule)
  assert.ok(item, area.name)
  return item
}
const testOf = (title: string, digest = 'd1'): KnownTest => ({
  ...{ file: 'qa:a.spec.ts', path: 'a.spec.ts', title, line: 1, digest },
  ...{ skipped: false, compares: true },
})
/** A question never has a result, and no name repeats. */
function sound(map: CoverageMap) {
  for (const item of map.cases)
    if (item.state === 'question') assert.deepEqual([item.expected, item.input], ['', ''])
  assert.equal(new Set(map.cases.map(({ id }) => id)).size, map.cases.length)
  assert.equal(new Set(map.rules.map(({ id }) => id)).size, map.rules.length)
  const rules = new Set(map.rules.map(({ id }) => id))
  assert.ok(map.cases.every(({ rule }) => !rule || rules.has(rule)))
  const areas = new Set(map.areas.map(({ id }) => id))
  for (const { area, title } of map.cases) assert.ok(areas.has(area), `no area: ${title}`)
}

const old = 'O nome deve ter no máximo 50 letras.'
const other = 'O nome deve ter no máximo 60 letras.'

test('a question gains no result when another rule is accepted', () => {
  const material = (pattern?: string): Material => {
    const schema = { type: 'string', maxLength: 5, ...(pattern && { pattern }) }
    const body = { content: { 'application/json': { schema: { properties: { n: schema } } } } }
    const post = { requestBody: body, responses: { 200: {}, 400: {} } }
    const content = JSON.stringify({
      ...{ openapi: '3.0.3', info: { title: 'x', version: '1' } },
      paths: { '/x': { post } },
    })
    const source = { key: 'd:o.json', path: 'o.json', digest: pattern ?? '', content } as const
    const files: SourceFile[] = [{ ...source, kind: 'contract', changed: 0 }]
    return { files, gaps: [], unread: [], knowledge: [], tickets: [] }
  }
  const map = emptyMap('1', ['contract'], 't0')
  const read = (pattern?: string) =>
    mergeDraft(map, deriveDraft(material(pattern), ['contract']), () => false, `t${pattern ?? ''}`)
  read()
  for (const pattern of ['^A', '^B']) {
    read(pattern)
    const decision = map.decisions.find(({ status }) => status === 'pending')
    assert.ok(decision)
    acceptRule(map, decision, `u${pattern}`, () => [])
    sound(map)
    assert.ok(map.cases.some(({ kind }) => kind === 'restricted'))
  }
})

test('a single confirmed case keeps its screen when the new text says none', () => {
  const { map, read, accept, pending } = mapOf(said(old, [clients]))
  const before = caseIn(map, clients)
  Object.assign(before, { steps: ['Digite 51 letras.'], input: '51' })
  read([doubted(other, 'place')])
  accept()
  const after = caseIn(map, clients)
  assert.deepEqual([after.id, after.state, after.expected], [before.id, 'defined', other])
  assert.equal(after.input, '')
  assert.ok(!after.steps.join(' ').includes('51'), 'values of the old rule are gone')
  read([doubted(other, 'place')])
  assert.deepEqual([pending(), confirmed(map)], [[], [`clientes: ${other}`]])
  sound(map)
})

test('a doubt about the new text never becomes a confirmed case', () => {
  for (const kind of ['tentative', 'question', 'conflict']) {
    const { map, read, accept } = mapOf(said(old, [clients]))
    read([doubted(other, kind, clients)])
    accept()
    assert.deepEqual(confirmed(map), [], kind)
    assert.equal(caseIn(map, clients).kind, kind)
    sound(map)
  }
})

test('a text without a screen stays a question when more than one screen had the rule', () => {
  const { map, read, accept } = mapOf(said(old, [clients, suppliers]))
  read([doubted(other, 'place')])
  accept()
  assert.deepEqual(confirmed(map), [])
  sound(map)
})

test('a screen that left the product does not receive the new text', () => {
  const { map, read, accept } = mapOf(said(old, [clients]))
  read([doubted(other, 'place')], { areas: [suppliers, unplacedArea] })
  assert.equal(map.areas.find(({ id }) => id === clients.id)?.gone, true)
  accept()
  assert.deepEqual(confirmed(map), [])
})

test('the same sentence in two screens is decided only where it changed', () => {
  const { map, read, only, accept, pending } = mapOf(said(old, [clients, suppliers]))
  const kept = caseIn(map, suppliers)
  const changed = caseIn(map, clients)
  const next = [said(old, [suppliers]), said(other, [clients])]
  read(next)
  assert.deepEqual([only().current, only().proposal], [old, other])
  assert.deepEqual(confirmed(map), [`clientes: ${old}`, `fornecedores: ${old}`])
  const rules = map.rules.length
  read(next)
  assert.equal(map.rules.length, rules, 'the next reading finds the same two rules')
  accept()
  assert.deepEqual(confirmed(map), [`clientes: ${other}`, `fornecedores: ${old}`])
  assert.deepEqual([caseIn(map, clients).id, caseIn(map, suppliers).id], [changed.id, kept.id])
  read(next)
  assert.deepEqual([pending(), confirmed(map).length], [[], 2])
  sound(map)
})

test('a divided rule joins the reading again when the document goes back', () => {
  const { map, read, pending } = mapOf(said(old, [clients, suppliers]))
  read([said(old, [suppliers]), said(other, [clients])])
  assert.equal(pending().length, 1)
  read([said(old, [clients, suppliers])])
  assert.deepEqual(pending(), [])
  assert.deepEqual(confirmed(map), [`clientes: ${old}`, `fornecedores: ${old}`])
  sound(map)
})

test('a sentence that moved to another screen waits for a decision', () => {
  const { map, read, only, accept, pending } = mapOf(said(old, [clients]))
  read([said(old, [suppliers])])
  assert.ok(only().finding.startsWith(readingMark))
  assert.match(only().finding, /Fornecedores/)
  assert.deepEqual(confirmed(map), [`clientes: ${old}`])
  accept()
  assert.deepEqual(confirmed(map), [`fornecedores: ${old}`])
  read([said(old, [suppliers])])
  assert.deepEqual(pending(), [])
})

test('a sentence replaced in its screen and written in another is stable at once', () => {
  const { map, read, only } = mapOf(said(old, [clients]))
  const next = [said(other, [clients]), said(old, [suppliers])]
  read(next)
  const inOrder = <T extends { id: string }>(list: T[]) =>
    list.toSorted((a, b) => a.id.localeCompare(b.id))
  const state = () => JSON.stringify([map.rules, inOrder(map.cases), map.decisions])
  const first = state()
  assert.equal(only().proposal, other)
  assert.deepEqual(confirmed(map), [`clientes: ${old}`, `fornecedores: ${old}`])
  read(next)
  assert.equal(state(), first)
  sound(map)
})

test('a case that moved keeps its name and the first screen gains another one', () => {
  const { map, read, accept } = mapOf(said(old, [clients]))
  const { id } = caseIn(map, clients)
  read([said(old, [suppliers])])
  accept()
  read([said(old, [clients, suppliers])])
  assert.equal(caseIn(map, suppliers).id, id)
  assert.notEqual(caseIn(map, clients).id, id)
  assert.equal(confirmed(map).length, 2)
  sound(map)
})

test('one more screen with the same sentence only adds its case', () => {
  const { map, read, pending } = mapOf(said(old, [clients]))
  read([said(old, [clients, carriers])])
  assert.deepEqual(pending(), [])
  assert.deepEqual(confirmed(map), [`clientes: ${old}`, `transportadoras: ${old}`])
})

test('a sentence that became provisional waits for a decision, with its reason', () => {
  const { map, read, only, refuse, pending, accept } = mapOf(said(old, [clients]))
  read([doubted(old, 'tentative', clients)])
  assert.match(only().finding, /não confirma mais.*tentative/)
  assert.deepEqual(confirmed(map), [`clientes: ${old}`])
  refuse()
  read([doubted(old, 'tentative', clients)])
  assert.deepEqual(pending(), [], 'the refused proposal is not raised again')
  read([doubted(old, 'conflict', clients)])
  assert.equal(pending().length, 1, 'another reason is another proposal')
  accept()
  assert.deepEqual(confirmed(map), [])
  sound(map)
})

test('a screen that the document stopped saying does not touch the confirmed case', () => {
  const { map, read, pending } = mapOf(said(old, [clients]))
  read([doubted(old, 'place')])
  assert.deepEqual([pending(), confirmed(map)], [[], [`clientes: ${old}`]])
})

test('the closest sentence takes the place of each rule, whatever their order', () => {
  const total = 'O valor total do pedido deve ter no máximo 10 itens de estoque.'
  const { read, pending } = mapOf(said(old, [clients]), said(total, [suppliers]))
  read([said(total.replace('10', '20'), [suppliers]), said(other, [clients])])
  assert.deepEqual(
    pending()
      .map(({ current, proposal }) => [current, proposal])
      .toSorted(),
    [
      [old, other],
      [total, total.replace('10', '20')],
    ],
  )
})

test('a rule that the person left comes back only as a question', () => {
  const { map, read, accept, pending } = mapOf(said(old, [clients]))
  const { id } = caseIn(map, clients)
  read([said(other, [clients])])
  accept()
  for (let time = 0; time < 2; time++) {
    read([said(old, [clients]), said(other, [clients])])
    assert.deepEqual([pending(), confirmed(map)], [[], [`clientes: ${other}`]])
    const back = map.cases.find(({ kind }) => kind.startsWith('superseded:'))
    assert.ok(back)
    assert.notEqual(back.id, id)
    assert.equal(map.rules.find((rule) => rule.id === back.rule)?.text, old)
    sound(map)
  }
})

test('a removed rule that comes back needs a person, and the old test does not count', () => {
  const { map, read, only, accept } = mapOf(said(old, [clients]))
  read([])
  assert.equal(only().kind, 'removed')
  accept()
  assert.deepEqual([map.rules, confirmed(map)], [[], []])
  read([said(old, [clients])])
  assert.deepEqual(confirmed(map), [])
  assert.equal(caseIn(map, clients).kind, 'superseded:rule:clientes')
})

test('the person can go back to the first rule', () => {
  const { map, read, accept, pending } = mapOf(said(old, [clients]))
  read([said(other, [clients])])
  accept()
  read([said(old, [clients])])
  accept()
  read([said(old, [clients])])
  assert.deepEqual([pending(), confirmed(map)], [[], [`clientes: ${old}`]])
})

test('a rule stays left in its old screen even after the new one moved away', () => {
  const { map, read, accept } = mapOf(said(old, [clients]))
  read([said(other, [suppliers], 'Clientes')])
  accept()
  assert.deepEqual(confirmed(map), [`fornecedores: ${other}`])
  for (let time = 0; time < 2; time++) {
    read([said(other, [suppliers]), said(old, [clients])])
    assert.deepEqual(confirmed(map), [`fornecedores: ${other}`])
    assert.equal(caseIn(map, clients).kind, 'superseded:rule:clientes')
  }
  sound(map)
})

test('leaving a rule in one screen does not doubt the same words in another', () => {
  const { map, read, accept } = mapOf(said(old, [clients]))
  read([said(other, [clients])])
  accept()
  read([said(other, [clients]), said(old, [carriers])])
  assert.deepEqual(confirmed(map), [`clientes: ${other}`, `transportadoras: ${old}`])
})

test('old tests lose credit by mark or link, even when nobody lists them', () => {
  const { map, read, accept } = mapOf(said(old, [clients]))
  const { id } = caseIn(map, clients)
  const linked = { ...testOf('limite do nome', 'd2'), file: 'qa:b.spec.ts' }
  map.tests = [testOf(`${markerOf(id)} limite`), linked, { ...testOf('outro'), file: 'qa:c.ts' }]
  map.links = [{ case: id, file: linked.file, title: linked.title, status: 'reviewed' }]
  read([said(other, [clients])])
  accept(['qa:d.ts'])
  assert.deepEqual(caseIn(map, clients).outdated, { 'qa:a.spec.ts': 'd1', 'qa:b.spec.ts': 'd2' })
})

test('a new kind of case of a contract does not take the name of the old one', () => {
  const { map, read, accept } = mapOf()
  const key = 'op#body:n'
  const entry = (text: string, kind: string): Entry => {
    const statement = { text, file, title: 'o.json', line: 1, section: 'n', key } as const
    const rule = ruleOf({ ...statement, origin: 'contract' })
    const item = definedCase(clients, rule, { ...statement, origin: 'contract' }, kind)
    return { rule, cases: [{ ...item, input: kind }] }
  }
  read([entry('n até 5', 'above-max')])
  const { id } = caseIn(map, clients)
  read([entry('n com 3 letras', 'too-long')])
  accept()
  const after = caseIn(map, clients)
  assert.notEqual(after.id, id)
  assert.deepEqual([after.kind, after.input], ['too-long', 'too-long'])
})

test('a removed field is not replaced by another field with similar words', () => {
  const { read, pending } = mapOf()
  const entry = (name: string): Entry => {
    const text = `${name}: número inteiro de 0 a 5000`
    const base = { text, file, title: 'o.json', line: 1, section: name, key: name } as const
    const rule = ruleOf({ ...base, origin: 'contract' })
    return { rule, cases: [definedCase(clients, rule, { ...base, origin: 'contract' }, 'max')] }
  }
  read([entry('desconto')])
  read([entry('frete')])
  assert.deepEqual(
    pending().map(({ kind, proposal }) => [kind, proposal]),
    [['removed', '']],
  )
})

test('a pending proposal follows the last reading without repeating the decision', () => {
  const { read, only } = mapOf(said(old, [clients]))
  read([said(other, [clients])])
  const { id } = only()
  read([said(other, [clients, suppliers], 'Clientes', 9)])
  assert.deepEqual([only().id, only().line, only().cases.length], [id, 9, 2])
})

test('a question that a person answered does not come back', () => {
  const question = doubted(old, 'tentative', clients)
  const { map, read } = mapOf(question)
  const asked = caseIn(map, clients)
  const rule: Rule = { ...question.rule, id: 'r-person', key: asked.id, origin: 'person', file: '' }
  map.rules.push(rule)
  map.cases = [
    ...map.cases.filter(({ id }) => id !== asked.id),
    { ...asked, id: 'c-person', rule: rule.id, state: 'defined', origin: 'person', expected: old },
  ]
  read([question])
  assert.ok(!map.cases.some(({ id }) => id === asked.id))
  assert.deepEqual(confirmed(map), [`clientes: ${old}`])
})

test('a source that was not read, or a pending decision without its rule, is safe', () => {
  const { map, read, pending } = mapOf(said(old, [clients]))
  read([said(other, [clients])])
  read([], { unread: [file] })
  assert.equal(pending().length, 1)
  assert.deepEqual(confirmed(map), [`clientes: ${old}`])
  const [decision] = pending()
  assert.ok(decision)
  map.rules = []
  map.cases = []
  acceptRule(map, decision, 'z', () => [])
  sound(map)
  assert.deepEqual(confirmed(map), [])
})

// What an agent suggests.

const manual = `# Manual

## Clientes

A equipe atende em horário comercial. O cupom vencido não gera crédito.

A loja emite nota no fechamento, mas o balcão entrega depois.

O cliente antigo recebe brinde.

Exceção: contas suspensas.

Fora do pacote:

- entrega rápida aos sábados

## Hipóteses

O painel mostra o saldo do dia.

<!-- A fila atende por ordem de chegada. -->
`
const source = (content: string, path = 'docs/regras.md'): SourceFile => ({
  ...{ key: `demo:${path}`, path, digest: 'x', changed: 0, content },
  kind: 'document',
})
const answer = (cases: unknown[], more: object = {}) => ({
  ...{ cases, questions: [], links: [], findings: [] },
  ...more,
})
const suggestion = (quote: string, more: object = {}) => ({
  ...{ area: clients.id, title: quote.replace(/\.$/, ''), why: 'x', steps: ['Abra a tela.'] },
  ...{ expected: quote, source: file, quote, risk: 'low' },
  ...more,
})
function ask(cases: object[], { content = manual, entries = [] as Entry[] } = {}) {
  const space = mapOf(...entries)
  const done = applyAnswer(space.map, answer(cases), [source(content)])
  assert.ok(done)
  sound(space.map)
  const added = space.map.cases.filter(({ origin }) => origin === 'agent')
  return { ...space, done, added }
}

test('a safe paraphrase stays and any other text becomes the literal sentence', () => {
  const quote = 'A equipe atende em horário comercial.'
  const say = (expected: string) => ask([suggestion(quote, { expected })]).added[0]
  assert.equal(say('Atende em horário comercial.')?.expected, 'Atende em horário comercial.')
  assert.equal(say('A equipe responde em horário comercial.')?.expected, quote)
  assert.equal(say('A equipe atende.')?.expected, quote)
  assert.equal(say('Horário comercial atende em equipe.')?.expected, quote)
})

test('the same numbers with another denial or condition are a question', () => {
  const quote = 'O cupom vencido não gera crédito.'
  const wrong = ['O cupom vencido gera crédito.', 'O cupom vencido não gera crédito sempre.', '']
  for (const expected of wrong) {
    const { added, done } = ask([suggestion(quote, { expected })])
    assert.deepEqual(
      added.map(({ state }) => state),
      ['question'],
      expected,
    )
    assert.equal(done.cases, 0)
    assert.ok(added[0]?.missing.includes(quote))
  }
  const accepted = 'A loja aceita devolução na semana.'
  const { added } = ask(
    [suggestion(accepted, { expected: 'A loja recusa devolução na semana.' })],
    {
      content: accepted,
    },
  )
  assert.equal(added[0]?.state, 'question')
})

test('only the text of the agent decides when the document has no doubt', () => {
  const content = 'O cupom vencido não deve gerar crédito.'
  const say = (expected: string) => ask([suggestion(content, { expected })], { content }).added[0]
  assert.equal(say(content)?.state, 'defined')
  for (const expected of ['O cupom vencido deve gerar crédito.', 'Gerar crédito.']) {
    assert.equal(say(expected)?.state, 'question', expected)
    assert.match(say(expected)?.missing ?? '', /não encontrou uma regra escrita/)
  }
})

test('an abbreviation does not cut the sentence', () => {
  const content = 'O pedido grande deve ir ao Sr. Gerente quando passar do limite.'
  const { added } = ask([suggestion('O pedido grande deve ir ao Sr.')], { content })
  assert.equal(added[0]?.expected, content)
  const loose = 'Atendimento com o Sr. Silva na loja.'
  const reading = readingOf(source(loose))
  assert.deepEqual(reading.statements, [], 'the reading leaves this sentence to the quote')
  assert.equal(evidenceOf(reading, 'Atendimento com o Sr.').text, loose)
})

test('a quote that cuts the denial or the exception brings the whole sentence back', () => {
  const cut = ask([suggestion('gera crédito', { quote: 'cupom vencido não gera' })])
  assert.equal(cut.added[0]?.state, 'question')
  const start = 'A loja emite nota no fechamento'
  const { added } = ask([suggestion(start)])
  assert.equal(added[0]?.state, 'defined')
  assert.equal(added[0].expected, `${start}, mas o balcão entrega depois.`)
  assert.equal(added[0].title, `${start}, mas o balcão entrega depois`)
})

test('a provisional, hidden, dependent or excepted sentence never becomes a case', () => {
  const quotes = [
    'O painel mostra o saldo do dia.',
    'O cliente antigo recebe brinde.',
    'entrega rápida aos sábados',
    'entrega depois. O cliente antigo recebe',
  ]
  for (const quote of quotes) {
    const { added, done } = ask([suggestion(quote)])
    assert.deepEqual([added[0]?.state, done.cases], ['question', 0], quote)
    assert.match(added[0]?.title ?? '', /^Confirmar: /)
  }
  const { added, done } = ask([suggestion('A fila atende por ordem de chegada.')])
  assert.deepEqual([added, done.refused], [[], 1], 'a comment is not part of the document')
})

test('a sentence that disagrees with a confirmed rule waits for a person', () => {
  const content = `${old}\n\n## Notas\n\nO nome do cliente antigo tem 60 letras na nota.`
  const kept = said('O nome do cliente antigo tem 50 letras na nota.', [clients])
  const quote = 'O nome do cliente antigo tem 60 letras na nota.'
  const { map, added } = ask([suggestion(quote)], { content, entries: [kept] })
  assert.equal(added[0]?.state, 'question')
  assert.match(added[0].missing, /50 letras/)
  assert.deepEqual(confirmed(map), [`clientes: ${kept.rule.text}`])
})

test('an agent cannot bring in a proposal that waits or that was refused', () => {
  const space = mapOf(said(old, [clients]))
  space.read([said(other, [clients])])
  const send = () => applyAnswer(space.map, answer([suggestion(other)]), [source(other)])
  const nothing = { cases: 0, questions: 0, places: 0, links: 0, refused: 0 }
  assert.deepEqual(send(), nothing, 'the decision already shows it')
  space.refuse()
  assert.deepEqual(send(), nothing)
  assert.deepEqual(confirmed(space.map), [`clientes: ${old}`])
})

test('a rule that the person left is a question for the agent too', () => {
  const space = mapOf(said(old, [clients]))
  space.read([said(other, [clients])])
  space.accept()
  const elsewhere = suggestion(old, { area: carriers.id })
  applyAnswer(space.map, answer([elsewhere]), [source(old)])
  const [added] = space.map.cases.filter(({ origin }) => origin === 'agent')
  assert.equal(added?.state, 'question')
  assert.match(added.missing, /trocado ou retirado/)
})

test('an agent suggests the screen of a rule and only a person confirms it', () => {
  const { map, read, added, done } = ask([suggestion(old), suggestion(old)], {
    content: old,
    entries: [doubted(old, 'place')],
  })
  const counted = { cases: 0, questions: 0, places: 1, links: 0, refused: 0 }
  assert.deepEqual(done, counted, 'a repeated suggestion counts once')
  assert.deepEqual([added[0]?.area, added[0]?.state], [clients.id, 'question'])
  assert.match(added[0]?.missing ?? '', /A IA sugeriu Clientes/)
  read([doubted(old, 'place')])
  assert.equal(caseIn(map, clients).origin, 'agent', 'the suggestion survives a reading')
  read([said(old, [suppliers])])
  assert.deepEqual(confirmed(map), [`fornecedores: ${old}`])
  assert.ok(!map.cases.some(({ kind }) => kind === 'place'))
})

test('an agent improves the steps but never the result of a confirmed case', () => {
  const steps = ['Digite 51 letras.', 'Confira se o nome é aceito.', 'Deve gravar o nome.']
  const why = 'O limite de 99 letras é antigo.'
  const { map } = ask([suggestion(old, { steps, why, expected: old })], {
    content: old,
    entries: [said(old, [clients, suppliers])],
  })
  const item = caseIn(map, clients)
  assert.equal(item.expected, old)
  assert.deepEqual(item.steps, [
    'Digite 51 letras.',
    'Compare o que aconteceu com o resultado esperado.',
  ])
  assert.ok(!item.why.includes('99'))
  assert.notDeepEqual(caseIn(map, suppliers).steps, item.steps)
})

test('a rule under review is not touched by the agent', () => {
  const space = mapOf(said(old, [clients]))
  space.read([])
  const before = JSON.stringify(space.map.cases)
  applyAnswer(space.map, answer([suggestion(old)]), [source(old)])
  assert.equal(JSON.stringify(space.map.cases), before)
})

test('a case of the agent waits for a review when its rule changes', () => {
  const quote = 'A equipe atende em horário comercial.'
  const { map, read, only, accept, added } = ask([suggestion(quote)])
  read([], {}, true)
  assert.equal(confirmed(map).length, 1, 'the sentence is still in the document')
  const next = 'A equipe atende somente em horário comercial.'
  read([said(next, [clients])])
  assert.equal(only().proposal, next)
  accept()
  assert.deepEqual(confirmed(map), [`clientes: ${next}`])
  const review = map.cases.find(({ kind }) => kind === `review:${added[0]?.id}`)
  assert.deepEqual([review?.state, review?.expected], ['question', ''])
  read([said(next, [clients])])
  assert.ok(map.cases.some(({ id }) => id === review?.id))
  sound(map)
})

test('two rules with almost the same title are both kept', () => {
  const content =
    'O gerente deve excluir pedido antigo.\n\nO gerente nunca deve excluir pedido antigo.'
  const quotes = content.split('\n\n')
  const { map } = ask([suggestion(quotes[0] ?? '')], { content })
  const second = applyAnswer(map, answer([suggestion(quotes[1] ?? '')]), [source(content)])
  assert.equal(second?.questions, 1, 'the denial makes it another subject for a person')
})

test('what is outside the agreed shape is counted and never applied', () => {
  const { map } = mapOf(said(old, [clients]))
  const id = caseIn(map, clients).id
  const known = testOf('limite')
  map.tests = [known]
  const link = { case: id, file: known.file, title: known.title }
  const parts = {
    questions: [{ area: 'x', title: 'Qual?' }, { area: clients.id, title: 'Qual o prazo?' }, 7],
    links: [link, link, { ...link, case: 'c-nada' }],
    findings: [{ source: file, text: 'mudou' }, 'x'],
  }
  const cases = [null, 'x', suggestion(old, { steps: 'abra' }), suggestion(old, { area: 3 })]
  const done = applyAnswer(map, answer(cases, parts), [source(old)])
  assert.deepEqual(done, { cases: 0, questions: 1, places: 0, links: 1, refused: 7 })
  assert.equal(applyAnswer(map, { cases: {} }, []), undefined)
  assert.equal(applyAnswer(map, 'texto', []), undefined)
  assert.deepEqual(applyAnswer(map, { cases: [] }, []), {
    ...{ cases: 0, questions: 0, places: 0, links: 0, refused: 0 },
  })
})

test('code never confirms a rule', () => {
  const { map } = mapOf()
  const code: SourceFile = { ...source(old), kind: 'frontend' }
  applyAnswer(map, answer([suggestion(old)]), [code])
  assert.deepEqual(confirmed(map), [])
})

test('the words of the agent stay below the reason that the reading gave', () => {
  const { map, read, only } = mapOf(said(old, [clients]))
  read([doubted(old, 'tentative', clients)])
  const findings = (text: string) => answer([], { findings: [{ source: file, text }] })
  for (const text of ['primeiro', 'segundo', '']) applyAnswer(map, findings(text), [])
  assert.match(only().finding, /^Leitura das fontes, sem IA: .*\nIA: segundo$/)
  read([said(other, [clients])])
  applyAnswer(map, findings('valor novo'), [])
  assert.equal(only().finding, 'valor novo')
})

test('a scenario keeps its own steps', () => {
  const content =
    'Funcionalidade: Nome\nCenário: Limite\nQuando digito 51 letras\nEntão recusa o nome'
  const feature = source(content, 'docs/nome.feature')
  const reading = readingOf(feature)
  const [statement] = reading.statements
  assert.ok(statement)
  const rule = ruleOf(statement)
  const item = definedCase(clients, rule, statement, 'rule:clientes')
  const { map } = mapOf({ rule, cases: [item] })
  const sent = suggestion('digito 51 letras', { source: feature.key, expected: 'recusa' })
  applyAnswer(map, answer([sent]), [feature])
  assert.deepEqual(caseIn(map, clients).steps, item.steps)
  assert.notEqual(evidenceOf(reading, 'Funcionalidade: Nome').doubt, '')
})

test('a quote found in two rules is not enough to choose one', () => {
  const content = 'O nome deve ter 5 letras na loja.\n\nO nome deve ter 5 letras no caixa.'
  assert.match(
    evidenceOf(readingOf(source(content)), 'nome deve ter 5 letras').doubt,
    /mais de uma/,
  )
})

test('only the whole sentence without a doubt is still stated', () => {
  const sentence = 'A equipe atende em 10 dias.'
  const states = (content: string) => stillStates(readingOf(source(content)), sentence)
  assert.equal(states(`# Prazos\n\n${sentence}`), true)
  assert.equal(states(`A equipe atende em 10 dias. Outra frase da loja.`), true)
  const changed = [
    'A equipe atende em 10 dias úteis.',
    'A equipe atende em 10 dias. Exceto na loja física.',
    `${sentence}\n\nExceção: loja física.`,
    `## Hipóteses\n\n${sentence}`,
    `<!-- ${sentence} -->`,
    'Outro texto da loja.',
  ]
  for (const content of changed) assert.equal(states(content), false, content)
  const longer = 'Na loja, a equipe atende em 10 dias. Exceto na véspera.'
  assert.equal(states(`${longer}\n\n${sentence}`), true, 'the exact one can come later')
})

test('a finding has a neutral title and says who wrote each part', () => {
  assert.equal(findingBlock(''), '')
  const own = `${readingMark}a frase mudou.`
  const cases = [
    ['valor <novo>', ['<p>IA: valor &lt;novo&gt;</p>']],
    [own, [`<p>${own}</p>`]],
    [`${own}\nIA: valor novo`, [`<p>${own}</p>`, '<p>IA: valor novo</p>']],
  ] as const
  for (const [finding, parts] of cases) {
    const html = findingBlock(finding)
    assert.ok(html.includes('O que foi encontrado'))
    assert.ok(!html.includes('O que a IA encontrou'))
    for (const part of parts) assert.ok(html.includes(part), part)
  }
})

test('the real flow counts a suggested screen and notices a sentence that grew', async (t) => {
  const box = sandbox()
  const quote = 'A equipe atende em horário comercial.'
  const waiting = 'O cancelamento só vale no fim do período.'
  const agent = async (call: AgentCall) => {
    // type rationale: the context is the JSON that the module under test wrote.
    const asked = JSON.parse(call.context) as { areas: { id: string; name: string }[] }
    const area = asked.areas.find(({ name }) => name === 'Pedidos')?.id
    const about = { area, source: 'demo/loja:docs/manual.md' }
    return {
      answer: answer([suggestion(quote, about), suggestion(waiting, about)]),
      ...{ text: '', remark: '', model: 'fake', session: '', durationMs: 1, costUsd: undefined },
    }
  }
  const space = openShop(box, { allowed: true, agents: { claude: agent } })
  t.after(async () => {
    await space.close()
    box.dispose()
  })
  const map = space.coverage
  assert.ok(map)
  await map.start({ version: '1', picked: ['frontend', 'documents'] })
  const total = map.need().cases.length
  map.update.start('claude')
  for (let turn = 0; map.update.running && turn < 500; turn++)
    await new Promise((done) => setTimeout(done, 5))
  assert.equal(map.need().update?.status, 'done')
  const { impact } = map.need().history[0] ?? {}
  assert.equal(impact, '1 caso sugerido pela IA, 1 tela sugerida para conferir.')
  assert.equal(map.need().cases.length, total + 1, 'the suggested screen is not a new item')

  await map.refresh()
  assert.deepEqual(map.pending, [])
  box.write('web', 'docs/manual.md', shopManual.replace('comercial.', 'comercial da matriz.'))
  await map.refresh()
  const found = map.need().decisions.map(({ status, current }) => [status, current])
  assert.deepEqual(found, [['pending', quote]])
  assert.ok(map.need().decisions[0]?.finding.startsWith(readingMark))
  assert.ok(
    confirmed(map.need()).some((item) => item.endsWith(quote)),
    'the person decides',
  )
})

test('private rules do not go to the agent', () => {
  const { map } = mapOf(said(old, [clients]))
  const rule = map.rules[0]
  assert.ok(rule)
  assert.ok(questionFor(map, []).call.context.includes(old))
  rule.origin = 'knowledge'
  assert.ok(!questionFor(map, []).call.context.includes(old))
})

// Contracts and versions.

/** A contract with one operation, `POST /x`, whose body has this schema. */
const apiOf = (schema: object, responses: object = { 200: {}, 400: {} }) =>
  JSON.stringify({
    ...{ openapi: '3.0.3', info: { title: 'x', version: '1' } },
    paths: {
      '/x': { post: { requestBody: { content: { 'application/json': { schema } } }, responses } },
    },
  })
const fieldOf = (field: object) => ({ properties: { n: field } })
const limited = (maximum: number) => apiOf(fieldOf({ type: 'integer', maximum }))
const optional = fieldOf({ type: 'integer' })
const demanding = { ...optional, oneOf: [{ required: ['n'] }] }

/** A map read from a contract, with the test of each kind of case in a file of its own. */
function contractMap(first: string) {
  const map = emptyMap('1', ['contract'], 't0')
  let clock = 0
  const read = (content: string) => {
    const base = { key: 'd:o.json', path: 'o.json', digest: content, content } as const
    const files: SourceFile[] = [{ ...base, kind: 'contract', changed: 0 }]
    const material: Material = { files, gaps: [], unread: [], knowledge: [], tickets: [] }
    mergeDraft(map, deriveDraft(material, ['contract']), () => false, `t${++clock}`)
    sound(map)
  }
  read(first)
  const kindsOf = () =>
    map.cases.flatMap(({ kind, rule }) => (rule && kind !== 'valid' ? [kind] : [])).toSorted()
  const get = (kind: string) => map.cases.find((item) => item.kind === kind)
  const pending = () => map.decisions.filter(({ status }) => status === 'pending')
  const decide = (accept: boolean) => {
    const [decision, ...rest] = pending()
    assert.ok(decision)
    assert.deepEqual(rest, [])
    if (accept) acceptRule(map, decision, `t${++clock}`, () => [])
    else keepRule(map, decision, `t${++clock}`)
    sound(map)
  }
  map.tests = map.cases.map(({ id, kind }) => ({ ...testOf(markerOf(id)), file: `qa:${kind}` }))
  return { map, read, kindsOf, get, pending, decide }
}

test('a case that the contract stopped giving waits for a decision', () => {
  const { map, read, kindsOf, get, pending, decide } = contractMap(apiOf(optional))
  const absent = get('absent')
  const kinds = kindsOf()
  assert.equal(absent?.expected, 'Aceitar · 200')
  read(apiOf(demanding))
  const [decision] = pending()
  assert.equal(decision?.current, decision?.proposal, 'the text of the field is the same')
  assert.match(decision?.finding ?? '', /não confirma mais: n · Campo opcional ausente\. /)
  assert.equal(get('absent'), absent, 'the confirmed case stays until the person decides')
  assert.ok(map.cases.some(({ kind }) => kind === 'unread-body'))
  read(apiOf(demanding))
  assert.equal(pending()[0]?.id, decision?.id)

  decide(true)
  const after = kinds.filter((kind) => kind !== 'absent')
  assert.deepEqual(kindsOf(), after)
  for (const kind of after) assert.equal(get(kind)?.outdated, undefined, `${kind} is the same`)
  read(apiOf(demanding))
  assert.deepEqual([pending(), kindsOf()], [[], after], 'the next reading agrees')

  read(apiOf(optional))
  assert.deepEqual([get('absent')?.id, pending()], [absent.id, []])
  assert.deepEqual(get('absent')?.outdated, { 'qa:absent': 'd1' }, 'the old test does not count')
})

test('a case that the person kept is not asked about again', () => {
  const { read, get, pending, decide } = contractMap(apiOf(optional))
  read(apiOf(demanding))
  decide(false)
  read(apiOf(demanding))
  assert.deepEqual(pending(), [])
  assert.equal(get('absent')?.state, 'defined')
})

test('a decision goes away when the contract gives the case again', () => {
  const { read, get, pending } = contractMap(apiOf(optional))
  const absent = get('absent')
  read(apiOf(demanding))
  assert.equal(pending().length, 1)
  read(apiOf(optional))
  assert.deepEqual([pending(), get('absent')], [[], absent])
})

test('a field can lose every case and keep its text', () => {
  const accepted = { 200: {} }
  const { read, kindsOf, pending, decide } = contractMap(apiOf(optional, accepted))
  assert.deepEqual(kindsOf(), ['absent'])
  read(apiOf(demanding, accepted))
  assert.equal(pending()[0]?.kind, 'changed')
  decide(true)
  assert.deepEqual(kindsOf(), [])
  read(apiOf(demanding, accepted))
  assert.deepEqual([pending(), kindsOf()], [[], []])
})

test('a new limit only takes the credit of the cases that it changed', () => {
  const { read, get, decide, map } = contractMap(limited(10))
  read(limited(20))
  decide(true)
  assert.equal(get('max')?.input, '20')
  const lost = map.cases.flatMap(({ kind, outdated }) => (outdated ? [kind] : []))
  assert.deepEqual(lost.toSorted(), ['above-max', 'max'])
})

test('a longer list takes the credit of the value outside it', () => {
  const list = (...values: string[]) => apiOf(fieldOf({ type: 'string', enum: values }))
  const { read, get, decide } = contractMap(list('A', 'B'))
  const before = get('outside-list')
  read(list('A', 'B', 'C'))
  decide(true)
  const after = get('outside-list')
  assert.deepEqual([after?.id, after?.input], [before?.id, before?.input])
  assert.deepEqual(after?.outdated, { 'qa:outside-list': 'd1' })
  assert.equal(get('absent')?.outdated, undefined)
})

test('a field that became required takes the credit of the request without it', () => {
  const { read, get, decide } = contractMap(apiOf(optional))
  read(apiOf({ ...optional, required: ['n'] }))
  decide(true)
  const absent = get('absent')
  assert.deepEqual([absent?.expected, absent?.input], ['Recusar · 400', 'Campo ausente'])
  assert.deepEqual(absent?.outdated, { 'qa:absent': 'd1' })
  assert.equal(get('type')?.outdated, undefined)
})

test('rereading the same sources after a conflict keeps every case ID', () => {
  const { map, read, accept } = mapOf(said(old, [clients]))
  read([doubted(old, 'conflict', carriers)])
  accept()
  read([said(old, [clients])], { unread: [file] })
  assert.equal(caseIn(map, carriers).kind, 'conflict')
  read([said(old, [clients])])
  read([said(old, [suppliers])])
  const state = () => map.cases.map(({ id }) => id).toSorted()
  const first = state()
  read([said(old, [suppliers])])
  assert.deepEqual(state(), first)
  sound(map)
})

test('a question that was answered by a new screen leaves at once', () => {
  const asked = said(old, [clients])
  asked.cases.push(...doubted(old, 'mention', carriers).cases)
  const { map, read, only } = mapOf(asked)
  assert.equal(caseIn(map, carriers).kind, 'mention')
  read([said(other, [clients]), said(old, [suppliers])])
  assert.ok(!map.cases.some(({ kind }) => kind === 'mention'))
  assert.deepEqual(confirmed(map), [`clientes: ${old}`, `fornecedores: ${old}`])
  assert.equal(only().proposal, other)
  sound(map)
})

test('what a contract gives and takes at once is one decision', () => {
  const { map, read, only, accept } = mapOf()
  const entry = (...kinds: string[]): Entry => {
    const base = { text: 'n: inteiro', file, title: 'o.json', line: 1, section: 'n' } as const
    const statement = { ...base, key: 'op#body:n', origin: 'contract' } as const
    const rule = ruleOf(statement)
    return { rule, cases: kinds.map((kind) => definedCase(clients, rule, statement, kind)) }
  }
  const kindsOf = (cases: Case[]) =>
    cases.flatMap(({ rule, kind }) => (rule ? [kind] : [])).toSorted()
  read([entry('absent', 'type')])
  read([entry('null', 'type')])
  assert.deepEqual(kindsOf(only().cases), ['null', 'type'])
  assert.deepEqual(kindsOf(map.cases), ['absent', 'type'], 'the new case waits too')
  accept()
  assert.deepEqual(kindsOf(map.cases), ['null', 'type'])
  sound(map)
})

test('the same screen can leave a sentence twice', () => {
  const both = [clients, suppliers]
  const { map, read } = mapOf(said(old, both))
  const lost = caseIn(map, clients).id
  const first = map.rules[0]
  assert.ok(first)
  // The rule that was divided the first time is still here, with another text.
  const apart: Rule = { ...first, id: idOf('r', first.id, lost), text: other }
  map.rules.push(apart)
  map.cases.push({ ...caseIn(map, clients), id: 'c-apart', rule: apart.id, expected: other })
  read([said(old, [suppliers]), said(other, [clients])])
  assert.equal(map.rules.filter(({ text }) => text === old).length, 2)
  assert.deepEqual(confirmed(map), [
    `clientes: ${old}`,
    `clientes: ${other}`,
    `fornecedores: ${old}`,
  ])
  sound(map)
})

test('a request is a record that no reading or decision changes', () => {
  const { map, read, accept } = mapOf(said(old, [clients]))
  const request = { id: 'pedido', created: 't0', cases: [caseIn(map, clients).id, 'c-gone'] }
  map.requests = [structuredClone(request)]
  map.plan = [...request.cases]
  read([])
  accept()
  assert.deepEqual([map.requests, map.plan], [[request], []])
})

test('an accepted rule never points to a screen that left the map', () => {
  const { map, read, accept } = mapOf(said(old, [clients]))
  read([said(other, [suppliers, carriers], 'Clientes')])
  // The document could not be read, and meanwhile both screens left the product.
  read([], { areas: [clients], unread: [file] })
  accept()
  assert.deepEqual(confirmed(map), [])
  const waiting = map.cases.flatMap(({ rule, kind, area }) => (rule ? [[kind, area]] : []))
  assert.deepEqual(waiting, [['place', unplacedArea.id]])
  sound(map)
  read([said(other, [clients])], { areas: [clients] })
  assert.ok(!map.areas.some(({ id }) => id === unplacedArea.id), 'the empty area leaves again')
  assert.deepEqual(confirmed(map), [`clientes: ${other}`])
})

/** The map of one version, with a test that carries the mark of its only case. */
function versionOf(entry: Entry, outdated?: string) {
  const { map } = mapOf(entry)
  const item = caseIn(map, clients)
  map.tests = [testOf(markerOf(item.id))]
  if (outdated) item.outdated = { 'qa:a.spec.ts': outdated }
  return map
}
/** A rule of the private library. Its name does not depend on its text. */
function approved(text: string, input = ''): Entry {
  const base = { text, file, title: 'x', line: 1, section: 'x', key: 'k' } as const
  const statement = { ...base, origin: 'knowledge' } as const
  const rule = ruleOf(statement)
  return { rule, cases: [{ ...definedCase(clients, rule, statement), input }] }
}
/** Version of the test that loses credit in a new map, after a look at the other ones. */
function lostIn(entry: Entry, maps: CoverageMap[], damaged = false) {
  const next = versionOf(entry)
  distrustVersions(next, new Set(), () => ({ maps, damaged }))
  return caseIn(next, clients).outdated?.['qa:a.spec.ts']
}

test('a test only counts in another version when it checks the same there', () => {
  const next = approved(other)
  const same = versionOf(approved(other))
  const different = versionOf(approved(old))
  assert.equal(lostIn(next, []), undefined, 'there is nothing to compare')
  assert.equal(lostIn(next, [same]), undefined)
  assert.equal(lostIn(next, [different]), 'd1')
  assert.equal(lostIn(next, [versionOf(approved(other, '51'))]), 'd1', 'another input')
  assert.equal(lostIn(next, [same, different]), 'd1', 'it already checked another rule')
  assert.equal(lostIn(next, [different, same]), 'd1', 'the order does not decide')
  assert.equal(lostIn(next, [same, versionOf(approved(old), 'd1')]), undefined)
  assert.equal(lostIn(next, [versionOf(approved(other), 'd1')]), 'd1', 'it had no credit there')
  assert.equal(lostIn(next, [versionOf(approved(other), 'd0')]), undefined, 'it changed there')
})

test('a damaged map of another version leaves the doubt in the credit', () => {
  assert.equal(lostIn(approved(other), [], true), 'd1')
  assert.equal(lostIn(approved(other), [versionOf(approved(other))], true), undefined)
})

test('a version that read the test knows more than one that only has the case', () => {
  const unread = versionOf(approved(other))
  unread.tests = []
  assert.equal(lostIn(approved(other), [unread]), undefined, 'nobody read it elsewhere')
  assert.equal(lostIn(approved(other), [unread, versionOf(approved(old), 'd1')]), 'd1')
})

test('a rule that another version left is compared too', () => {
  const past = versionOf(approved(old))
  mergeDraft(past, draftOf([]), () => false, 't2')
  const [decision] = past.decisions
  assert.ok(decision)
  acceptRule(past, decision, 't3', () => [])
  assert.deepEqual(confirmed(past), [])
  assert.equal(lostIn(approved(other), [past]), 'd1')
})

test('only new cases with tests open the other versions', () => {
  const never = () => assert.fail('no other map is needed')
  const map = versionOf(said(old, [clients]))
  distrustVersions(map, new Set(map.cases.map(({ id }) => id)), never)
  map.tests = []
  distrustVersions(map, new Set(), never)
  assert.equal(caseIn(map, clients).outdated, undefined)
})

/** The real flow with versions of one contract, whose tests are written from the open map. */
function versionedShop(t: TestContext) {
  const box = sandbox()
  const publish = (maximum: number) => box.write('web', 'docs/openapi.json', limited(maximum))
  publish(10)
  const space = openShop(box)
  t.after(async () => {
    await space.close()
    box.dispose()
  })
  const { coverage } = space
  assert.ok(coverage)
  const get = (kind: string) => {
    const item = coverage.need().cases.find((entry) => entry.kind === kind)
    assert.ok(item, kind)
    return item
  }
  const kinds = ['max', 'above-max', 'absent']
  const automate = (note: string) => {
    const lines = kinds.map((kind) => {
      const title = markerOf(get(kind).id)
      return `test('${title}', () => { expect(1).toBe(1) }) // ${note}`
    })
    box.write('qa', 'specs/n.spec.ts', lines.join('\n'))
  }
  const start = (version: string) => coverage.start({ version, picked: ['contract'] })
  /** Whether the test of each kind counts as automation. */
  const counts = () => kinds.map((kind) => (coverage.tests.get(get(kind).id) ?? []).some(credits))
  return { box, publish, coverage, get, automate, start, counts }
}

test('a new version does not take the credit of a test for another limit', async (t) => {
  const { publish, coverage, get, automate, start, counts } = versionedShop(t)
  await start('1')
  automate('ten')
  await coverage.refresh()
  assert.deepEqual(counts(), [true, true, true])
  const first = coverage.need()
  const [known] = first.tests
  assert.ok(known)
  first.plan = [get('max').id]
  first.later = [get('absent').id]
  first.links = [{ case: get('type').id, file: known.file, title: known.title, status: 'reviewed' }]
  coverage.save()
  const saved = JSON.stringify(first)

  publish(20)
  await start('2')
  assert.equal(get('max').input, '20')
  assert.deepEqual(counts(), [false, false, true])
  const { plan, later, links, decisions } = coverage.need()
  assert.deepEqual([plan, later, links, decisions], [[], [], [], []], 'nothing is inherited')
  await coverage.refresh()
  assert.deepEqual(counts(), [false, false, true], 'another reading does not bring it back')
  automate('twenty')
  await coverage.refresh()
  assert.deepEqual(counts(), [true, true, true], 'the test changed')
  coverage.open('1')
  assert.equal(JSON.stringify(coverage.need()), saved, 'the first version is untouched')

  publish(10)
  await start('3')
  assert.deepEqual(counts(), [false, false, true], 'the test now checks the limit of 20')
  publish(20)
  await start('4')
  assert.deepEqual(counts(), [true, true, true])
})

test('a version that cannot be read does not stop the next one, and gives no credit', async (t) => {
  const { box, coverage, automate, start, counts } = versionedShop(t)
  await start('1')
  automate('ten')
  await coverage.refresh()
  const db = new DatabaseSync(join(box.folder, 'home', 'axiom.db'))
  db.exec("UPDATE coverage_maps SET body='{}'")
  db.close()
  await start('2')
  assert.deepEqual(counts(), [false, false, false])
  automate('checked again')
  await coverage.refresh()
  assert.deepEqual(counts(), [true, true, true])
})

test('a test arriving after version creation must still match its rule', async (t) => {
  const { box, publish, coverage, automate, start, counts } = versionedShop(t)
  await start('1')
  automate('ten')
  await coverage.refresh()
  box.remove('qa', 'specs/n.spec.ts')
  publish(20)
  await start('2')
  automate('ten')
  await coverage.refresh()
  assert.deepEqual(counts(), [false, false, true])
  automate('twenty')
  await coverage.refresh()
  assert.deepEqual(counts(), [true, true, true])
  automate('ten')
  await coverage.refresh()
  assert.deepEqual(counts(), [false, false, true])
})
