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
const opinionOf = (kind: string, changes: object) =>
  readOpinion({
    tipo: kind,
    entendi: 'Ver se dá para liberar.',
    veredito: 'aprovar',
    resumo: 'Certo.',
    ...changes,
  })
const asked = (found: TestResult, kind: string, changes: object) =>
  review({
    results: new Map([['a', found]]),
    opinion: opinionOf(kind, changes),
    failed: new Map(),
    unstable: new Map(),
    written: () => false,
  }).join('\n')
const demand = (...names: string[]) => [
  { exige: 'bloqueio', provas: names.map((name) => `a: ${name}`) },
]

void test('what was already wrong does not stop a release, unless the delivery promised it', () => {
  const check = (veredito: string, names: string[], pedido: object[] = []) =>
    asked(result, 'liberacao', {
      veredito,
      pedido,
      defeitos: names.map((name) => ({ titulo: name, provas: [`a: ${name}`] })),
    })
  const names = ['sala bloqueada', 'sala livre']
  const fine = { ...old, name: 'sala certa', got: false, passed: true }
  const before = { ...result, after: side(old, fine), before: side(old, fine) }
  const proved = { pedido: demand('sala certa') }
  const one = [{ titulo: 'sala bloqueada', provas: ['a: sala bloqueada'] }]
  assert.equal(asked(before, 'liberacao', { ...proved, defeitos: one }), '')
  assert.match(
    asked(before, 'liberacao', { defeitos: one, veredito: 'reprovar' }),
    /reprovar não se sustenta/,
  )
  // Something new refuses it, whoever asked.
  assert.match(check('aprovar', names), /"sala livre" tem prova de algo novo/)
  assert.equal(check('reprovar', names), '')
  for (const kind of ['chamado', 'liberacao']) {
    const promised = { defeitos: one, pedido: demand('sala bloqueada') }
    assert.match(asked(before, kind, promised), /do próprio pedido, então o veredito é reprovar/)
    assert.equal(asked(before, kind, { ...promised, veredito: 'reprovar' }), '')
  }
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
    defeitos: [{ titulo: 'Observação some com o frete', provas: ['a: com frete'] }],
  }
  for (const kind of ['chamado', 'liberacao']) {
    assert.match(asked(lost, kind, found), /pode nem existir lá\. Aprovar não se sustenta/)
    assert.equal(asked(lost, kind, { ...found, veredito: 'reprovar' }), '')
  }
  // The same absence without anything new in the test is an old defect.
  const same = look('outra', 1, 1)
  const alone = resultOf([both[1]!, same], [both[1]!, same])
  const older = { ...found, pedido: demand('outra') }
  assert.equal(asked(alone, 'liberacao', older), '')
  assert.match(asked(alone, 'liberacao', { ...older, veredito: 'reprovar' }), /não se sustenta/)
})

void test('an old defect that reaches a case that used to work is a new one there', () => {
  const same = [look('guarda', 1, 1), look('o sábado aparece', 0, 1)]
  const gone = resultOf(same, same, [
    { step: '5', label: 'tela painel', lost: ['mostrava: Reserva de sábado'], changed: [] },
    { step: '6', label: 'GET /total', lost: [], changed: ['total: 3 → 4'] },
  ])
  const accused = {
    pedido: [{ exige: 'guardar', provas: ['a: guarda'] }],
    defeitos: [{ titulo: 'Painel sem o sábado', provas: ['a: o sábado aparece'] }],
  }
  const text = asked(gone, 'liberacao', accused)
  assert.match(text, /"a#5" tela painel: mostrava: Reserva de sábado/)
  assert.doesNotMatch(text, /3 → 4/)
  const told = { ...accused, explicacoes: { 'a#5': 'a lista só vai até sexta' } }
  assert.equal(asked(gone, 'liberacao', told), '')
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
    room.opinion = opinionOf('liberacao', changes)
    return reportOf({ ...ending, room, spent, untouched: true })
  }
  const report = reported(told)
  assert.equal(verdictName(report), 'Aprovado com ressalva')
  assert.match(reportText(report), /## Defeitos que já existiam[^]*\(já existia antes\)/)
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
})

void test('the title never says only approved when the request failed or a good test left', () => {
  const named = (change: Partial<Report>) => {
    const deliveries = [{ repository: 'a/b', before: 'e', after: 'f' }]
    const report = sampleReport({ verdict: 'aprovar', kind: 'liberacao', deliveries, ...change })
    return verdictName({ ...report, defects: [] })
  }
  assert.equal(named({}), 'Aprovado')
  const thrown = { id: 'a', title: 'A', why: 'x', broke: true }
  assert.equal(named({ discarded: [thrown] }), 'Aprovado com ressalva')
  assert.equal(pendingOf({ ...sampleReport(), verdict: 'reprovar', discarded: [thrown] }), 0)
  const text = reportText(sampleReport({ kind: 'liberacao' }))
  assert.match(text, /Olhado para liberar/)
  assert.doesNotMatch(reportText(sampleReport({ kind: 'chamado' })), /Olhado para liberar/)
})
