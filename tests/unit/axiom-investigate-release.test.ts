/** What refuses a delivery, what only becomes a reservation and what a person has to know. */
import assert from 'node:assert/strict'
import test from 'node:test'

import type { Check } from '../../src/modules/axiom/investigate/kit.js'
import { readOpinion } from '../../src/modules/axiom/investigate/opinion.js'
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
const opinionOf = (
  kind: string,
  { explicacoes, ...changes }: { explicacoes?: object; defeitos?: object[] },
) =>
  readOpinion({
    tipo: kind,
    // Nobody complained in these, so there is no problem to reproduce.
    explicacoes: { reproducao: 'ninguém reclamou', ...explicacoes },
    entendi: 'Ver se dá para liberar.',
    veredito: 'aprovar',
    resumo: 'Certo.',
    ...changes,
  })
const asked = (found: TestResult, kind: string, changes: object, ...others: TestResult[]) =>
  review({
    results: new Map([found, ...others].map((it) => [it.id, it])),
    opinion: opinionOf(kind, changes),
    failed: new Map(),
    unstable: new Map(),
    written: () => false,
  }).join('\n')
const demand = (...names: string[]) => [
  { exige: 'bloqueio', provas: names.map((name) => `a: ${name}`) },
]

void test('what was already wrong does not stop a release, unless the delivery promised it', () => {
  const check = (veredito: string, names: string[]) =>
    asked(result, 'chamado', {
      veredito,
      pedido: [{ exige: 'bloqueio', nota: 'não dá para ver aqui' }],
      defeitos: names.map((name) => ({
        titulo: name,
        gravidade: 'grave',
        regra: 'x',
        provas: [`a: ${name}`],
      })),
    })
  const names = ['sala bloqueada', 'sala livre']
  const fine = { ...old, name: 'sala certa', got: false, passed: true }
  const before = { ...result, after: side(old, fine), before: side(old, fine) }
  const proved = { pedido: demand('sala certa') }
  const one = [
    { titulo: 'sala bloqueada', gravidade: 'grave', regra: 'x', provas: ['a: sala bloqueada'] },
  ]
  assert.equal(asked(before, 'chamado', { ...proved, defeitos: one }), '')
  assert.match(
    asked(before, 'chamado', { defeitos: one, veredito: 'reprovar' }),
    /reprovar não se sustenta/,
  )
  // Something new refuses it, whoever asked.
  assert.match(check('aprovar', names), /"sala livre" tem prova de algo grave e novo/)
  assert.equal(check('reprovar', names), '')
  const promised = { defeitos: one, pedido: demand('sala bloqueada') }
  assert.match(asked(before, 'chamado', promised), /do próprio pedido, então o veredito é reprovar/)
  assert.equal(asked(before, 'chamado', { ...promised, veredito: 'reprovar' }), '')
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
void test('something new that is lost beside an old field is never called old', () => {
  // The previous version did not have the field, so both answers are empty and look the same.
  const both = [look('sozinha', 'frágil', 'frágil'), look('com frete', undefined, 'frágil')]
  const lost = resultOf([look('sozinha', undefined, 'frágil'), both[1]!], both)
  const found = {
    pedido: demand('sozinha'),
    defeitos: [
      {
        titulo: 'Observação some com o frete',
        gravidade: 'grave',
        regra: 'x',
        provas: ['a: com frete'],
      },
    ],
  }
  assert.match(asked(lost, 'chamado', found), /pode nem existir lá\. Aprovar não se sustenta/)
  assert.equal(asked(lost, 'chamado', { ...found, veredito: 'reprovar' }), '')
  // The same absence without anything new in the test is an old defect.
  const same = look('outra', 1, 1)
  const alone = resultOf([both[1]!, same], [both[1]!, same])
  const older = { ...found, pedido: demand('outra') }
  assert.equal(asked(alone, 'chamado', older), '')
  assert.match(asked(alone, 'chamado', { ...older, veredito: 'reprovar' }), /não se sustenta/)
})

void test('an old defect, or one about something else, never explains what is gone', () => {
  const gone = [
    { step: '5', label: 'tela painel', lost: ['mostrava: Reserva de sábado'], changed: [] },
  ]
  const same = [look('guarda', 1, 1), look('total', 0, 1)]
  const blamed = (veredito: string, prova: string) => ({
    veredito,
    pedido: demand('guarda'),
    defeitos: [{ titulo: 'Total errado', gravidade: 'grave', regra: 'x', provas: [prova] }],
    explicacoes: { 'a#5': 'defeito: o sábado sumiu' },
  })
  const open = /"a#5" tela painel: mostrava: Reserva de sábado/
  // The total was already wrong, so it is no cause of something that the delivery took away.
  assert.match(asked(resultOf(same, same, gone), 'chamado', blamed('aprovar', 'a: total')), open)
  // This one is new, but it is in another test, and nothing like the reservation is gone there.
  const fine = [look('guarda', 1, 1)]
  const broke = { ...resultOf([look('total', 1, 1)], [look('total', 0, 1)]), id: 'b' }
  const elsewhere = asked(
    resultOf(fine, fine, gone),
    'chamado',
    blamed('reprovar', 'b: total'),
    broke,
  )
  assert.match(elsewhere, open)
  // In the test of the new defect it may be an effect, and the sentence is accepted.
  const beside = resultOf([look('guarda', 1, 1), look('total', 1, 1)], same, gone)
  assert.equal(asked(beside, 'chamado', blamed('reprovar', 'a: total')), '')
})

void test('an old defect that reaches a case that used to work is a new one there', () => {
  const same = [look('guarda', 1, 1), look('o sábado aparece', 0, 1)]
  const gone = resultOf(same, same, [
    { step: '5', label: 'tela painel', lost: ['mostrava: Reserva de sábado'], changed: [] },
    { step: '6', label: 'GET /total', lost: [], changed: ['total: 3 → 4'] },
  ])
  const accused = {
    pedido: [{ exige: 'guardar', provas: ['a: guarda'] }],
    defeitos: [
      {
        titulo: 'Painel sem o sábado',
        gravidade: 'grave',
        regra: 'x',
        provas: ['a: o sábado aparece'],
      },
    ],
  }
  const text = asked(gone, 'chamado', accused)
  assert.match(text, /"a#5" tela painel: mostrava: Reserva de sábado/)
  assert.doesNotMatch(text, /3 → 4/)
  const told = { ...accused, explicacoes: { 'a#5': 'a lista só vai até sexta' } }
  assert.equal(asked(gone, 'chamado', told), '')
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
  room.deliveries = [{ repository: 'a/b', before: 'e', after: 'f' }]
  room.results.set('a', gone)
  room.pending = []
  const spent = { turns: 1, ms: 1, costUsd: 0, model: '', denied: [], problem: '' }
  const ending = { product: 'loja', request: 'ver', root: '/', refused: [], turnedOff: [] }
  const reported = (changes: object) => {
    room.opinion = opinionOf('chamado', changes)
    return reportOf({ ...ending, room, spent, untouched: true })
  }
  const report = reported(told)
  assert.equal(verdictName(report), 'Aprovado com ressalva')
  // Only the message of a refusal left, and the action was already refused.
  const refusal = { lost: ['errors sumiu'], changed: ['status 422 → 403'] }
  room.results.set('a', { ...gone, differences: [{ step: '5', label: 'POST /a', ...refusal }] })
  assert.equal(verdictName(reported(accused)), 'Aprovado')
  room.results.set('a', gone)
  assert.match(reportText(report), /## Defeitos que já existiam[^]*\(grave, já existia antes\)/)
  assert.match(reportText(report), /O que saiu e por que está certo[^]*a lista só vai até sexta/)
  const inTests =
    /O que a versão anterior tinha nesses testes e sumiu:\n\n- mostrava: Reserva de sábado/
  assert.doesNotMatch(reportText(report), inTests)
  // A second thing in the same test is not hidden behind the title of the defect.
  const second = { ...told, explicacoes: { 'a#5': 'defeito: o sábado sumiu' } }
  assert.match(reportText(reported(second)), inTests)
  // The same loss in another test, told as an effect of this defect, also reaches the person.
  const other = {
    step: '2',
    label: 'GET /nota',
    lost: ['mostrava: Reserva de sábado'],
    changed: [],
  }
  room.results.set('b', { ...resultOf([look('ok', 1, 1)], [look('ok', 1, 1)], [other]), id: 'b' })
  const effect = { ...told, explicacoes: { ...told.explicacoes, 'b#2': 'defeito: o sábado some' } }
  assert.match(reportText(reported(effect)), /GET \/nota: mostrava: Reserva de sábado/)
  assert.doesNotMatch(reportText(reported(told)), /GET \/nota/)
  // A value that changed as an effect of the defect, and what left the request, are told too.
  const more = { 'a#6': 'defeito: o total soma o sábado', 'saiu do pedido': 'o aviso é de outro' }
  const all = reportText(reported({ ...told, explicacoes: { ...told.explicacoes, ...more } }))
  assert.match(
    all,
    /O que também mudou por causa de um defeito\n\n- defeito: o total soma o sábado \(a#6\)/,
  )
  assert.match(all, /por que está certo[^]*- o aviso é de outro \(saiu do pedido\)/)
  // It is said once, and not again among the doubts.
  assert.equal(all.split('o aviso é de outro').length, 2)
})

void test('the title never says only approved when the request failed or a good test left', () => {
  const named = (change: Partial<Report>) => {
    const deliveries = [{ repository: 'a/b', before: 'e', after: 'f' }]
    const report = sampleReport({ verdict: 'aprovar', kind: 'chamado', deliveries, ...change })
    return verdictName({ ...report, defects: [] })
  }
  assert.equal(named({}), 'Aprovado')
  const thrown = { id: 'a', title: 'A', why: 'x', broke: true }
  assert.equal(named({ discarded: [thrown] }), 'Aprovado com ressalva')
  assert.equal(pendingOf({ ...sampleReport(), verdict: 'reprovar', discarded: [thrown] }), 0)
})
