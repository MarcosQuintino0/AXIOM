/** What only looks the same, what only looks different, and what shows itself once. */
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'

import type { Ran } from '../../src/modules/axiom/investigate/bench.js'
import { differences, noiseOf } from '../../src/modules/axiom/investigate/compare.js'
import { hasCopies, renew } from '../../src/modules/axiom/investigate/copies.js'
import { readGit } from '../../src/modules/axiom/investigate/git-reader.js'
import type { Step } from '../../src/modules/axiom/investigate/kit.js'
import { PastRuns } from '../../src/modules/axiom/investigate/past-runs.js'
import { readOpinion, readPlan } from '../../src/modules/axiom/investigate/plan.js'
import { checkRecipe } from '../../src/modules/axiom/investigate/recipe.js'
import { screenOf } from '../../src/modules/axiom/investigate/report.js'
import { review, type TestResult } from '../../src/modules/axiom/investigate/review.js'
import { wasWritten } from '../../src/modules/axiom/investigate/written.js'
import { approvedOnly } from '../../src/modules/axiom/knowledge-text.js'

const at = (time: string) => Date.parse(`2027-01-01T${time}Z`)
/** One run with its data created at one time and the test at another one. */
const ran = (step: Partial<Step>, seeded = '10:00:01', started = '10:05:00'): Ran => ({
  steps: [{ n: 1, kind: 'pedido', label: 'GET /a', who: '', status: 200, body: {}, ...step }],
  checks: [],
  error: '',
  videos: [],
  born: at(seeded),
  seeded: at(seeded) + 1000,
  started: at(started),
  ended: at(started) + 1000,
  folder: '/provas/a',
})
const told = (before: Ran, after: Ran, noise?: Parameters<typeof differences>[2]) =>
  differences(before, after, noise).flatMap(({ lost, changed }) => [...lost, ...changed])

function folder(context: TestContext) {
  const path = mkdtempSync(join(tmpdir(), 'axiom-sinais-'))
  context.after(() => rmSync(path, { recursive: true, force: true, maxRetries: 10 }))
  return path
}

void test('what is beside the part that varies is still compared', () => {
  const forms: ((drawn: string, real: string) => Partial<Step>)[] = [
    (drawn, real) => ({ body: `nome;valor;hora\nAna;${real};${drawn}` }),
    (drawn, real) => ({ headers: { location: `/pedidos/${drawn}/${real}` } }),
    (drawn, real) => ({ body: { link: `/pagar?token=${drawn}&total=${real}` } }),
    (drawn, real) => ({ body: `<a href="/pagar?token=${drawn}&total=${real}">Pagar</a>` }),
  ]
  for (const form of forms) {
    const once = (drawn: string, real: string) => ran(form(drawn, real))
    const old = once('x1', '100')
    const noise = (real: string) => ({
      before: noiseOf(old, once('x2', '100')),
      after: noiseOf(once('y1', real), once('y2', real)),
    })
    assert.notDeepEqual(told(old, once('y1', '10'), noise('10')), [])
    assert.deepEqual(told(old, once('y1', '100'), noise('100')), [])
  }
})

void test('the time of the initial data inside a sentence is not a change', () => {
  const page = (text: string) => ({ kind: 'tela' as const, body: ['Pedido 7', text] })
  const made = (text: string, seeded: string) => ran(page(text), seeded)
  const old = made('Criado em 01/01/2027 07:00:01', '10:00:01')
  assert.deepEqual(told(old, made('Criado em 01/01/2027 07:00:03', '10:00:03')), [])
  assert.deepEqual(told(made('Às 07:00', '10:00:59'), made('Às 07:01', '10:01:01')), [])
  // Another hour, another quarter of an hour or a time that is not of the run is a change.
  for (const other of ['08:00:01', '07:15:01', '07:07:30'])
    assert.equal(told(old, made(`Criado em 01/01/2027 ${other}`, '10:00:03')).length, 2, other)
  const field = (text: string, seeded: string) => ran({ body: { nota: text } }, seeded)
  const note = (time: string) => field(`2027-01-01 ${time} - Ana criou`, time)
  assert.deepEqual(told(note('10:00:01'), note('10:00:02')), [])
  assert.equal(
    told(note('10:00:01'), field('2027-01-01 10:00:02 - Bia criou', '10:00:02')).length,
    1,
  )
})

void test('in an agenda the time is the order', () => {
  const agenda = (...times: string[]) => ran({ kind: 'tela', body: times })
  const old = agenda('09:00', '10:30', '11:00')
  assert.deepEqual(told(old, agenda('11:00', '10:30', '09:00')), [
    'as mesmas linhas vieram em outra ordem',
  ])
})

void test('thousands of lines that vary are compared in a moment', () => {
  const sheet = (drawn: string) =>
    ran({
      body: Array.from({ length: 4000 }, (_, line) => `${line}${drawn};${drawn}${line}`).join('\n'),
    })
  const started = Date.now()
  noiseOf(sheet('a'), sheet('b'))
  assert.ok(Date.now() - started < 3000)
})

const plan = readPlan({ tipo: 'busca', entendi: 'o total', exige: ['somar'] })
const opinion = (doubts = {}) =>
  readOpinion({
    veredito: 'responder',
    resumo: 'Certo.',
    itens: { E1: { provas: ['a: total'] } },
    duvidas: doubts,
  })
const result = (passed: boolean): TestResult => {
  const check = { name: 'total', got: passed ? 2 : 1, wanted: 2, passed, rule: '', after: 1 }
  return {
    id: 'a',
    title: 'A',
    before: undefined,
    after: { ...ran({}), checks: [check] },
    differences: [],
  }
}
const reviewed = (past: PastRuns, last: TestResult | undefined, doubts = {}) =>
  review({
    plan,
    results: new Map([
      ['b', { ...result(true), id: 'b' }],
      ...(last ? [['a', last] as const] : []),
    ]),
    opinion: opinion(doubts),
    changes: [],
    failed: past.failed,
    unstable: past.unstable,
    withdrawn: [],
    written: () => false,
  }).join('\n')

void test('a failure that comes and goes is never approved in silence', () => {
  const past = new PastRuns()
  past.add(result(false), 'teste')
  past.add(result(true), 'teste')
  assert.match(
    reviewed(past, result(true)),
    /"total" falhou na entregue, e o mesmo arquivo também passou/,
  )
  assert.equal(reviewed(past, result(true), { 'instavel a': 'O sistema ainda subia.' }), '')
  const stopped = new PastRuns()
  const broken = result(false)
  stopped.add({ ...broken, after: { ...broken.after, checks: [], error: 'ECONNRESET' } }, 'teste')
  stopped.add(result(true), 'teste')
  assert.match(
    reviewed(stopped, result(true)),
    /o teste parou \(ECONNRESET\) na entregue, e o mesmo/,
  )
  // A test that was wrong and was corrected asks for nothing.
  const corrected = new PastRuns()
  corrected.add(result(false), 'teste')
  corrected.add(result(true), 'teste corrigido')
  assert.equal(reviewed(corrected, result(true)), '')
})

void test('starting the versions again does not erase what failed in the same delivery', () => {
  const past = new PastRuns()
  past.add(result(false), 'teste')
  past.restart(true)
  assert.match(reviewed(past, undefined), /não rodou de novo depois do último `ambiente`/)
  past.restart(false)
  assert.doesNotMatch(reviewed(past, undefined), /falhou na entregue/)
})

void test('a yes or no that fails in both versions does not hide that it got worse', () => {
  const sides = (total: number, passed = false) => ({
    ...ran({ body: { total } }),
    checks: [{ name: 'total certo', got: passed, wanted: true, passed, rule: '', after: 1 }],
  })
  const both = (now: Ran): TestResult => {
    return {
      id: 'a',
      title: 'A',
      before: sides(19),
      after: now,
      differences: differences(sides(19), now),
    }
  }
  const check = (defects: object[], why: string) =>
    review({
      plan,
      results: new Map([['a', both(sides(0))]]),
      opinion: readOpinion({
        veredito: 'responder',
        resumo: 'Um defeito antigo.',
        itens: { E1: { provas: ['a'] } },
        defeitos: defects,
        diferencas: { 'a#1': why },
      }),
      changes: [],
      failed: new Map(),
      unstable: new Map(),
      withdrawn: [],
      written: () => false,
    }).join('\n')
  const old = [{ titulo: 'Total', provas: ['a: total certo'] }]
  assert.match(check(old, 'defeito'), /defeito antigo, mas em a a anterior tinha algo.*19 → 0/)
  assert.equal(check(old, 'o preço do exemplo mudou'), '')
  assert.match(check([], 'defeito'), /a#1: a diferença está explicada como defeito, mas nenhum/)
})

void test('a warning of the product counts in any kind of file, and a comment in none', (context) => {
  const room = folder(context)
  const before = join(room, 'anterior/web')
  mkdirSync(before, { recursive: true })
  const rule = 'a exclusão é definitiva'
  const files = {
    'aviso.tsx': `export const Aviso = () => <p>\n  Atenção: ${rule}.\n</p>\n`,
    'aviso.html': `<p title="x">${rule}</p>`,
    'mensagens.properties': `aviso=${rule}\n`,
    'pt.yml': `aviso: ${rule}\n`,
    'strings.xml': `<string name="aviso">${rule}</string>`,
    'regras.md': `# Aviso\n\n${rule}\n`,
  }
  const comments = {
    'a.html': `<!-- ${rule} --><p>x</p>`,
    'a.py': `"""${rule}"""\n`,
    'a.yml': `# ${rule}\nx: 1\n`,
  }
  for (const [name, text] of Object.entries({ ...files, ...comments }))
    writeFileSync(join(before, name), text)
  for (const name of Object.keys(files)) assert.equal(wasWritten(room, name, rule), true, name)
  for (const name of Object.keys(comments)) assert.equal(wasWritten(room, name, rule), false, name)
  for (const place of ['regras.md:3-4', 'regras.md#L3', 'web/regras.md:3'])
    assert.equal(wasWritten(room, place, rule), true, place)
  const acervo =
    '## Lista\n\na lista mostra tudo\n\nRegra aprovada.\nObservado: a lista esconde um\n'
  assert.match(approvedOnly(acervo), /mostra tudo/)
  assert.doesNotMatch(approvedOnly(acervo), /esconde/)
})

void test('data kept elsewhere needs the way back', (context) => {
  const path = folder(context)
  writeFileSync(join(path, 'apoio.mjs'), '')
  const service = { nome: 'loja', repositorio: 'a/b', subir: ['node'], pronto: '/' }
  const recipe = { descricao: 'Loja', servicos: [service], pessoas: {} }
  const step = [{ comando: ['node', 'copiar.mjs'] }]
  assert.throws(
    () => checkRecipe({ ...recipe, guardar: step }, path),
    /"guardar" precisa de "repor"/,
  )
  assert.throws(() => checkRecipe({ ...recipe, guardar: step, repor: [] }, path), /precisa de/)
  assert.ok(checkRecipe({ ...recipe, guardar: [] }, path))
  assert.ok(checkRecipe({ ...recipe, guardar: step, repor: step }, path))
  // Two tests at the same time need data of their own.
  assert.equal(checkRecipe({ ...recipe, juntos: 3 }, path).together, 3)
  assert.equal(checkRecipe(recipe, path).together, 1)
  assert.throws(() => checkRecipe({ ...recipe, juntos: 2, repor: step }, path), /precisa ser 1/)
  for (const juntos of [0, 1.5, '2'])
    assert.throws(() => checkRecipe({ ...recipe, juntos }, path), /um número inteiro/)
})

void test('each defect shows the screen where it failed, and never another one', () => {
  const screens = ran({})
  const screen = (n: number, picture: string, video: string): Step => {
    return { n, kind: 'tela', label: picture, who: '', body: [], picture, video }
  }
  screens.steps = [
    ...screens.steps,
    screen(2, 'marcada-2.png', 'video-1-1.webm'),
    screen(3, 'marcada-3.png', 'video-2-1.webm'),
    screen(9, 'tela-9.png', 'video-1-1.webm'),
    screen(20, 'marcada-20.png', 'video-1-1.webm'),
    screen(21, 'tela-21.png', 'video-2-1.webm'),
  ]
  const shown = (after: number) =>
    screenOf(screens, { name: 'x', got: 1, wanted: 2, passed: false, rule: '', after }, '/')
  assert.deepEqual(
    // The circle of step 20 is of another defect, and the last check looked at the screen after it.
    [2, 3, 6, 8, 20, 21].map((after) => shown(after).picture?.split('/').at(-1)),
    ['marcada-2.png', 'marcada-3.png', undefined, 'tela-9.png', 'marcada-20.png', 'tela-21.png'],
  )
  assert.match(shown(3).video ?? '', /video-2-1\.webm$/)
})

const git = (path: string, ...args: string[]) =>
  execFileSync(
    'git',
    ['-C', path, '-c', 'user.name=QA', '-c', 'user.email=qa@exemplo.test', ...args],
    { encoding: 'utf8' },
  ).trim()

void test('a program that holds the old copy does not stop the next one', async (context) => {
  const path = folder(context)
  const original = join(path, 'loja')
  mkdirSync(original)
  git(original, 'init', '-q')
  writeFileSync(join(original, 'a.txt'), 'x'.repeat(60_000))
  git(original, 'add', '-A')
  git(original, 'commit', '-qm', 'um')
  assert.match(
    await readGit(original, ['show', 'HEAD:a.txt']),
    /x\n… cortado aqui, com mais 1 linha/,
  )
  const output = join(path, 'parecer')
  const copy = join(output, 'sala/entregue/loja')
  await renew(original, copy, 'HEAD')
  mkdirSync(join(copy, 'build/cache'), { recursive: true })
  writeFileSync(join(copy, 'build/antigo.txt'), 'da compilação anterior')
  const holder = spawn(process.execPath, ['-e', 'console.log(1);setInterval(()=>{},1e3)'], {
    cwd: join(copy, 'build/cache'),
  })
  await once(holder.stdout, 'data')
  const started = Date.now()
  await renew(original, copy, 'HEAD').finally(async () => {
    const closed = once(holder, 'close')
    holder.kill()
    await closed
  })
  assert.ok(Date.now() - started < 20_000)
  assert.equal(readFileSync(join(copy, 'a.txt'), 'utf8').length, 60_000)
  assert.equal(existsSync(join(copy, 'build/antigo.txt')), false)
  assert.equal(hasCopies(output), true)
})
