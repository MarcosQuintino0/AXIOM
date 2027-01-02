/** What depends on a delivery is never left in silence, and a small break does not refuse it. */
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'

import { affectedProblems, unseenChanges } from '../../src/modules/axiom/investigate/affected.js'
import type { Ran } from '../../src/modules/axiom/investigate/bench.js'
import { type Change, readDiff } from '../../src/modules/axiom/investigate/changes.js'
import { copyRepository } from '../../src/modules/axiom/investigate/copies.js'
import { chosenDelivery, readDeliveries } from '../../src/modules/axiom/investigate/deliveries.js'
import { type Opinion, readOpinion } from '../../src/modules/axiom/investigate/opinion.js'
import { pendingOf, verdictName } from '../../src/modules/axiom/investigate/report.js'
import { pastText, reportText } from '../../src/modules/axiom/investigate/report-text.js'
import { review, type TestResult } from '../../src/modules/axiom/investigate/review.js'
import { git } from '../support/investigate.js'
import { sampleDefect, sampleReport } from '../support/investigate-desk.js'

const ran = (got: unknown, wanted: unknown = got): Ran => ({
  steps: [],
  checks: [{ name: 'valor', got, wanted, passed: got === wanted, rule: '', after: 0 }],
  error: '',
  videos: [],
  folder: '',
  born: 0,
  seeded: 0,
  started: 0,
  ended: 0,
})
const result = (id: string, before: Ran | undefined, after: Ran): [string, TestResult] => [
  id,
  { id, title: id, before, after, differences: [] },
]
const change = (file: string, more: Partial<Change> = {}): Change => ({
  repository: 'loja',
  file,
  functions: ['salvar'],
  lines: [1],
  data: [],
  added: 1,
  removed: 1,
  test: false,
  generated: false,
  ...more,
})
const opinionOf = (changes: object): Opinion =>
  readOpinion({
    tipo: 'chamado',
    entendi: 'x',
    veredito: 'aprovar',
    resumo: 'x',
    pedido: [{ exige: 'salvar', provas: ['muda'] }],
    explicacoes: { reproducao: 'ninguém reclamou' },
    ...changes,
  })

const results = new Map([
  result('muda', ran(1), ran(2)),
  result('igual', ran(1), ran(1)),
  result('sozinho', undefined, ran(1)),
])
const extent = {
  changes: [change('src/tarefa.go'), change('src/tarefa_test.go', { test: true })],
  dependents: [{ file: 'web/telas/Detalhe.vue', names: ['percent_done'] }],
  others: [],
  close: 0,
}
const common = { profundidade: 'raso', porque: 'só muda o texto' }
const problems = (...places: object[]) => {
  const alcance = places.map((place) => ({ ...common, ...place }))
  return affectedProblems(extent, opinionOf({ alcance }), results).join('\n')
}

void test('every changed file and every file that uses it needs a test or a reason', () => {
  const empty = problems()
  assert.match(empty, /Isto mudou e não está[^]*loja\/src\/tarefa\.go \(salvar\)/)
  assert.match(empty, /Isto usa o que mudou[^]*web\/telas\/Detalhe\.vue: percent_done/)
  assert.doesNotMatch(empty, /tarefa_test/)
  const code = { onde: 'Tarefa', arquivos: ['codigo/loja/src/tarefa.go:12-20'], provas: ['muda'] }
  const screen = { onde: 'Detalhe', arquivos: ['web/'], nota: 'só mostra o valor' }
  assert.equal(problems(code, screen), '')
  assert.match(problems(code, { onde: 'Detalhe', arquivos: ['Detalhe.vue'] }), /está sem prova/)
  const never = { onde: 'Detalhe', arquivos: ['Detalhe.vue'], provas: ['outro'] }
  assert.match(problems(code, never), /"Detalhe": o teste outro não rodou/)
  // Another file that only ends with the same letters is another place.
  assert.match(
    problems(code, { ...screen, arquivos: ['OutroDetalhe.vue'] }),
    /web\/telas\/Detalhe\.vue/,
  )
})

void test('each place says how far it was tested and why, and the report shows the choice', () => {
  const code = { onde: 'Tarefa', arquivos: ['src/tarefa.go'], provas: ['muda'] }
  const screen = { onde: 'Detalhe', arquivos: ['web/'], nota: 'só mostra o valor' }
  const silent = { profundidade: undefined }
  assert.match(problems({ ...code, ...silent }, screen), /`raso` ou `fundo`[^]*"porque": "Tarefa"$/)
  assert.match(problems({ ...code, profundidade: 'médio' }, screen), /"Tarefa"$/)
  assert.match(problems({ ...code, porque: '' }, { ...screen, porque: '' }), /"Tarefa", "Detalhe"$/)
  assert.equal(problems({ ...code, profundidade: 'fundo' }, screen), '')
  const [place] = opinionOf({
    alcance: [{ ...code, profundidade: 'fundo', porque: 'grava' }],
  }).affected
  assert.deepEqual(place?.depth, { deep: true, why: 'grava' })
  const shown = (deep: boolean, tested = true) => {
    const depth = { deep, why: 'Grava o total.' }
    return reportText(
      sampleReport({ affected: [{ where: 'Carrinho', tested, depth, note: 'Soma aqui.' }] }),
    )
  }
  assert.match(shown(true), /Testado a fundo: Carrinho\. Grava o total\. Soma aqui\./)
  assert.match(shown(false), /Testado no uso comum: Carrinho/)
  assert.match(shown(false, false), /- Só o código foi lido: Carrinho/)
  // Who reads has to see that the risky place had no test.
  assert.match(shown(true, false), /- Pedia teste a fundo, e só o código foi lido: Carrinho/)
})

void test('each way to define a function is read when it leaves', () => {
  const gone = {
    'export const calcular = (x) => x * 2': 'calcular',
    'const somar = async valor => {': 'somar',
    '  juntar(um, dois) {': 'juntar',
    '  async buscar(id: number): Promise<Item> {': 'buscar',
    'fun fechar(caixa: Caixa) {': 'fechar',
    'pub fn abrir(caixa: Caixa) {': 'abrir',
    'export const pagar = async (um: Item, dois = (1 + 2)): Promise<void> => {': 'pagar',
  }
  for (const [line, name] of Object.entries(gone)) {
    const diff = `diff --git a/a.ts b/a.ts\n--- a/a.ts\n+++ b/a.ts\n@@ -1 +0,0 @@\n-${line}\n`
    assert.deepEqual(readDiff(diff)[0]?.functions, [name], line)
  }
  for (const line of [
    '  if (um) {',
    '  } else if (dois) {',
    '  for (const a of b) {',
    '  constructor(a) {',
    '  const ativos = (pedidos ?? []).filter((p) => p.ok)',
  ]) {
    const diff = `diff --git a/a.ts b/a.ts\n--- a/a.ts\n+++ b/a.ts\n@@ -1 +0,0 @@\n-${line}\n`
    assert.deepEqual(readDiff(diff)[0]?.functions, [], line)
  }
})

void test('a folder is read as the investigator sees it, and one file never answers for another', () => {
  const both = {
    changes: ['api', 'web'].map((repository) => change('src/index.ts', { repository })),
    dependents: [{ file: 'web/packages/tela/src/index.ts', names: ['valor_pago'] }],
    others: [],
    close: 0,
  }
  const missing = (...arquivos: string[]) => {
    const alcance = [{ onde: 'x', arquivos, nota: 'lido' }]
    const text = affectedProblems(both, opinionOf({ alcance }), results).join('\n')
    return [...text.matchAll(/^ {2}([^\s:]+)/gm)].map(([, file]) => file)
  }
  const all = ['api/src/index.ts', 'web/src/index.ts', 'web/packages/tela/src/index.ts']
  assert.deepEqual(missing('outro.ts'), all)
  assert.deepEqual(missing('codigo/api/src/index.ts'), all.slice(1))
  assert.deepEqual(missing('codigo/web/packages/tela/src/index.ts:10'), all.slice(0, 2))
  assert.deepEqual(missing(String.raw`C:\sala\entregue\web\src\index.ts`), [all[0], all[2]])
  assert.deepEqual(missing('codigo/web/'), all.slice(0, 1))
  assert.deepEqual(missing('packages/tela/'), all.slice(0, 2))
  // The same path in two repositories does not say which one was seen.
  assert.deepEqual(missing('src/index.ts'), all)
  assert.deepEqual(missing('src/'), all)
})

void test('a product may have a folder with the name of one of the room', () => {
  const places = ['app/anterior/listar.php', 'app/atual/listar.php']
  const both = { changes: places.map((file) => change(file)), dependents: [], others: [], close: 0 }
  const left = (...arquivos: string[]) =>
    unseenChanges(both, opinionOf({ alcance: [{ onde: 'x', arquivos, nota: 'x' }] }).affected).map(
      (it) => it.split(' ')[0],
    )
  const old = ['loja/app/anterior/listar.php']
  for (const path of [
    'loja/app/atual/listar.php',
    'codigo/loja/app/atual/',
    'anterior/loja/app/atual/',
  ])
    assert.deepEqual(left(path), old, path)
  assert.deepEqual(left('codigo/loja/app/anterior/listar.php:3'), ['loja/app/atual/listar.php'])
  assert.deepEqual(left('loja/app/anterior/'), ['loja/app/atual/listar.php'])
  // Two folders with the same name are two places.
  const apart = { changes: ['a/tela/x.js', 'b/tela/y.js'].map((it) => change(it)), dependents: [] }
  const work = opinionOf({ alcance: [{ onde: 'x', arquivos: ['tela/'], nota: 'x' }] }).affected
  assert.equal(unseenChanges({ ...apart, others: [], close: 0 }, work).length, 2)
})

void test('hundreds of files without an answer ask for the folders', () => {
  const changes = Array.from({ length: 700 }, (_, n) => change(`src/modulo${n}/arquivo.ts`))
  const all = { changes, dependents: [], others: [], close: 0 }
  const text = affectedProblems(all, opinionOf({ alcance: [] }), results).join('\n')
  assert.match(text, /e mais 640\. Cite as pastas inteiras/)
  assert.ok(text.length < 10_000)
})

void test('a test that was thrown away or stopped in the middle does not prove a place', () => {
  const screen = { onde: 'Detalhe', arquivos: ['web/'], nota: 'só mostra' }
  const code = { onde: 'Tarefa', arquivos: ['src/tarefa.go'], provas: ['muda'] }
  const thrown = opinionOf({ alcance: [code, screen], descartados: { muda: 'dado errado' } })
  assert.match(affectedProblems(extent, thrown, results).join('\n'), /muda está em descartados/)
  const half = new Map([result('muda', ran(1), { ...ran(2), error: 'parou' })])
  const work = opinionOf({ alcance: [code, screen] })
  assert.match(affectedProblems(extent, work, half).join('\n'), /parou antes do fim/)
})

void test('everything of the product is asked for, and what nobody runs is not', () => {
  const files = ['tela.html', 'V3__taxa.sql', 'conf.yml', 'LEIA.md', 'logo.png', '.github/ci.yml']
  const changes = files.map((file) => change(file, { functions: [] }))
  assert.deepEqual(unseenChanges({ changes, dependents: [], others: [], close: 0 }, []), [
    'loja/tela.html',
    'loja/V3__taxa.sql',
    'loja/conf.yml',
  ])
})

void test('a change that no proof saw acting asks for the state where it acts, or for the reason', () => {
  const screen = { onde: 'Detalhe', arquivos: ['web/'], nota: 'só mostra o valor' }
  const code = { onde: 'Tarefa', arquivos: ['src/tarefa.go'], provas: ['igual'] }
  assert.match(problems(code, screen), /responderam igual nas duas versões[^]*src\/tarefa\.go/)
  assert.equal(problems({ ...code, provas: ['igual', 'muda'] }, screen), '')
  assert.equal(problems({ ...code, nota: 'só troca o nome de uma variável' }, screen), '')
  // Without a previous version there is nothing to compare.
  assert.equal(problems({ ...code, provas: ['sozinho'] }, screen), '')
  assert.deepEqual(unseenChanges(extent, []), ['loja/src/tarefa.go (salvar)'])
})

void test('a small new defect goes with the approval, and a serious one refuses it', () => {
  const broke = new Map([
    ['muda', { ...result('muda', ran(1), ran(1))[1] }],
    ['cor', { ...result('cor', ran(1), ran(2, 1))[1] }],
  ])
  const asked = (gravidade: string, veredito: string, more: object = {}) =>
    review({
      results: broke,
      opinion: opinionOf({
        ...more,
        veredito,
        defeitos: [
          { titulo: 'Cor', gravidade, regra: 'sem regra escrita', provas: ['cor: valor'] },
        ],
      }),
      failed: new Map(),
      unstable: new Map(),
      written: () => false,
    }).join('\n')
  assert.equal(asked('leve', 'aprovar'), '')
  assert.match(asked('leve', 'reprovar'), /aprovada com ressalva/)
  assert.match(asked('grave', 'aprovar'), /o veredito é reprovar/)
  assert.equal(asked('grave', 'reprovar'), '')
  // A corner of the request with a small flaw is a caveat, and a person may still refuse it.
  const corner = { pedido: [{ exige: 'mostrar a cor', provas: ['muda', 'cor: valor'] }] }
  assert.equal(asked('leve', 'aprovar', corner), '')
  assert.equal(asked('leve', 'reprovar', corner), '')
  assert.match(asked('grave', 'aprovar', corner), /o veredito é reprovar/)
  // When nothing of it works, the request was not met, whatever weight it received.
  const whole = { pedido: [{ exige: 'mostrar a cor', provas: ['cor: valor'] }] }
  assert.match(asked('leve', 'aprovar', whole), /o veredito é reprovar/)
  // What only prepares the test also passes. Here the failure is the same one in both versions.
  type Look = ReturnType<typeof ran>['checks'][number]
  const look = (name: string, got: number, wanted: number): Look => {
    return { ...ran(got, wanted).checks[0]!, name }
  }
  const verdictOf = (before: Look[], after: Look[]) => {
    const sides = [before, after].map((checks) => ({ ...ran(1), checks })) as [Ran, Ran]
    broke.set('cor', { ...result('cor', ...sides)[1] })
    return asked('leve', 'aprovar', { pedido: [{ exige: 'mostrar a cor', provas: ['cor'] }] })
  }
  const [made, wrong] = [look('criou', 1, 1), look('valor', 10, 20)]
  assert.match(verdictOf([made, wrong], [made, wrong]), /o veredito é reprovar/)
  // With something that the delivery fixed, the corner that stayed wrong has its own weight.
  assert.equal(verdictOf([look('lista', 1, 2), wrong], [look('lista', 2, 2), wrong]), '')
  const report = sampleReport({ verdict: 'aprovar', defects: [sampleDefect({ serious: false })] })
  assert.equal(verdictName(report), 'Aprovado com ressalva')
  const older = sampleDefect({ origin: 'antes', asked: false })
  assert.equal(pendingOf({ ...report, defects: [older] }), 0)
  assert.equal(pendingOf({ ...report, defects: [{ ...older, asked: true }] }), 1)
  assert.match(reportText(report), /\(leve, é o pedido, novo/)
})

void test('an accusation says how much it hurts and which rule it breaks', () => {
  const accused = (more: object) => () =>
    opinionOf({ defeitos: [{ titulo: 'Cor', provas: ['cor: valor'], ...more }] })
  assert.throws(accused({ regra: 'x' }), /"gravidade": grave ou leve/)
  assert.throws(accused({ gravidade: 'leve' }), /escreva "sem regra escrita"/)
  assert.throws(() => opinionOf({ alcance: [{ provas: ['a'] }] }), /precisa de "onde"/)
})

void test('a step done in the previous version says so, and is not one with the same of the new one', () => {
  const defect = sampleDefect()
  const post = { label: 'POST /itens', who: 'ana', status: 201, sent: null }
  const steps = [{ ...post, old: true as const }, post]
  const evidence = { ...defect.evidence!, steps }
  const text = reportText(sampleReport({ defects: [{ ...defect, evidence }] }))
  assert.match(text, /1\. na versão anterior: POST \/itens[^]*2\. POST \/itens/)
})

void test('an earlier investigation leaves what it proved, and never what passed', () => {
  const text = pastText(sampleReport())
  // What the investigator wrote and AXIOM did not accept proves nothing.
  assert.equal(pastText(sampleReport({ written: 'reprovar' })), '')
  assert.equal(pastText(sampleReport({ defects: [sampleDefect({ evidence: undefined })] })), '')
  assert.match(text, /procure bugs no carrinho[^]*O total <b>ignora<\/b>[^]*Regra: O total soma/)
  assert.doesNotMatch(text, /Somar um item|passou|Aprovado/)
  assert.match(reportText(sampleReport()), /Onde a mudança chega[^]*Testado: Carrinho/)
  assert.match(
    reportText(sampleReport()),
    /só o código foi lido: Nota fiscal\. Refaz o total\. Lê o total/,
  )
})

void test('the names of data are read from the changed lines, in one spelling', () => {
  const diff = (file: string, ...lines: string[]) =>
    readDiff(
      `diff --git a/${file} b/${file}\n--- a/${file}\n+++ b/${file}\n@@ -1 +1 @@\n${lines.join('\n')}\n`,
    )[0]?.data
  const go = ['-	ot.PercentDone = nt.PercentDone', '+	// OldName in a comment', '+	total := 1']
  assert.deepEqual(diff('a.go', ...go), ['percent_done'])
  // A type and a call say nothing about the data.
  const java = ['+    HashMap<String, Money> byOwner = loadOwners(order.totalPrice);']
  assert.deepEqual(diff('A.java', ...java), ['by_owner', 'total_price'])
  assert.deepEqual(diff('a.md', '+some_name'), [])
})

void test('what left, a new name and a name with a space are read from the change', () => {
  const [gone] = readDiff(
    'diff --git a/c.php b/c.php\n--- a/c.php\n+++ /dev/null\n@@ -1,2 +0,0 @@\n-  public static function calcular($a)\n-    return 1;\n',
    'loja',
  )
  assert.deepEqual([gone?.file, gone?.functions], ['c.php', ['calcular']])
  const java = '@@ -1 +1 @@\n-  private List<Visit> abertas(Owner owner) {\n+  // x\n'
  const [method] = readDiff(`diff --git a/V.java b/V.java\n--- a/V.java\n+++ b/V.java\n${java}`)
  assert.deepEqual(method?.functions, ['abertas'])
  const moved =
    'diff --git a/a.js b/b.js\nsimilarity index 100%\nrename from a.js\nrename to b.js\n'
  assert.equal(readDiff(moved)[0]?.file, 'b.js')
  const [spaced] = readDiff(
    'diff --git a/Tela de nota.js b/Tela de nota.js\n--- a/Tela de nota.js\t\n+++ b/Tela de nota.js\t\n@@ -1 +1 @@\n+x.taxa_fixa = 1\n',
  )
  assert.deepEqual([spaced?.file, spaced?.data], ['Tela de nota.js', ['taxa_fixa']])
})

/** A server and a screen in two repositories, which spell the same data in two ways. */
function twoRepositories(context: { after: (work: () => void) => void }) {
  const root = mkdtempSync(join(tmpdir(), 'axiom-alcance-'))
  context.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 5 }))
  const write = (folder: string, files: Record<string, string>, message: string) => {
    for (const [name, text] of Object.entries(files)) {
      mkdirSync(dirname(join(root, folder, name)), { recursive: true })
      writeFileSync(join(root, folder, name), text)
    }
    git(join(root, folder), 'add', '-A')
    git(join(root, folder), 'commit', '-qm', message)
  }
  for (const folder of ['api', 'web']) {
    mkdirSync(join(root, folder))
    git(join(root, folder), 'init', '-q', '-b', 'main')
  }
  const server = (value: string) => `package tarefa\n\nfunc salvar(t *Task) {\n${value}}\n`
  write('api', { 'tarefa.go': server(''), 'outro.go': 'package tarefa\n' }, 'antes')
  write('api', { 'tarefa.go': server('\tt.PercentDone = 1\n') }, 'entrega')
  const screens = Object.fromEntries(
    ['Lista', 'Menu', 'Rodape', 'Topo', 'Perfil', 'Login'].map((name) => [`${name}.vue`, '<p/>\n']),
  )
  const detail = 'const aberto = { percent_done: tarefa.percent_done }\n'
  const more = { 'Detalhe.vue': detail, 'tests/Detalhe.test.ts': detail, 'notas.md': detail }
  write('web', { ...screens, ...more }, 'telas')
  return root
}

void test('who uses the changed data is found in another repository and in another spelling', async (context) => {
  const root = twoRepositories(context)
  const repositories = ['api', 'web'].map((short) => {
    return { name: `loja/${short}`, short, copy: join(root, `copia-${short}`) }
  })
  for (const { short, copy } of repositories) await copyRepository(join(root, short), copy)
  const chosen = await chosenDelivery('api:HEAD', false, repositories)
  const { dependents, changes, text } = await readDeliveries([chosen], repositories)
  assert.deepEqual(
    changes.map(({ file }) => file),
    ['tarefa.go'],
  )
  assert.deepEqual(dependents, [{ file: 'web/Detalhe.vue', names: ['percent_done'] }])
  assert.match(text, /Podem quebrar sem ter mudado:\n- web\/Detalhe\.vue[^]*Mudanças em api/)
  await assert.rejects(chosenDelivery('outra:HEAD', false, repositories), /Repositórios: api, web/)
  const alone = await chosenDelivery('web:HEAD', true, repositories)
  assert.deepEqual((await readDeliveries([alone], repositories)).changes, [])
})

/** One repository with a file for each name, and the delivery over them. */
function oneRepository(
  context: { after: (work: () => void) => void },
  before: Record<string, string>,
  after: Record<string, string | undefined>,
) {
  const root = mkdtempSync(join(tmpdir(), 'axiom-usos-'))
  context.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 5 }))
  const folder = join(root, 'original')
  mkdirSync(folder)
  git(folder, 'init', '-q', '-b', 'main')
  for (const files of [before, after]) {
    for (const [name, text] of Object.entries(files))
      if (text === undefined) rmSync(join(folder, name))
      else writeFileSync(join(folder, name), text)
    git(folder, 'add', '-A')
    git(folder, 'commit', '-qm', 'x')
  }
  const repository = { name: 'loja/app', short: 'app', copy: join(root, 'copia') }
  return async () => {
    await copyRepository(folder, repository.copy)
    return readDeliveries([await chosenDelivery('HEAD', false, [repository])], [repository])
  }
}

void test('the only reader of one name is listed, although another file shares many more', async (context) => {
  const many = ['a_um', 'a_dois', 'a_tres', 'a_quatro', 'a_cinco', 'a_seis']
  const read = oneRepository(
    context,
    {
      'nota.js': '\n',
      'desconto.js': '\n',
      'calculo.js': 'export function antigo() {}\n',
      'resumo.js': many.map((name) => `x.${name}\n`).join(''),
      'boleto.js': 'y.taxaFixa\n',
      'tela.js': "import { antigo } from './calculo.js'\n",
      // Only the same letters, and not the same name.
      'outra.js': 'z.taxafixa\n',
    },
    {
      'nota.js': many.map((name) => `x.${name} = 1\n`).join(''),
      'desconto.js': 'y.taxa_fixa = 2\n',
      'calculo.js': undefined,
    },
  )
  const { dependents, changes } = await read()
  const files = dependents.map(({ file }) => file).toSorted()
  assert.deepEqual(files, ['app/boleto.js', 'app/resumo.js', 'app/tela.js'])
  assert.deepEqual(changes.find(({ file }) => file === 'calculo.js')?.functions, ['antigo'])
})

void test('a screen with many common names does not take the place of a rare one', async (context) => {
  const line = (text: string) =>
    `<input htmlFor="a" className="b" onChange={salvarTudo} defaultValue={nota.valor_cheio}>${text}</input>\n`
  const screens = Array.from({ length: 38 }, (_, n) => [`tela${n}.jsx`, line('x')] as const)
  const six = Array.from({ length: 6 }, (_, n) => [`leitor${n}.js`, 'y.prazo_final\n'] as const)
  const read = oneRepository(
    context,
    {
      'Pedido.jsx': line('Salvar'),
      'desconto.js': '\n',
      'boleto.js': 'y.taxaFixa\n',
      ...Object.fromEntries([...screens, ...six]),
      ...Object.fromEntries(Array.from({ length: 200 }, (_, n) => [`z${n}.js`, 'let a\n'])),
    },
    { 'Pedido.jsx': line('Gravar'), 'desconto.js': 'y.taxa_fixa = 2\ny.prazo_final = 3\n' },
  )
  const { dependents, changes } = await read()
  const files = dependents.map(({ file }) => file)
  assert.equal(files[0], 'app/boleto.js')
  assert.equal(files.filter((file) => file.startsWith('app/leitor')).length, 5)
  assert.equal(files.length, 20)
  // The attributes of a screen are not data. What they receive is.
  const data = changes.find(({ file }) => file === 'Pedido.jsx')?.data
  assert.deepEqual(data, ['salvar_tudo', 'valor_cheio'])
})

void test('readers of a rare name that stayed out are counted, and the ones of a common name are not', async (context) => {
  const many = (amount: number, name: string, text: string) =>
    Array.from({ length: amount }, (_, n) => [`${name}${n}.js`, text] as const)
  const read = oneRepository(
    context,
    {
      'pago.js': '\n',
      'form.component.html': '<input>\n',
      ...Object.fromEntries(many(12, 'taxa', 'y.taxa_fixa\n')),
      ...Object.fromEntries(many(30, 'comum', 'y.nome_cliente\n')),
      ...Object.fromEntries(many(160, 'z', 'let a\n')),
      'nota.js': 'x.a_um\nx.a_dois\nx.a_tres\nx.a_quatro\n',
    },
    {
      'pago.js': 'y.taxa_fixa = y.nome_cliente\nx.a_um = x.a_dois + x.a_tres + x.a_quatro\n',
      'form.component.html':
        '<input [(ngModel)]="nota.valorCheio" (ngSubmit)="salvar()" *ngIf="ok">\n',
    },
  )
  const { dependents, others, close, changes } = await read()
  assert.equal(dependents.filter(({ names }) => names.includes('taxa_fixa')).length, 5)
  assert.equal(close, 7)
  assert.ok(others.slice(0, close).every((file) => file.startsWith('app/taxa')))
  const form = changes.find(({ file }) => file === 'form.component.html')
  assert.deepEqual(form?.data, ['valor_cheio'])
})

void test('a large delivery says how many places stayed out, and has no name too many', async (context) => {
  const readers = Array.from({ length: 25 }, (_, n) => [`tela${n}.js`, 'x.valor_pago\n'] as const)
  const quiet = Array.from({ length: 150 }, (_, n) => [`z${n}.js`, 'let a\n'] as const)
  const names = Array.from({ length: 4000 }, (_, n) => `x.campo_muito_comprido_${n} = 1\n`)
  const read = oneRepository(
    context,
    { 'pago.js': '\n', ...Object.fromEntries([...readers, ...quiet]) },
    { 'pago.js': 'x.valor_pago = 1\n' + names.join('') },
  )
  const { dependents, others, close, text } = await read()
  assert.deepEqual([dependents.length, others.length, close], [20, 5, 5])
  assert.match(text, /com um nome mais comum: app\/tela\d+\.js/)
})
