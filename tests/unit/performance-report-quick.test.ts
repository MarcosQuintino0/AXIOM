import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test, type TestContext } from 'node:test'

import type { Comparacao, Rodada } from '../../src/contracts/performance.js'
import {
  pairStability,
  QUICK_TEST,
  summarizePairs,
} from '../../src/modules/performance/api/statistics.js'
import { verdictOf } from '../../src/modules/performance/api/verdict.js'
import { coverageOf } from '../../src/modules/performance/report/load-tests.js'
import { loadModel } from '../../src/modules/performance/report/model.js'
import { renderPanel } from '../../src/modules/performance/report/panel.js'
import { Problems } from '../../src/modules/performance/report/shape.js'
import { renderSummary } from '../../src/modules/performance/report/summary.js'
import { buildTicket } from '../../src/modules/performance/report/ticket.js'
import { renderMarkdown } from '../../src/modules/performance/report/ticket-markdown.js'
import { fictitiousMission } from '../support/performance-report.js'

/** The fictitious comparison of the orders, turned into a quick proof with few calls. */
function quickMission(t: TestContext, change: (data: Comparacao) => void = () => undefined) {
  const root = mkdtempSync(path.join(tmpdir(), 'qa-perf-quick-report-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const built = fictitiousMission(root)
  const { dir } = built.loaded
  const file = path.join(dir, 'comparacoes/listar-pedidos.json')
  const data = JSON.parse(readFileSync(file, 'utf8')) as Comparacao
  const convert = (round: Rodada): Rodada => {
    const quick = {
      ...round,
      teste: QUICK_TEST,
      respostas: 6,
      primeira_ms: round.mediana_ms * 2,
      log: `rodadas/${round.id}/chamadas.log`,
    }
    const folder = path.join(dir, 'rodadas', round.id)
    mkdirSync(folder, { recursive: true })
    writeFileSync(path.join(folder, 'chamadas.log'), 'chamada 1: 200 em 150 ms\n')
    writeFileSync(path.join(folder, 'rodada.json'), JSON.stringify(quick))
    const summary = { ...quick, formato: 'k6-resumo-v1', cenario: 'medicao' }
    writeFileSync(path.join(folder, 'resumo.json'), JSON.stringify(summary))
    return quick
  }
  data.pares = data.pares.map((pair) => ({
    ...pair,
    original: convert(pair.original),
    alterada: convert(pair.alterada),
  }))
  data.teste = QUICK_TEST
  data.medida_principal = 'mediana'
  data.estabilidade = pairStability(data.pares)
  data.resumo = summarizePairs(data.pares, 'mediana')
  data.veredito = verdictOf(data, { erroMaximoPercentual: 1 })
  change(data)
  writeFileSync(file, JSON.stringify(data))
  return { dir, load: () => loadModel(built.loaded, built.findings) }
}

test('the ticket of a quick proof tells the typical time and what was not measured', async (t) => {
  const model = await quickMission(t).load()
  const finding = model.achados[0]
  assert.ok(finding?.comparacao)
  assert.equal(finding.situacao, 'comprovado')
  const ticket = renderMarkdown(buildTicket(finding, finding.comparacao))
  assert.match(ticket, /em metade das chamadas \(tempo típico\)/)
  assert.match(ticket, /O tempo com muitas pessoas ao mesmo tempo não foi medido/)
  assert.doesNotMatch(ticket, /p95|p99|mediana\)\.$/m)
})

test('the panel and the summary do not give the quick time as p95', async (t) => {
  const model = await quickMission(t).load()
  const panel = renderPanel(model)
  assert.match(panel, /Nas provas rápidas, o número mostra o tempo típico/)
  assert.match(panel, /prova rápida/)
  assert.match(renderSummary(model), /\| tempo típico \d/)
})

test('a forged noise or typical time of a quick proof is refused', async (t) => {
  const { load } = quickMission(t, (data) => {
    data.estabilidade = { ...data.estabilidade!, diferenca_percentual: 0.1 }
    data.pares[0]!.alterada.mediana_ms = 1
  })
  await assert.rejects(load(), (error: Error) => {
    assert.match(error.message, /diferenca_percentual/)
    assert.match(error.message, /mediana_ms/)
    return true
  })
})

test('a read declared for a POST needs the diagnosis that shows it', async (t) => {
  const { load } = quickMission(t, (data) => {
    data.leitura_conferida = true
  })
  await assert.rejects(load(), /"leitura_conferida" não é o que diagnosticos/)
})

test('a read confirmed by the diagnosis of both versions is accepted', async (t) => {
  const { load, dir } = quickMission(t, (data) => {
    data.leitura_conferida = true
  })
  const file = (version: string) => path.join(dir, `diagnosticos/listar-pedidos-${version}.json`)
  const item = { requisicao: 'POST /reports', tempo_sql_por_requisicao_ms: 1, consultas: [] }
  const write = (version: string, extra: object) =>
    writeFileSync(file(version), JSON.stringify({ requisicoes: [{ ...item, ...extra }] }))
  write('original', { sem_gravacao: true })
  write('alterada', {})
  await assert.rejects(load(), /"leitura_conferida" não é o que diagnosticos.*alterada/)
  write('alterada', { sem_gravacao: true })
  await load()
})

test('a quick proof never stands for a load test', async (t) => {
  const model = await quickMission(t).load()
  const comparison = model.achados[0]!.comparacao!
  const problems = new Problems()
  const demand = { achado: 'TELA-001', rotas: ['GET /orders'], cited: [comparison.id] }
  const { tests, untested } = coverageOf(
    { ...demand, erroMaximoPercentual: 1 },
    new Map([[comparison.id, comparison]]),
    problems,
  )
  assert.deepEqual(tests, [])
  assert.deepEqual(untested, ['GET /orders'])
  assert.match(problems.list.join(), /prova rápida, que não mede carga/)
})

test('the queries of the first call cannot be left out of a quick proof', async (t) => {
  const { load, dir } = quickMission(t)
  for (const version of ['original', 'alterada'])
    writeFileSync(
      path.join(dir, `diagnosticos/listar-pedidos-${version}.json`),
      JSON.stringify({
        requisicoes: [
          {
            requisicao: 'GET /orders',
            consultas_na_primeira_chamada: 1,
            tempo_sql_por_requisicao_ms: 1,
          },
        ],
      }),
    )
  await assert.rejects(load(), /"consultas_na_primeira_chamada" não é o que/)
})
