import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'

import { performanceCommand } from '../../src/cli/performance.js'
import { withRecord } from '../../src/cli/performance-hypotheses.js'
import type { Comparacao } from '../../src/contracts/performance.js'
import type { ComparacaoDeTela, EnsaioDeTela } from '../../src/contracts/screen-compare.js'
import type { ComparacaoConjunta } from '../../src/contracts/screen-joint.js'
import {
  apiOutcome,
  jointOutcome,
  listHypotheses,
  type Outcome,
  recordOutcome,
  rehearsalOutcome,
  screenOutcome,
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
  recordOutcome(loaded, outcome(), env)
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

test('a quick proof on an unstable machine is not a failed idea', () => {
  const comparison = (situacao: string, estavel: boolean) =>
    ({
      id: 'c1',
      api: 'GET /itens',
      medida_principal: 'mediana',
      alterada: 'lote',
      pares: [],
      resumo: {},
      estabilidade: { diferenca_percentual: 60, limite_percentual: 40, estavel },
      veredito: { situacao, motivos: [] },
    }) as unknown as Comparacao
  assert.equal(apiOutcome(comparison('inconclusivo', false), {}).situacao, 'nao-medido')
  assert.equal(apiOutcome(comparison('inconclusivo', true), {}).situacao, 'inconclusivo')
  assert.equal(apiOutcome(comparison('descartado', false), {}).situacao, 'descartado')
})

test('a damaged record does not hide the others', (t) => {
  const { env, loaded } = setup(t)
  recordOutcome(loaded, outcome(), env)
  const [folder] = readdirSync(env.QA_PERFORMANCE_HOME)
  writeFileSync(join(env.QA_PERFORMANCE_HOME, folder!, 'hipoteses', 'ruim.json'), '{')
  assert.match(listHypotheses(product, env), /^1 hipótese/)
})

test('the quick proof refuses the options of the load test, and the load test the quick one', async (t) => {
  const { root } = setup(t)
  for (const name of ['fontes', 'k6', 'copia']) mkdirSync(join(root, name))
  const version = (pasta: string) => ({ descricao: 'x', pasta, comando: ['node'] })
  const now = Date.now()
  const day = (offset: number) => new Date(now + offset * 86_400_000).toISOString()
  const mission = {
    produto: product,
    autorizacao: { responsavel: 'Teste', inicio: day(-1), fim: day(1) },
    pasta_k6: 'k6',
    fontes: ['fontes'],
    api: { endereco: 'http://127.0.0.1:18999', saude: '/health' },
    versoes: { original: version('fontes'), lote: version('copia') },
    limites: { requisicoes_por_segundo: 5, minutos: 1, erro_maximo_percentual: 1 },
  }
  writeFileSync(join(root, 'missao.json'), JSON.stringify(mission))
  const compare = (...extra: string[]) =>
    performanceCommand(
      ['comparar', '--missao', 'missao.json', '--api', 'GET /x', '--original', 'original']
        .concat(['--alterada', 'lote'])
        .concat(extra),
      root,
    )
  await assert.rejects(compare('--rapido', '--pares', '3'), /--pares não se usa com --rapido/)
  await assert.rejects(compare('--rapido'), /Informe --equivalencia/)
  await assert.rejects(compare('--restaurar-uma-vez'), /só vale com --rapido/)
})

test('a screen tells the measure that decided, and an unstable machine is not a failure', () => {
  const comparison = (change: object) =>
    ({
      id: 't1',
      nome: 'Pedidos',
      alterada: 'leve',
      medida_principal: 'dados-prontos',
      estabilidade: { estavel: true },
      pares: [{}],
      resumo: { original: 2000, alterada: 1900, ganho_percentual: 5 },
      mudanca: { arquivo: 'comparacoes-de-tela/t1.diff' },
      veredito: { situacao: 'promissor', motivos: ['pouco'] },
      ...change,
    }) as unknown as ComparacaoDeTela
  const versions = { leve: { descricao: 'Carregar o gráfico depois' } }
  const found = screenOutcome(comparison({}), versions)
  assert.equal(found.alvo, 'Tela Pedidos')
  assert.equal(found.medido, 'dados na tela: 2000 ms para 1900 ms (ganho de 5%)')
  assert.equal(found.situacao, 'promissor')
  const unstable = { estabilidade: { estavel: false }, pares: [] }
  assert.equal(screenOutcome(comparison(unstable), versions).situacao, 'nao-medido')
  const refused = { ...unstable, comportamento: { reprovam: [{}] } }
  assert.equal(screenOutcome(comparison(refused), versions).situacao, 'promissor')
})

test('both changes together are told by the original against the two', () => {
  const comparison = {
    id: 'j1',
    nome: 'Pedidos',
    versoes: { api: { alterada: 'lote' }, tela: { alterada: 'leve' } },
    medida_principal: 'tela-pulando',
    blocos: [{}],
    resumo: { A: 0.3, D: 0.29, juntas: { ganho_percentual: 3 } },
    mudancas: { api: { arquivo: 'a.diff' }, tela: { arquivo: 't.diff' } },
    veredito: { situacao: 'inconclusivo', motivos: ['oscilou'] },
  } as unknown as ComparacaoConjunta
  const versions = { api: { lote: { descricao: 'Buscar em lote.' } }, tela: {} }
  const found = jointOutcome(comparison, versions)
  assert.equal(found.hipotese, 'Buscar em lote. Junto com: leve')
  assert.equal(found.medido, 'tela pulando: 0.3 para 0.29 (ganho de 3%)')
  assert.deepEqual(found.diffs, ['a.diff', 't.diff'])
})
