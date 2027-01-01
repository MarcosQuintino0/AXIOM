/** What refuses a delivery, what only becomes a reservation and what a person has to know. */
import assert from 'node:assert/strict'
import test from 'node:test'

import type { Check } from '../../src/modules/axiom/investigate/kit.js'
import { readOpinion, readPlan, standing } from '../../src/modules/axiom/investigate/plan.js'
import {
  pendingOf,
  type Report,
  reportOf,
  verdictName,
} from '../../src/modules/axiom/investigate/report.js'
import { reportText } from '../../src/modules/axiom/investigate/report-text.js'
import { review, type TestResult } from '../../src/modules/axiom/investigate/review.js'
import { Room } from '../../src/modules/axiom/investigate/room.js'
import { SavedTests } from '../../src/modules/axiom/investigate/saved.js'
import { sampleReport } from '../support/investigate-desk.js'

const old: Check = {
  name: 'sala bloqueada',
  got: true,
  wanted: false,
  passed: false,
  rule: '',
  after: 1,
}
const worse = { ...old, name: 'sala livre' }
const side = (...checks: Check[]) => {
  const moments = { born: 0, seeded: 0, started: 0, ended: 0 }
  return { steps: [], checks, error: '', videos: [], folder: '', ...moments }
}
const result: TestResult = {
  id: 'a',
  title: 'A',
  before: side(old, { ...worse, got: false, passed: true }),
  after: side(old, worse),
  differences: [],
}
const check = (kind: string, verdict: string, ...names: string[]) =>
  review({
    plan: readPlan({ tipo: kind, entendi: 'Ver se dá para liberar.', exige: ['bloqueio'] }),
    results: new Map([['a', result]]),
    opinion: readOpinion({
      veredito: verdict,
      resumo: 'Há defeito.',
      itens: { E1: { provas: ['a: sala bloqueada'] } },
      defeitos: names.map((name) => ({ titulo: name, provas: [`a: ${name}`] })),
    }),
    changes: [],
    failed: new Map(),
    unstable: new Map(),
    withdrawn: [],
    written: () => false,
  }).join('\n')

void test('what was already wrong does not stop a release that nobody complained about', () => {
  assert.match(check('chamado', 'aprovar', 'sala bloqueada'), /o veredito é reprovar/)
  const both = check('conferencia', 'aprovar', 'sala bloqueada')
  assert.doesNotMatch(both, /reprovar|reproducao|Aprovar exige/)
  assert.match(check('conferencia', 'reprovar', 'sala bloqueada'), /reprovar não se sustenta/)
  // Something new refuses it, whoever asked.
  const names = ['sala bloqueada', 'sala livre']
  assert.match(check('conferencia', 'aprovar', ...names), /"sala livre" tem prova de algo novo/)
  assert.equal(check('conferencia', 'reprovar', ...names), '')
})

const look = (name: string, got: unknown, wanted: unknown): Check => {
  return { name, got, wanted, passed: got === wanted, rule: '', after: 1 }
}
const resultOf = (
  before: Check[],
  after: Check[],
  differences: TestResult['differences'] = [],
): TestResult => {
  return { id: 'a', title: 'Painel', before: side(...before), after: side(...after), differences }
}
const written = (kind: string, changes: object) => {
  const plan = readPlan({ tipo: kind, entendi: 'Ver se dá para liberar.', exige: ['guardar'] })
  const opinion = readOpinion({ veredito: 'aprovar', resumo: 'Certo.', ...changes })
  // Only the question that the opinion answers, because the room asks for all of them.
  const always = standing(plan.kind, []).filter(({ id }) => opinion.answers[id])
  return { plan: { ...plan, items: [...plan.items, ...always] }, opinion }
}
const asked = (
  found: TestResult,
  kind: string,
  changes: object,
  results = new Map([['a', found]]),
) =>
  review({
    ...written(kind, changes),
    results,
    changes: [],
    failed: new Map(),
    unstable: new Map(),
    withdrawn: [],
    written: () => false,
  }).join('\n')

void test('something new that is lost beside an old field refuses the delivery', () => {
  // The previous version did not have the field, so both answers are empty and look the same.
  const both = [look('sozinha', 'frágil', 'frágil'), look('com frete', undefined, 'frágil')]
  const lost = resultOf([look('sozinha', undefined, 'frágil'), both[1]!], both)
  const found = {
    itens: { E1: { provas: ['a: sozinha'] }, J1: { provas: ['a: com frete'] } },
    defeitos: [{ titulo: 'Observação some com o frete', provas: ['a: com frete'] }],
  }
  for (const kind of ['chamado', 'conferencia']) {
    assert.match(asked(lost, kind, found), /do próprio pedido, então o veredito é reprovar/)
    assert.equal(asked(lost, kind, { ...found, veredito: 'reprovar' }), '')
    // The word alone is not a defect of the opinion, even beside another one.
    const more = { ...found, veredito: 'reprovar', diferencas: { 'a#9': 'defeito: sumiu' } }
    assert.equal(asked(lost, kind, more), '')
    const other = new Map([
      ['a', lost],
      ['b', { ...lost, id: 'b', before: undefined, after: side(look('x', 1, 1)) }],
    ])
    const loose = { ...more, diferencas: { 'b#1': 'defeito: o telefone sumiu' } }
    assert.match(asked(lost, kind, loose, other), /b#1: a diferença está explicada como defeito/)
    const refused = { ...loose, descartados: { b: 'o teste clica no lugar errado' } }
    assert.equal(asked(lost, kind, refused, other), '')
  }
  const search = { ...found, veredito: 'responder' }
  assert.equal(asked(lost, 'busca', search), '')
})

void test('an old defect that reaches a case that used to work is a new one there', () => {
  const same = [look('guarda', 1, 1), look('o sábado aparece', 0, 1)]
  const gone = resultOf(same, same, [
    { step: '5', label: 'tela painel', lost: ['mostrava: Reserva de sábado'], changed: [] },
  ])
  const old = {
    itens: { E1: { provas: ['a: guarda'] } },
    defeitos: [{ titulo: 'Painel sem o sábado', provas: ['a: o sábado aparece'] }],
    diferencas: { 'a#5': 'é o defeito antigo, que já existia' },
  }
  const text = asked(gone, 'conferencia', old)
  assert.match(text, /está como defeito antigo, mas em a a anterior tinha algo.*Reserva de sábado/)
  const told = { ...old, duvidas: { 'piorou a': 'a lista só vai até sexta' } }
  assert.equal(asked(gone, 'conferencia', told), '')
  // The explanation stays in front of the person who decides.
  const room = new Room({
    folder: '/sala',
    sources: [],
    recipe: undefined,
    saved: new SavedTests('/guardados'),
    knowledge: [],
    bench: { env: {}, offline: {}, browser: () => Promise.resolve('') },
    onProgress: () => undefined,
  })
  Object.assign(room, written('conferencia', told), { pending: [] })
  room.deliveries = [{ repository: 'a/b', before: 'e', after: 'f' }]
  room.results.set('a', gone)
  const spent = { turns: 1, ms: 1, costUsd: 0, model: '', denied: [], problem: '' }
  const ending = { product: 'loja', request: 'ver', root: '/', refused: [], turnedOff: [] }
  const report = reportOf({ ...ending, room, spent, untouched: true })
  assert.equal(verdictName(report), 'Aprovado com ressalva')
  assert.match(reportText(report), /\(já existia antes\)/)
  assert.match(reportText(report), /a versão anterior tinha algo.*a lista só vai até sexta/)
  assert.doesNotMatch(reportText(report), /O que a entrega mudou no que foi testado/)
  // A second thing in the same test is not hidden behind the title of the defect.
  const second = { ...told, diferencas: { 'a#5': 'defeito: o sábado sumiu' } }
  Object.assign(room, written('conferencia', second))
  const both = reportText(reportOf({ ...ending, room, spent, untouched: true }))
  assert.match(both, /O que a entrega mudou no que foi testado:\n\n- mostrava: Reserva de sábado/)
  // What left is never cut, even behind many changes of value, and a correction is not a defect.
  const values = Array.from({ length: 7 }, (_, index) => `valor ${index}: 1 → 2`)
  const many = [
    { step: '1', label: 'GET /painel', lost: [], changed: values },
    { step: '5', label: 'tela painel', lost: ['mostrava: Reserva de sábado'], changed: [] },
    { step: '6', label: 'GET /total', lost: [], changed: ['total: 3 → 4'] },
    {
      step: '7',
      label: 'GET /senha',
      lost: [],
      changed: ['era recusado (403) e passou a ser aceito (200)'],
    },
  ]
  room.results.set('a', resultOf(same, same, many))
  const marks = {
    'a#1': 'defeito',
    'a#5': 'defeito',
    'a#6': 'defeito corrigido: o total',
    'a#7': 'defeito corrigido só em parte',
  }
  Object.assign(room, written('conferencia', { ...told, diferencas: marks }))
  const cut = reportText(reportOf({ ...ending, room, spent, untouched: true }))
  const listed =
    /testado:\n\n- mostrava: Reserva de sábado\n- valor 0.*\n- era recusado.*\n- valor 1.*\n- valor 2.*\n- e mais 4 mudanças/
  assert.match(cut, listed)
  assert.match(cut, /defeito corrigido: o total/)
})

void test('the title never says only approved when the request failed or a good test left', () => {
  const named = (change: Partial<Report>) => {
    const deliveries = [{ repository: 'a/b', before: 'e', after: 'f' }]
    const report = sampleReport({ verdict: 'aprovar', kind: 'conferencia', deliveries, ...change })
    return verdictName({ ...report, defects: [] })
  }
  const item = { id: 'E1', text: 'O cupom dá 10%', tests: ['a'], note: '' }
  assert.equal(named({ items: [{ ...item, situation: 'provado' }] }), 'Aprovado')
  assert.equal(named({ items: [{ ...item, situation: 'falhou' }] }), 'Aprovado com ressalva')
  const thrown = { id: 'a', title: 'A', why: 'x', broke: true }
  assert.equal(named({ items: [], discarded: [thrown] }), 'Aprovado com ressalva')
  assert.equal(pendingOf({ ...sampleReport(), verdict: 'reprovar', discarded: [thrown] }), 0)
  const text = reportText(sampleReport({ kind: 'conferencia' }))
  assert.match(text, /Olhado como conferência antes de liberar/)
  assert.doesNotMatch(reportText(sampleReport({ kind: 'chamado' })), /Olhado como conferência/)
})
