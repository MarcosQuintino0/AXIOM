import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'

import { performanceCommand } from '../../src/cli/performance.js'
import { withRecord } from '../../src/cli/performance-hypotheses.js'
import type { EnsaioDeTela } from '../../src/contracts/screen-compare.js'
import {
  listHypotheses,
  type Outcome,
  recordOutcome,
  rehearsalOutcome,
} from '../../src/modules/performance/shared/hypotheses.js'

const product = 'Loja Exemplo'
const diff = '--- a/src/Lista.java\n+++ b/src/Lista.java\n@@ -1 +1 @@\n-a\n+b\n'

function setup(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'qa-perf-hyp-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const dir = join(root, 'evidencias')
  mkdirSync(join(dir, 'comparacoes'), { recursive: true })
  writeFileSync(join(dir, 'comparacoes/c1.diff'), diff)
  writeFileSync(join(dir, 'comparacoes/c2.diff'), diff)
  const env = { QA_PERFORMANCE_HOME: join(root, 'base') }
  return { root, env, loaded: { dir, mission: { produto: product } } }
}

const outcome = (change: Partial<Outcome> = {}): Outcome => ({
  id: 'c1',
  alvo: 'GET /itens',
  hipotese: 'Buscar os itens em lote',
  diffs: ['comparacoes/c1.diff'],
  situacao: 'promissor',
  medido: 'tempo típico: 100 ms para 97 ms (ganho de 3%)',
  motivos: ['ganho menor que 10%'],
  ...change,
})

test('an unproven change is kept with what was tried and what the test showed', (t) => {
  const { env, loaded } = setup(t)
  assert.match(listHypotheses(product, env), /Nenhuma hipótese/)
  assert.match(recordOutcome(loaded, outcome(), env)!, /registrada na base de conhecimento/)
  const text = listHypotheses(product, env)
  assert.match(text, /GET \/itens · Buscar os itens em lote/)
  assert.match(text, /não comprovou a melhora: tempo típico: 100 ms para 97 ms/)
  assert.match(text, /Arquivos: src\/Lista\.java/)
  const [folder] = readdirSync(env.QA_PERFORMANCE_HOME)
  const names = readdirSync(join(env.QA_PERFORMANCE_HOME, folder!, 'hipoteses'))
  assert.equal(names.filter((name) => name.endsWith('.diff')).length, 1)
})

test('another product does not see the attempt', (t) => {
  const { env, loaded } = setup(t)
  recordOutcome(loaded, outcome(), env)
  assert.match(listHypotheses('Outra loja', env), /Nenhuma hipótese/)
})

test('the same run again replaces its record instead of adding one', (t) => {
  const { env, loaded } = setup(t)
  recordOutcome(loaded, outcome(), env)
  recordOutcome(loaded, outcome({ situacao: 'descartado', motivos: ['piorou'] }), env)
  const text = listHypotheses(product, env)
  assert.match(text, /^1 hipótese/)
  assert.match(text, /não mostrou melhora aceitável/)
})

test('a later proof of the same change on the same API closes the attempt', (t) => {
  const { env, loaded } = setup(t)
  recordOutcome(loaded, outcome(), env)
  const proof = { id: 'c2', diffs: ['comparacoes/c2.diff'], situacao: 'comprovado' as const }
  assert.equal(recordOutcome(loaded, outcome({ ...proof, alvo: 'GET /outra' }), env), undefined)
  assert.match(listHypotheses(product, env), /^1 hipótese/)
  recordOutcome(loaded, outcome(proof), env)
  assert.match(listHypotheses(product, env), /Nenhuma hipótese/)
})

test('a machine that oscillated leaves the attempt open to be tried again', (t) => {
  const { env, loaded } = setup(t)
  recordOutcome(loaded, outcome({ situacao: 'nao-medido', motivos: ['oscilou'] }), env)
  assert.match(listHypotheses(product, env), /pode ser tentada de novo/)
})

test('only a rehearsal that stops the work is an outcome', () => {
  const rehearsal = {
    id: 'e1',
    nome: 'Pedidos',
    alterada: 'leve',
    conclusao: 'nao-vale',
    motivos: ['não melhorou'],
  } as unknown as EnsaioDeTela
  const versions = { leve: { descricao: 'Carregar o gráfico depois' } }
  assert.equal(rehearsalOutcome(rehearsal, versions)?.hipotese, 'Carregar o gráfico depois')
  const worth = { ...rehearsal, conclusao: 'vale-a-prova-completa' as const }
  assert.equal(rehearsalOutcome(worth, versions), undefined)
})

test('the command lists by product even when the record folder cannot be written', async (t) => {
  const { root, loaded } = setup(t)
  const before = process.env.QA_PERFORMANCE_HOME
  t.after(() => {
    if (before === undefined) delete process.env.QA_PERFORMANCE_HOME
    else process.env.QA_PERFORMANCE_HOME = before
  })
  process.env.QA_PERFORMANCE_HOME = join(root, 'base')
  writeFileSync(join(root, 'missao.json'), JSON.stringify({ produto: product }))
  assert.match(withRecord(loaded, outcome(), 'Comparação c1'), /^Comparação c1\nHipótese/)
  const list = () => performanceCommand(['hipoteses', '--missao', 'missao.json'], root)
  assert.match(await list(), /Buscar os itens em lote/)
  writeFileSync(join(root, 'arquivo'), '')
  process.env.QA_PERFORMANCE_HOME = join(root, 'arquivo')
  assert.match(withRecord(loaded, outcome(), 'Comparação c1'), /não foi possível registrar/)
})
