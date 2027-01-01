/** What the record must never let through: a defect with the wrong origin, and a loss without a name. */
import assert from 'node:assert/strict'
import test from 'node:test'

import type { Ran } from '../../src/modules/axiom/investigate/bench.js'
import { differences } from '../../src/modules/axiom/investigate/compare.js'
import type { Check, Step } from '../../src/modules/axiom/investigate/kit.js'
import { type Opinion, readOpinion } from '../../src/modules/axiom/investigate/opinion.js'
import { Repeats } from '../../src/modules/axiom/investigate/repeats.js'
import {
  alreadyWorked,
  originOf,
  review,
  type TestResult,
} from '../../src/modules/axiom/investigate/review.js'
import { secondLook } from '../../src/modules/axiom/investigate/second-look.js'

const step = (n: number, label: string, body: unknown, status = 200): Step => ({
  n,
  kind: 'pedido',
  label,
  who: 'ana',
  status,
  body,
})
const check = (name: string, passed: boolean, after = 1, got: unknown = passed): Check => ({
  name,
  got,
  wanted: true,
  passed,
  rule: '',
  after,
})
const ran = (steps: Step[], checks: Check[] = [], error = ''): Ran => {
  const moments = { born: 0, seeded: 0, started: 0, ended: 0 }
  return { steps, checks, error, videos: [], folder: '', ...moments }
}
const result = (before: Ran | undefined, after: Ran, id = 'a'): TestResult => ({
  id,
  title: 'Teste',
  before,
  after,
  differences: before ? differences(before, after) : [],
})
const opinionOf = (tipo: string, veredito: string, more: object = {}): Opinion =>
  readOpinion({ tipo, veredito, entendi: 'x', resumo: 'x', ...more })
const reviewed = (opinion: Opinion, ...results: TestResult[]) =>
  review({
    results: new Map(results.map((it) => [it.id, it])),
    opinion,
    failed: new Map(),
    unstable: new Map(),
    written: () => false,
  }).join('\n')
const defects = (...provas: string[]) => ({ defeitos: [{ titulo: 'Quebrou', provas }] })
const demands = (...provas: string[]) => ({ pedido: [{ exige: 'salvar', provas }] })

void test('a release is never approved without a proof of this investigation', () => {
  assert.match(reviewed(opinionOf('liberacao', 'aprovar')), /Falta "pedido"[^]*Nenhum teste seu/)
  const printed = result(ran([step(1, 'GET /a', {})]), ran([step(1, 'GET /a', {})]))
  assert.match(reviewed(opinionOf('liberacao', 'aprovar'), printed), /Falta "pedido"/)
  const good = result(ran([], [check('salva', true)]), ran([], [check('salva', true)]))
  const proved = opinionOf('liberacao', 'aprovar', demands('a: salva'))
  assert.equal(reviewed(proved, good), '')
  // What came from the memory helps, and alone it is not an investigation.
  assert.match(reviewed(proved, { ...good, saved: true }), /Nenhum teste seu/)
})

void test('a new defect with proof refuses the delivery, and is never left without a conclusion', () => {
  const broke = result(ran([], [check('salva', true)]), ran([], [check('salva', false)]))
  const open = opinionOf('liberacao', 'inconclusivo', defects('a: salva'))
  assert.match(reviewed(open, broke), /o veredito é reprovar/)
  assert.equal(reviewed(opinionOf('liberacao', 'inconclusivo')), '')
})

void test('a defect behind an action that the previous version refused is not an old one', () => {
  const look = check('desconto', false, 1, null)
  const before = ran([step(1, 'GET /cupons', 'não existe', 404)], [look])
  const after = ran([step(1, 'GET /cupons', { nome: 'x' })], [look])
  const found = new Map([['a', result(before, after)]])
  const { defects: list } = opinionOf('liberacao', 'reprovar', defects('a: desconto'))
  assert.equal(originOf(list[0]!, found), 'indeterminada')
  const both = new Map([['a', result(after, after)]])
  assert.equal(originOf(list[0]!, both), 'antes')
})

void test('only what passed in both versions already worked', () => {
  const [demand] = opinionOf('chamado', 'aprovar', demands('a')).demands
  const good = ran([], [check('salva', true)])
  const worked = (before: Ran | undefined) =>
    alreadyWorked(demand!, new Map([['a', result(before, good)]]))
  assert.equal(worked(good), true)
  assert.equal(worked(ran([], [], 'o botão não existe')), false)
  assert.equal(worked(ran([], [check('salva', false)])), false)
  assert.equal(worked(undefined), false)
})

void test('a field that lost its content is a loss, and one that was off is not', () => {
  const [found] = differences(
    ran([step(1, 'GET /a', { texto: 'importante', lista: '', ativo: false, feito: null })]),
    ran([step(1, 'GET /a', { texto: null, lista: null, ativo: null, feito: 'hoje' })]),
  )
  assert.deepEqual(found?.lost, ['texto ficou vazio (era importante)'])
  assert.equal(found?.changed.length, 3)
})

void test('each action that is refused now is told by its name', () => {
  const answers = (status: number) =>
    ran(
      [
        step(1, 'GET /relatorios', { erro: 'negado' }, status),
        step(2, 'POST /comentarios', { erro: 'negado' }, status),
        step(3, 'DELETE /itens/1', { erro: 'em uso' }, status),
        step(4, 'DELETE /itens/2', { erro: 'em uso' }, status),
      ],
      [check('ok', true)],
    )
  const both = result(answers(200), answers(403))
  const asked = (explicacoes: object) =>
    reviewed(opinionOf('busca', 'responder', { explicacoes }), both)
  assert.match(asked({}), /"a#1" GET \/relatorios: [^\n]*\n {2}"a#2" POST \/comentarios: /)
  assert.match(asked({}), /"a#3,4" DELETE \/itens\/1: era aceito/)
  assert.match(asked({ 'a#1,3,4': 'o pedido manda' }), /"a#2" POST \/comentarios/)
})

void test('the same loss under another name says where else it is', () => {
  const answer = (pessoa: object) =>
    ran([step(1, 'GET /a', { autor: pessoa }), step(2, 'GET /b', { usuario: pessoa })])
  const both = result(answer({ id: 1, nome: 'Ana' }), {
    ...answer({ id: 1 }),
    checks: [check('ok', true)],
  })
  const text = reviewed(opinionOf('busca', 'responder'), both)
  assert.match(
    text,
    /"a#1,2" GET \/a, GET \/b: autor\.nome sumiu \(era Ana\) \(também em usuario\.nome\)/,
  )
})

void test('an accusation tells its own loss, and another one in the same test still asks', () => {
  const steps = (gone: boolean) => [
    step(1, 'GET /perfil', gone ? { id: 1 } : { id: 1, telefone: '11' }),
    step(2, 'GET /item', gone ? { id: 2 } : { id: 2, obs: 'x' }),
    step(3, 'GET /itens', gone ? [{ id: 2 }] : [{ id: 2, obs: 'x' }]),
  ]
  const both = result(
    ran(steps(false), [check('obs', true, 2)]),
    ran(steps(true), [check('obs', false, 2)]),
  )
  const accused = (explicacoes: object) =>
    reviewed(opinionOf('liberacao', 'reprovar', { ...defects('a: obs'), explicacoes }), both)
  assert.match(accused({}), /"a#1" GET \/perfil: telefone sumiu/)
  assert.doesNotMatch(accused({}), /obs sumiu/)
  assert.equal(accused({ 'a#1': 'defeito: é o mesmo que tirou a observação' }), '')
})

void test('an old failure beside what proves the request asks for a narrower proof', () => {
  const both = [check('salva', true), check('cor', false)]
  const mixed = result(ran([], both), ran([], both))
  const old = { ...demands('a'), ...defects('a: cor') }
  assert.match(reviewed(opinionOf('liberacao', 'aprovar', old), mixed), /cite "teste: verificação"/)
  const narrow = { ...demands('a: salva'), ...defects('a: cor') }
  assert.equal(reviewed(opinionOf('liberacao', 'aprovar', narrow), mixed), '')
})

void test('a failure that repeats is never hidden by another one that comes and goes', async () => {
  const looks = (...all: boolean[]) =>
    ran(
      [],
      all.map((passed) => check('sala', passed)),
    )
  const { defects: list } = opinionOf('liberacao', 'reprovar', defects('a: sala'))
  const tools = { fileOf: () => '/provas/a.mjs', onProgress: () => undefined }
  const origin = async (first: [Ran, Ran], second: [Ran, Ran]) => {
    const [after, before] = first
    const results = new Map([['a', result(before, after)]])
    const pair = { run: () => Promise.resolve(second) }
    const told = { defects: list, explanations: { 'instavel a': 'ao mesmo tempo' } }
    assert.deepEqual(await new Repeats(1).confirm(pair, told, results, tools), [])
    return originOf(list[0]!, results)
  }
  const [firstOnly, good] = [looks(false, true, true), looks(true, true, true)]
  // The third look of the previous version failed once, by chance, and the first one never did.
  assert.equal(
    await origin([firstOnly, looks(true, true, false)], [firstOnly, good]),
    'entrega',
    'a regression stays new',
  )
  // Tries at the same time that fail in both versions, in any order, are not new.
  assert.equal(
    await origin([looks(false, true), looks(false, true)], [looks(true, false), looks(true, true)]),
    'antes',
  )
  // It failed sometimes and now fails always, so a person decides.
  assert.equal(await origin([looks(false), looks(true)], [looks(false), looks(false)]), 'mudou')
  assert.equal(
    await origin([looks(false), looks(true)], [looks(true), looks(true)]),
    'indeterminada',
  )
})

void test('what came from the memory says which versions ran and fits in one answer', () => {
  const kept: string[] = []
  const shown = (saved: TestResult[]) =>
    secondLook({
      kind: 'chamado',
      saved: saved.map((it) => ({ ...it, saved: true })),
      rules: [],
      others: 0,
      keep: (id) => void kept.push(id),
    })
  const wrong = ran([], [check('total', false)])
  const alone = shown([result(undefined, wrong)])
  assert.match(alone, /na versão entregue, sem a anterior[^]*Estes falham na entregue/)
  assert.doesNotMatch(alone, /duas versões/)
  assert.match(shown([result(wrong, wrong)]), /nas duas versões[^]*já existiam/)
  const stopped = ran([], [], 'não tem a configuração "estoque"')
  assert.match(shown([result(stopped, stopped)]), /não chegaram ao fim[^]*"estoque"/)
  const long = (value: string) =>
    ran(Array.from({ length: 40 }, (_, n) => step(n + 1, `GET /${n}`, { [`campo${n}`]: value })))
  const many = Array.from({ length: 30 }, (_, n) =>
    result(long('a'.repeat(80)), long('b'.repeat(80)), `t${n}`),
  )
  assert.ok(shown(many).length < 25_000)
  assert.equal(kept.length, 30)
})
