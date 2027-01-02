/** What the record must never let through: a defect with the wrong origin, and a loss without a name. */
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { type Instance, type Ran, Unopened } from '../../src/modules/axiom/investigate/bench.js'
import { differences } from '../../src/modules/axiom/investigate/compare.js'
import type { Check, Step } from '../../src/modules/axiom/investigate/kit.js'
import { type Opinion, readOpinion } from '../../src/modules/axiom/investigate/opinion.js'
import { Pair } from '../../src/modules/axiom/investigate/pair.js'
import { Repeats } from '../../src/modules/axiom/investigate/repeats.js'
import {
  alreadyWorked,
  originOf,
  review,
  suspectedIn,
  type TestResult,
  withdrawnProblems,
  withdrawnSuspicions,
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
/** Nobody complained in these, so there is no problem to reproduce. */
const calm = { reproducao: 'ninguém reclamou' }
const opinionOf = (
  tipo: string,
  veredito: string,
  { explicacoes, ...more }: { explicacoes?: object; [field: string]: unknown } = {},
): Opinion =>
  readOpinion({
    tipo,
    veredito,
    entendi: 'x',
    resumo: 'x',
    pedido: [{ exige: 'salvar', nota: 'não sobe aqui' }],
    explicacoes: { ...calm, ...explicacoes },
    ...more,
  })
const reviewed = (opinion: Opinion, ...results: TestResult[]) =>
  review({
    results: new Map(results.map((it) => [it.id, it])),
    opinion,
    failed: new Map(),
    unstable: new Map(),
    written: () => false,
  }).join('\n')
const defects = (...provas: string[]) => ({
  defeitos: [{ titulo: 'Quebrou', gravidade: 'grave', regra: 'x', provas }],
})
const demands = (...provas: string[]) => ({ pedido: [{ exige: 'salvar', provas }] })

void test('a release is never approved without a proof of this investigation', () => {
  const empty = opinionOf('chamado', 'aprovar', { pedido: [] })
  assert.match(reviewed(empty), /Falta "pedido"[^]*Nenhum teste seu/)
  const printed = result(ran([step(1, 'GET /a', {})]), ran([step(1, 'GET /a', {})]))
  assert.match(reviewed(empty, printed), /Falta "pedido"/)
  const good = result(ran([], [check('salva', true)]), ran([], [check('salva', true)]))
  const proved = opinionOf('chamado', 'aprovar', demands('a: salva'))
  assert.equal(reviewed(proved, good), '')
  // What came from the memory helps, and alone it is not an investigation.
  const kept = { ...good, id: 'guardado-1', saved: true }
  const byMemory = (...more: string[]) =>
    reviewed(opinionOf('chamado', 'aprovar', demands('guardado-1: salva', ...more)), kept, good)
  assert.match(reviewed(proved, { ...good, saved: true }), /Nenhum teste seu/)
  assert.match(byMemory(), /"salvar" só tem prova de teste guardado/)
  assert.equal(byMemory('a: salva'), '')
})

void test('a new defect with proof refuses the delivery, and is never left without a conclusion', () => {
  const broke = result(ran([], [check('salva', true)]), ran([], [check('salva', false)]))
  const open = opinionOf('chamado', 'inconclusivo', defects('a: salva'))
  assert.match(reviewed(open, broke), /o veredito é reprovar/)
  assert.equal(reviewed(opinionOf('chamado', 'inconclusivo')), '')
})

void test('a defect behind an action that the previous version refused is not an old one', () => {
  const look = check('desconto', false, 1, null)
  const before = ran([step(1, 'GET /cupons', 'não existe', 404)], [look])
  const after = ran([step(1, 'GET /cupons', { nome: 'x' })], [look])
  const found = new Map([['a', result(before, after)]])
  const { defects: list } = opinionOf('chamado', 'reprovar', defects('a: desconto'))
  assert.equal(originOf(list[0]!, found), 'indeterminada')
  const originIn = (older: Ran, newer: Ran) =>
    originOf(list[0]!, new Map([['a', result(older, newer)]]))
  assert.equal(originIn(after, after), 'antes')
  // The check may come at the end, after another action.
  const then = step(2, 'GET /itens', [])
  const late = check('desconto', false, 2, null)
  const path = (first: Step | undefined, ...checks: Check[]) =>
    ran([...(first ? [first] : []), then], checks)
  assert.equal(originIn(path(before.steps[0], late), path(after.steps[0], late)), 'indeterminada')
  // No, zero and empty are also what a missing action gives.
  for (const got of [0, '', [], {}, false]) {
    const counted = check('desconto', false, 1, got)
    const list = (status: number) => ran([step(1, 'GET /cupons', {}, status)], [counted])
    assert.equal(originIn(list(404), list(200)), 'indeterminada', JSON.stringify(got))
    assert.equal(originIn(list(200), list(200)), 'antes')
  }
  // The same wrong value in both is old, whatever else the test opened on the way.
  const total = check('desconto', false, 2, 5)
  const opened = (status: number) =>
    ran([step(1, 'GET /total', { total: 5 }), step(2, 'POST /cupom', {}, status)], [total])
  assert.equal(originIn(opened(404), opened(200)), 'antes')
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
    reviewed(opinionOf('procura', 'responder', { explicacoes }), both)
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
  const text = reviewed(opinionOf('procura', 'responder'), both)
  assert.match(
    text,
    /"a#1,2" GET \/a, GET \/b: autor\.nome sumiu \(era Ana\) \(também em usuario\.nome\)/,
  )
  // Two fields of one answer are not two places.
  const one = result(ran([step(1, 'GET /a', { a: 1, b: 2, c: 3 })]), {
    ...ran([step(1, 'GET /a', { c: 3 })]),
    checks: [check('ok', true)],
  })
  const alone = reviewed(opinionOf('procura', 'responder'), one)
  assert.match(alone, /a sumiu \(era 1\); b sumiu \(era 2\)$/)
})

void test('many losses never make an answer that nobody can read', () => {
  const steps = (field: (n: number) => object) =>
    Array.from({ length: 80 }, (_, n) => step(n + 1, `GET /${n}x`, { ok: 1, ...field(n) }))
  const both = result(ran(steps((n) => ({ [`campo${n}`]: 'a'.repeat(400) }))), {
    ...ran(steps(() => ({}))),
    checks: [check('ok', true)],
  })
  const text = reviewed(opinionOf('procura', 'responder'), both)
  assert.ok(text.length < 11_500, String(text.length))
  assert.match(text, /e mais \d+, que aparecem depois destas/)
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
    reviewed(opinionOf('chamado', 'reprovar', { ...defects('a: obs'), explicacoes }), both)
  assert.match(accused({}), /"a#1" GET \/perfil: telefone sumiu/)
  assert.doesNotMatch(accused({}), /obs sumiu/)
  assert.equal(accused({ 'a#1': 'defeito: é o mesmo que tirou a observação' }), '')
  // The same loss in another test is asked for, and may be an effect of the same defect.
  const bill = (gone: boolean) => step(1, 'GET /nota', gone ? { id: 3 } : { id: 3, obs: 'x' })
  const other = result(ran([bill(false)]), { ...ran([bill(true)]), checks: [check('ok', true)] })
  const second = { ...other, id: 'b' }
  const told = { 'a#1': 'defeito: o mesmo' }
  const both2 = (explicacoes: object) =>
    reviewed(opinionOf('chamado', 'reprovar', { ...defects('a: obs'), explicacoes }), both, second)
  assert.match(both2(told), /"b#1" GET \/nota: obs sumiu/)
  assert.equal(both2({ ...told, 'b#1': 'defeito: a observação some' }), '')
  // Without an accusation nothing may be called a defect only in an explanation.
  const quiet = opinionOf('procura', 'responder', { explicacoes: { 'b#1': 'defeito: some' } })
  assert.match(reviewed(quiet, second), /"b#1"/)
  // What the delivery corrected is no defect, and what it corrected only in part still is.
  const fixed = (why: string) =>
    reviewed(opinionOf('procura', 'responder', { explicacoes: { 'b#1': why } }), second)
  assert.equal(fixed('defeito corrigido: a nota repetia a observação'), '')
  assert.match(fixed('defeito corrigido só em parte'), /"b#1" GET \/nota: obs sumiu/)
})

void test('a changed value that is called a defect needs one in the opinion', () => {
  const total = (value: number) =>
    ran([step(1, 'GET /total', { total: value })], [check('ok', true)])
  const both = result(total(19), total(0))
  const quiet = (why: string, more = {}) =>
    reviewed(
      opinionOf('chamado', 'aprovar', {
        ...demands('a: ok'),
        ...more,
        explicacoes: { 'a#1': why },
      }),
      both,
    )
  assert.match(
    quiet('defeito: o total zerou'),
    /"a#1" está explicado como defeito, e o parecer não acusa/,
  )
  assert.equal(quiet('a promoção acabou'), '')
  assert.equal(
    quiet('defeito: o total zerou', { descartados: { a: 'dados errados' } }).includes('a#1'),
    false,
  )
  // As an effect of a defect that another test proves, it is not asked for again.
  const proof = result(total(1), { ...total(1), checks: [check('soma', false)] }, 'b')
  const told = opinionOf('chamado', 'reprovar', {
    ...defects('b: soma'),
    explicacoes: { 'a#1': 'defeito: o total zerou' },
  })
  assert.equal(reviewed(told, both, proof), '')
})

void test('what was asked never leaves the opinion in silence', () => {
  const now = opinionOf('chamado', 'aprovar', demands('a: ok'))
  assert.deepEqual(withdrawnProblems(['salvar'], now), [])
  assert.match(
    withdrawnProblems(['salvar', 'avisar o cliente'], now).join(),
    /exigia "avisar o cliente", e este/,
  )
  const said = {
    ...demands('a: ok'),
    explicacoes: { 'saiu do pedido': 'o aviso é de outro chamado' },
  }
  assert.deepEqual(
    withdrawnProblems(['avisar o cliente'], opinionOf('chamado', 'aprovar', said)),
    [],
  )
})

void test('a suspicion only leaves as an accusation, with another name or with a reason', () => {
  const opinion = (suspeitas: string[], more: object = {}) =>
    opinionOf('chamado', 'aprovar', { ...demands('a: ok'), suspeitas, ...more })
  const earlier = suspectedIn(opinion(['Fuso', 'Ordem']))
  const left = (...of: Parameters<typeof opinion>) => withdrawnSuspicions(earlier, opinion(...of))
  assert.match(left(['Ordem']).join(), /sem nenhum teste novo: "Fuso"\. Teste/)
  assert.deepEqual(left(['Ordem', 'Fuso do relatório']), [])
  assert.deepEqual(left(['Ordem'], defects('a: ok')), [])
  assert.equal(left([], defects('a: ok')).length, 1)
  const explicacoes = { 'saiu das suspeitas': 'a regra 3 manda usar o fuso da sede' }
  assert.deepEqual(left([], { explicacoes }), [])
})

void test('an old failure beside what proves the request asks for a narrower proof', () => {
  const both = [check('salva', true), check('cor', false)]
  const mixed = result(ran([], both), ran([], both))
  const old = { ...demands('a'), ...defects('a: cor') }
  assert.match(reviewed(opinionOf('chamado', 'aprovar', old), mixed), /cite "teste: verificação"/)
  const narrow = { ...demands('a: salva'), ...defects('a: cor') }
  assert.equal(reviewed(opinionOf('chamado', 'aprovar', narrow), mixed), '')
})

void test('a failure that repeats is never hidden by another one that comes and goes', async () => {
  const looks = (...all: boolean[]) =>
    ran(
      [],
      all.map((passed) => check('sala', passed)),
    )
  const { defects: list } = opinionOf('chamado', 'reprovar', defects('a: sala'))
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
  // The previous version only stopped in one of the runs, and it never failed.
  for (const [one, two] of [
    [looks(true), looks()],
    [looks(), looks(true)],
  ] as const)
    assert.equal(await origin([looks(false), one], [looks(false), two]), 'indeterminada')
  // A failure that comes and goes here, beside another one that is always there, may be new.
  const [now, later, fixedOld] = [looks(false, false), looks(true, false), looks(true, false)]
  const found = new Map([['a', result(fixedOld, now)]])
  const pair = { run: (): Promise<[Ran, Ran]> => Promise.resolve([later, fixedOld]) }
  await new Repeats(1).confirm(pair, { defects: list, explanations: {} }, found, tools)
  assert.equal(originOf(list[0]!, found), 'mudou')
})

void test('what came from the memory says which versions ran and fits in one answer', () => {
  const kept: string[] = []
  const shown = (saved: TestResult[]) =>
    secondLook({
      suspicions: [],
      recent: [],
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

void test('a test that waited for the versions does not run after the end', async (context) => {
  const folder = mkdtempSync(join(tmpdir(), 'axiom-par-'))
  context.after(() => rmSync(folder, { recursive: true, force: true }))
  const file = join(folder, 'a.mjs')
  writeFileSync(file, 'export default async () => {}\n')
  const gate = Promise.withResolvers<undefined>()
  let runs = 0
  const fake = {
    build: () => Promise.resolve(),
    fill: () => gate.promise,
    close: () => Promise.resolve(),
    run: () => Promise.resolve(void runs++),
  }
  // type rationale: a pair only calls these four, and a real version would build a product.
  const pair = new Pair(fake as unknown as Instance, fake as unknown as Instance)
  const waiting = pair.run(file, folder)
  const closing = pair.close()
  gate.resolve(undefined)
  await assert.rejects(waiting, /A investigação foi encerrada/)
  await closing
  await assert.rejects(pair.run(file, folder), /encerrada/)
  assert.equal(runs, 0)
})

void test('a failure in one version waits for the other one, which would still be writing', async (context) => {
  const folder = mkdtempSync(join(tmpdir(), 'axiom-solto-'))
  context.after(() => rmSync(folder, { recursive: true, force: true }))
  const file = join(folder, 'a.mjs')
  const left = { ...ran([step(1, 'POST /itens', {})]), data: join(folder, 'dados') }
  const gate = Promise.withResolvers<Ran>()
  const version = (run: () => Promise<Ran>) => {
    const nothing = () => Promise.resolve()
    const prepare = () => Promise.resolve(left)
    // type rationale: a pair only calls these five, and a real version would build a product.
    return { build: nothing, fill: nothing, close: nothing, prepare, run } as unknown as Instance
  }
  const broken = (error: Error) => version(() => Promise.reject(error))
  const slow = version(() => gate.promise)
  const pairs = [
    new Pair(broken(new Error('caiu')), slow),
    new Pair(broken(new Unopened('x')), slow),
  ]
  let over = 0
  const count = () => void over++
  writeFileSync(file, 'export default async () => {}\n')
  const [plain, old] = pairs
  const first = plain!.run(file, folder)
  first.catch(count)
  const source = 'export const antes = async () => {}\nexport default async () => {}\n'
  const other = join(folder, 'b.mjs')
  writeFileSync(other, source)
  const second = old!.run(other, folder)
  void second.then(count)
  await new Promise((resolve) => setTimeout(resolve, 30))
  assert.equal(over, 0)
  gate.resolve(ran([step(1, 'POST /itens', {}), step(2, 'GET /itens', {})], [check('ok', true)]))
  await assert.rejects(first, /caiu/)
  const [after, before] = await second
  assert.deepEqual(
    [after, before].map((it) => it?.checks.map(({ passed }) => passed)),
    [[false], [true]],
  )
  assert.equal(after.steps[0]?.old, true)
  assert.equal(differences(before!, after).flatMap(({ lost }) => lost).length, 0)
})
