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
  dependents: [{ file: 'web/Detalhe.vue', names: ['percent_done'] }],
}
const problems = (...alcance: object[]) =>
  affectedProblems(extent, opinionOf({ alcance }).affected, results).join('\n')

void test('every changed file and every file that uses it needs a test or a reason', () => {
  const empty = problems()
  assert.match(empty, /Isto mudou e não está[^]*src\/tarefa\.go \(salvar\)/)
  assert.match(empty, /Isto usa o que mudou[^]*web\/Detalhe\.vue: percent_done/)
  assert.doesNotMatch(empty, /tarefa_test/)
  const code = { onde: 'Tarefa', arquivos: ['codigo/loja/src/tarefa.go:12-20'], provas: ['muda'] }
  const screen = { onde: 'Detalhe', arquivos: ['web/'], nota: 'só mostra o valor' }
  assert.equal(problems(code, screen), '')
  assert.match(problems(code, { onde: 'Detalhe', arquivos: ['Detalhe.vue'] }), /está sem prova/)
  const never = { onde: 'Detalhe', arquivos: ['Detalhe.vue'], provas: ['outro'] }
  assert.match(problems(code, never), /nenhuma prova de "Detalhe" rodou/)
  // Another file that only ends with the same letters is another place.
  assert.match(problems(code, { ...screen, arquivos: ['OutroDetalhe.vue'] }), /web\/Detalhe\.vue/)
})

void test('a change that no proof saw acting asks for the state where it acts, or for the reason', () => {
  const screen = { onde: 'Detalhe', arquivos: ['web/'], nota: 'só mostra o valor' }
  const code = { onde: 'Tarefa', arquivos: ['src/tarefa.go'], provas: ['igual'] }
  assert.match(problems(code, screen), /responderam igual nas duas versões[^]*src\/tarefa\.go/)
  assert.equal(problems({ ...code, provas: ['igual', 'muda'] }, screen), '')
  assert.equal(problems({ ...code, nota: 'só troca o nome de uma variável' }, screen), '')
  // Without a previous version there is nothing to compare.
  assert.equal(problems({ ...code, provas: ['sozinho'] }, screen), '')
  assert.deepEqual(unseenChanges(extent, []), ['src/tarefa.go (salvar)'])
})

void test('a small new defect goes with the approval, and a serious one refuses it', () => {
  const broke = new Map([
    ['muda', { ...result('muda', ran(1), ran(1))[1] }],
    ['cor', { ...result('cor', ran(1), ran(2, 1))[1] }],
  ])
  const asked = (gravidade: string, veredito: string) =>
    review({
      results: broke,
      opinion: opinionOf({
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
  const report = sampleReport({ verdict: 'aprovar', defects: [sampleDefect({ serious: false })] })
  assert.equal(verdictName(report), 'Aprovado com ressalva')
  assert.equal(pendingOf({ ...report, defects: [sampleDefect({ origin: 'antes' })] }), 0)
  assert.match(reportText(report), /\(leve, é o pedido, novo/)
})

void test('an accusation says how much it hurts and which rule it breaks', () => {
  const accused = (more: object) => () =>
    opinionOf({ defeitos: [{ titulo: 'Cor', provas: ['cor: valor'], ...more }] })
  assert.throws(accused({ regra: 'x' }), /"gravidade": grave ou leve/)
  assert.throws(accused({ gravidade: 'leve' }), /escreva "sem regra escrita"/)
  assert.throws(() => opinionOf({ alcance: [{ provas: ['a'] }] }), /precisa de "onde"/)
})

void test('an earlier investigation leaves what it proved, and never what passed', () => {
  const text = pastText(sampleReport())
  assert.match(text, /procure bugs no carrinho[^]*O total <b>ignora<\/b>[^]*Regra: O total soma/)
  assert.doesNotMatch(text, /Somar um item|passou|Aprovado/)
  assert.match(reportText(sampleReport()), /Onde a mudança chega[^]*Testado: Carrinho/)
  assert.match(reportText(sampleReport()), /Só o código foi lido: Nota fiscal\. Lê o total/)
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
  assert.deepEqual(dependents, [{ file: 'Detalhe.vue', names: ['percent_done'] }])
  assert.match(text, /Mudanças em api[^]*Podem quebrar sem ter mudado:\n- Detalhe\.vue/)
  await assert.rejects(chosenDelivery('outra:HEAD', false, repositories), /Repositórios: api, web/)
  const alone = await chosenDelivery('web:HEAD', true, repositories)
  assert.deepEqual((await readDeliveries([alone], repositories)).changes, [])
})
