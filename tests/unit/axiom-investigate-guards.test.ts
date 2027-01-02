/** Ways in which a wrong opinion could pass, each one closed by the record. */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'

import type { Ran } from '../../src/modules/axiom/investigate/bench.js'
import { changesBetween, readDiff } from '../../src/modules/axiom/investigate/changes.js'
import { differences, noiseOf } from '../../src/modules/axiom/investigate/compare.js'
import { folderName } from '../../src/modules/axiom/investigate/copies.js'
import { readGit } from '../../src/modules/axiom/investigate/git-reader.js'
import type { Check, Step } from '../../src/modules/axiom/investigate/kit.js'
import { type Opinion, readOpinion } from '../../src/modules/axiom/investigate/opinion.js'
import { start } from '../../src/modules/axiom/investigate/processes.js'
import { checkRecipe } from '../../src/modules/axiom/investigate/recipe.js'
import { pendingOf, verdictName } from '../../src/modules/axiom/investigate/report.js'
import {
  type Case,
  originOf,
  review,
  type TestResult,
} from '../../src/modules/axiom/investigate/review.js'
import { readRules, writeIndex } from '../../src/modules/axiom/investigate/rules.js'
import { filesOfTest } from '../../src/modules/axiom/investigate/test-files.js'
import { wasWritten } from '../../src/modules/axiom/investigate/written.js'
import { knowledgeFiles } from '../../src/modules/axiom/knowledge-text.js'

const at = (time: string) => Date.parse(`2027-01-01T${time}Z`)
const ran = (steps: Partial<Step>[], checks: [string, unknown, unknown][] = []): Ran => ({
  steps: steps.map((step, index): Step => {
    return {
      n: index + 1,
      kind: 'pedido',
      label: 'GET /a',
      who: '',
      status: 200,
      body: {},
      ...step,
    }
  }),
  checks: checks.map(([name, got, wanted]): Check => {
    return { name, got, wanted, passed: got === wanted, rule: '', after: 1 }
  }),
  error: '',
  videos: [],
  born: at('10:00:00'),
  seeded: at('10:00:05'),
  started: at('10:05:00'),
  ended: at('10:05:04'),
  folder: '/provas/a',
})
const told = (before: Ran, after: Ran, noise?: Parameters<typeof differences>[2]) =>
  differences(before, after, noise).flatMap(({ lost, changed }) => [...lost, ...changed])

function folder(context: TestContext) {
  const path = mkdtempSync(join(tmpdir(), 'axiom-guarda-'))
  context.after(() => rmSync(path, { recursive: true, force: true, maxRetries: 10 }))
  return path
}

void test('a page in one line is compared without the token that changes at each run', () => {
  const page = (token: string, price: number) =>
    ran([{ body: `<form><input name="csrf" value="${token}"><b>Total ${price}</b></form>` }])
  const [before, after] = [page('a1', 10), page('b1', 99)]
  const noise = {
    before: noiseOf(before, page('a2', 10)),
    after: noiseOf(after, page('b2', 99)),
  }
  assert.deepEqual(told(before, after, noise), [
    'mostrava: <b>Total 10',
    'passou a mostrar: <b>Total 99',
  ])
  assert.deepEqual(
    told(before, page('b1', 10), { ...noise, after: noiseOf(page('b1', 10), page('b2', 10)) }),
    [],
  )
})

void test('a line with the time that is gone is a loss, and not something that changes by itself', () => {
  const report = (...lines: string[]) => ran([{ kind: 'tela', body: ['Pedido 7', ...lines] }])
  const [before, after] = [report('Atualizado às 10:05:01'), report()]
  const noise = { before: noiseOf(before, report('Atualizado às 10:05:09')), after: new Map() }
  assert.deepEqual(told(before, after, noise), ['mostrava: Atualizado às 10:05:01'])
})

void test('a spreadsheet also changes by its order and by its headers', () => {
  const sheet = (body: string, type = 'text/csv') =>
    ran([{ body, headers: { 'content-type': type } }])
  const before = sheet('nome;valor\nA;1\nB;2')
  assert.deepEqual(told(before, sheet('nome;valor\nB;2\nA;1')), [
    'as mesmas linhas vieram em outra ordem',
  ])
  assert.match(told(before, sheet('nome;valor\nA;1\nB;2', 'text/plain')).join(), /content-type/)
  const shuffled = { before: noiseOf(before, sheet('nome;valor\nB;2\nA;1')), after: new Map() }
  assert.deepEqual(told(before, sheet('nome;valor\nB;2\nA;1'), shuffled), [])
})

void test('a deadline that became shorter is a change, in text and in seconds', () => {
  const until = (time: string) => ran([{ body: { expira: `2027-01-01T${time}Z` } }])
  const seconds = (time: string) => ran([{ body: { expira: at(time) / 1000 } }])
  for (const form of [until, seconds]) {
    const noise = {
      before: noiseOf(form('10:15:01'), form('10:15:09')),
      after: noiseOf(form('10:07:01'), form('10:07:09')),
    }
    assert.equal(told(form('10:15:01'), form('10:07:01'), noise).length, 1)
    assert.deepEqual(told(form('10:15:01'), form('10:15:02')), [])
  }
})

void test('a printed value is told only when no answer already says the same', () => {
  const both = (answer: number, printed: number) =>
    ran([{ body: { total: answer } }, { kind: 'valor', label: 'soma', body: printed }])
  assert.deepEqual(told(both(1, 1), both(2, 2)), ['total: 1 → 2'])
  assert.deepEqual(told(both(1, 1), both(2, 7)), ['total: 1 → 2', 'resposta: 1 → 7'])
})

const opinionOf = (changes: object): Opinion =>
  readOpinion({
    tipo: 'chamado',
    entendi: 'o total',
    veredito: 'aprovar',
    resumo: 'Certo.',
    pedido: [{ exige: 'somar', provas: ['a: total'] }],
    ...changes,
  })
const resultOf = (before: Ran | undefined, after: Ran): TestResult => {
  return { id: 'a', title: 'A', before, after, differences: [] }
}
const reviewed = (result: TestResult | undefined, opinion: Opinion, more: Partial<Case> = {}) =>
  review({
    results: new Map(result ? [[result.id, result]] : []),
    opinion,
    failed: new Map(),
    unstable: new Map(),
    written: () => false,
    ...more,
  }).join('\n')

void test('a check that failed once in a loop failed, even when the last time passed', () => {
  const before = ran(
    [{}],
    [
      ['total', 1, 1],
      ['total', 1, 1],
    ],
  )
  const after = ran(
    [{}],
    [
      ['total', 0, 1],
      ['total', 1, 1],
    ],
  )
  assert.match(reviewed(resultOf(before, after), opinionOf({})), /Falhou em a na entregue.*"total"/)
})

void test('a new failure never hides behind an old one of the same defect', () => {
  const before = ran(
    [{}],
    [
      ['antigo', 0, 1],
      ['novo', 1, 1],
    ],
  )
  const after = ran(
    [{}],
    [
      ['antigo', 0, 1],
      ['novo', 0, 1],
    ],
  )
  const results = new Map([['a', resultOf(before, after)]])
  const proofs = (...names: string[]) =>
    opinionOf({
      defeitos: [
        { titulo: 'X', gravidade: 'grave', regra: 'x', provas: names.map((name) => `a: ${name}`) },
      ],
    }).defects[0]!
  assert.equal(originOf(proofs('antigo'), results), 'antes')
  assert.equal(originOf(proofs('antigo', 'novo'), results), 'entrega')
})

void test('what was already wrong in another way is a reservation, and never a regression', () => {
  const before = ran(
    [{}],
    [
      ['total', 0, 1],
      ['procura', 'erro 400', 'só as dela'],
    ],
  )
  const after = ran(
    [{}],
    [
      ['total', 1, 1],
      ['procura', 'todas', 'só as dela'],
    ],
  )
  const result = resultOf(before, after)
  const defeitos = [{ titulo: 'Busca', gravidade: 'grave', regra: 'x', provas: ['a: procura'] }]
  for (const veredito of ['aprovar', 'reprovar'])
    assert.equal(reviewed(result, opinionOf({ veredito, defeitos })), '')
  const defect = {
    ...opinionOf({ defeitos }).defects[0]!,
    asked: false,
    origin: 'mudou' as const,
    reduced: false,
    lost: [],
    evidence: undefined,
  }
  const deliveries = [{ repository: 'a/b', before: 'e', after: 'f' }]
  const report = {
    kind: 'chamado' as const,
    cautions: [],
    items: [],
    discarded: [],
    defects: [defect],
    deliveries,
  }
  assert.equal(verdictName({ ...report, verdict: 'aprovar' }), 'Aprovado com ressalva')
  assert.equal(pendingOf({ ...report, verdict: 'reprovar' }), 0)
})

void test('a search where nothing ran has no answer', () => {
  const pedido = [{ exige: 'somar', nota: 'não deu' }]
  const empty = opinionOf({ tipo: 'procura', veredito: 'responder', pedido })
  assert.match(reviewed(undefined, empty), /o veredito é inconclusivo/)
})

void test('an approval without the previous version says it in the title', () => {
  const report = { kind: 'chamado', verdict: 'aprovar' } as const
  const empty = { cautions: [], defects: [], items: [], discarded: [] }
  const delivery = { repository: 'a/b', after: 'f'.repeat(40) }
  assert.match(
    verdictName({
      ...report,
      ...empty,
      deliveries: [{ ...delivery, before: undefined }],
    }),
    /sem comparar/,
  )
  assert.equal(
    verdictName({
      ...report,
      ...empty,
      deliveries: [{ ...delivery, before: 'e' }],
    }),
    'Aprovado',
  )
})

void test('a rule is in a document, in a text of the product or in an approved part of the Acervo', (context) => {
  const room = folder(context)
  for (const name of ['anterior/web/docs', 'acervo', 'codigo/web'])
    mkdirSync(join(room, name), { recursive: true })
  const rule = 'a observação nunca aparece na lista'
  writeFileSync(join(room, 'anterior/web/docs/regras.md'), `# Lista\n\nSaiba que ${rule}.\n`)
  writeFileSync(join(room, 'anterior/web/aviso.ts'), `const aviso = '${rule}'\n`)
  writeFileSync(join(room, 'anterior/web/lista.ts'), `// ${rule}\nlistar()\n`)
  writeFileSync(join(room, 'codigo/web/novo.md'), `${rule}\n`)
  const known = (title: string, state: 'approved' | 'hypothesis', text: string) => {
    const statement = { text, origin: 'reunião' }
    return { title, state, [state]: statement, observed: [], contests: [] }
  }
  const rules = [
    { ...known('Prazo', 'approved', 'a entrega leva sempre três dias'), stale: true },
    { ...known('Nota', 'approved', 'a nota sai junto com o pedido'), area: 'Notas e Impostos' },
    known('Lista', 'approved', 'o frete depende somente da cidade'),
    known('Dúvida', 'hypothesis', 'o desconto vale para todo cliente'),
  ]
  // type rationale: the text only reads these fields of the rules.
  const files = knowledgeFiles({ rules } as unknown as Parameters<typeof knowledgeFiles>[0])
  for (const [name, text] of files) writeFileSync(join(room, 'acervo', name), text)
  const found = (source: string, sentence = rule) => wasWritten(room, source, sentence)
  assert.equal(found('docs/regras.md:3'), true)
  assert.equal(found('codigo/web/aviso.ts'), true)
  assert.equal(found('web/lista.ts'), false)
  assert.equal(found('codigo/web/novo.md'), false)
  assert.equal(found('acervo/geral.md', 'o frete depende somente da cidade'), true)
  assert.equal(found('acervo/geral.md', 'o desconto vale para todo cliente'), false)
  assert.equal(found('../fora.md'), false)
  // A stale rule stays in sight, and is never the expected behaviour.
  assert.match(files.get('geral.md') ?? '', /três dias[^]*Regra vencida/)
  assert.equal(found('acervo/geral.md', 'a entrega leva sempre três dias'), false)
  assert.equal(found('acervo/notas-e-impostos.md', 'a nota sai junto com o pedido'), true)
  writeIndex(join(room, 'acervo'))
  const index = readFileSync(join(room, 'acervo/_indice.md'), 'utf8')
  assert.match(
    index,
    /`acervo\/geral\.md`: Regras do produto: geral · Prazo \(vencida\) · Lista · Dúvida/,
  )
  assert.ok(readRules([], [join(room, 'acervo')]).every(({ file }) => file !== '_indice.md'))
})

const git = (path: string, ...args: string[]) =>
  execFileSync(
    'git',
    ['-C', path, '-c', 'user.name=QA', '-c', 'user.email=qa@exemplo.test', ...args],
    {
      encoding: 'utf8',
    },
  ).trim()

void test('Git only reads the repository, and a name with an accent comes as it is', async (context) => {
  const path = folder(context)
  git(path, 'init', '-q')
  git(path, 'config', 'core.autocrlf', 'false')
  writeFileSync(join(path, 'preço.ts'), 'export const a = 1\n')
  git(path, 'add', '-A')
  git(path, 'commit', '-qm', 'um')
  writeFileSync(join(path, 'preço.ts'), 'export const a = 2\n')
  git(path, 'commit', '-qam', 'dois')
  const [change] = await changesBetween(path, 'HEAD~1', 'HEAD')
  assert.equal(change?.file, 'preço.ts')
  assert.match(await readGit(path, ['log', '--oneline', '-5', '-SOutra coisa O']), /sem resultado/)
  assert.match(await readGit(path, ['show', 'HEAD', '--stat']), /preço\.ts/)
  assert.match(await readGit(path, ['grep', '-n', '/nada']), /sem resultado/)
  assert.match(await readGit(path, ['diff', 'HEAD~1..HEAD', '--', 'preço.ts']), /a = 2/)
  const outside = join(path, '..', 'segredo.txt')
  for (const bad of [
    ['grep', '--open=node estranho.js', 'a'],
    ['grep', '-nOnode', 'a'],
    ['grep', '-f', outside, 'a'],
    ['diff', '/dev/null', outside],
    ['diff', 'HEAD', '../segredo.txt'],
    ['diff', '--no-ind', 'a', 'b'],
    ['log', '--outp=x.txt'],
    ['log', '--ext'],
    ['cat-file', '--batch'],
    ['push', 'origin'],
    ['-c', 'alias.x=!node', 'x'],
  ])
    await assert.rejects(readGit(path, bad), /só lê os repositórios/, bad.join(' '))
})

void test('the kind of a changed file comes from its folder and from its ending', () => {
  const kinds = (file: string) => {
    const [change] = readDiff(`diff --git a/${file} b/${file}\n--- a/${file}\n+++ b/${file}\n`)
    return [change?.test, change?.generated]
  }
  for (const file of [
    'src/vendor/price.ts',
    'specs/price.ts',
    'src/test-drive/book.ts',
    'app/block.ts',
  ])
    assert.deepEqual(kinds(file), [false, false], file)
  for (const file of [
    'src/test/java/A.java',
    'a/price.spec.ts',
    'pkg/a_test.go',
    'test_a.py',
    'b/PriceTest.java',
  ])
    assert.deepEqual(kinds(file), [true, false], file)
  for (const file of [
    'vendor/a.go',
    'web/dist/a.js',
    'package-lock.json',
    'go.sum',
    'packages/a/build/b.js',
  ])
    assert.deepEqual(kinds(file), [false, true], file)
})

void test('a test travels with its helpers, and nothing from another folder', (context) => {
  const path = folder(context)
  writeFileSync(join(path, 'a.mjs'), "import { criar } from './apoio.mjs'\n")
  writeFileSync(join(path, 'apoio.mjs'), "import './base.mjs'\nexport const criar = 1\n")
  writeFileSync(join(path, 'base.mjs'), '')
  writeFileSync(join(path, 'fora.mjs'), "import '../segredo.mjs'\n")
  const names = filesOfTest(join(path, 'a.mjs')).map((file) => file.slice(path.length + 1))
  assert.deepEqual(names, ['a.mjs', 'apoio.mjs', 'base.mjs'])
  assert.throws(
    () => filesOfTest(join(path, 'fora.mjs')),
    /só importa arquivos \.mjs da mesma pasta/,
  )
})

void test('two repositories with the same name do not share a folder', () => {
  const all = ['loja/web', 'clinica/web', 'loja/api']
  assert.deepEqual(
    all.map((name) => folderName(name, all)),
    ['loja-web', 'clinica-web', 'api'],
  )
})

void test('a recipe says which field is wrong, also inside a service', (context) => {
  const path = folder(context)
  writeFileSync(join(path, 'apoio.mjs'), '')
  const recipe = (service: object) =>
    checkRecipe(
      {
        descricao: 'Loja',
        servicos: [{ nome: 'loja', repositorio: 'a/b', subir: ['x'], pronto: '/', ...service }],
      },
      path,
    )
  const env = recipe({ ambiente: { PORTA: 80, LOG: false } }).services[0]?.env
  assert.deepEqual(env, { PORTA: '80', LOG: 'false' })
  assert.throws(
    () => recipe({ ambiente: { A: null } }),
    /servicos\.ambiente\.A precisa ser um texto/,
  )
  assert.throws(() => recipe({ prepare: [] }), /"servicos\.prepare" não é um campo/)
})

void test('a program that leaves another one behind does not hold who waits for it', async (context) => {
  const path = folder(context)
  const child = 'setTimeout(() => {}, 6000)'
  const parent = `require('node:child_process').spawn(process.execPath, ['-e', ${JSON.stringify(child)}], { stdio: 'inherit' }).unref()`
  const running = start({
    command: [process.execPath, '-e', parent],
    cwd: tmpdir(),
    env: {},
    log: join(path, 'saida.log'),
  })
  const began = Date.now()
  assert.equal(await running.ended, 0)
  assert.ok(Date.now() - began < 5000)
})
