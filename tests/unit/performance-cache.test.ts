import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test, type TestContext } from 'node:test'

import type { AchadosFile, Comparacao } from '../../src/contracts/performance.js'
import type { LoadedPerformanceMission } from '../../src/modules/performance/mission.js'
import { queries, withFirstCalls } from '../../src/modules/performance/probe.js'
import { loadModel } from '../../src/modules/performance/report/model.js'
import { renderPanel } from '../../src/modules/performance/report/panel.js'
import { renderSummary } from '../../src/modules/performance/report/summary.js'
import { buildTicket } from '../../src/modules/performance/report/ticket.js'
import { renderMarkdown } from '../../src/modules/performance/report/ticket-markdown.js'
import { parseProbeFile } from '../../src/modules/performance/requests.js'
import { verdictOf } from '../../src/modules/performance/verdict.js'
import { fictitiousFindings, fictitiousMission } from '../support/performance-report.js'

function mission(t: TestContext) {
  const root = mkdtempSync(path.join(tmpdir(), 'qa-perf-cache-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  return fictitiousMission(root)
}

/** The fictitious comparison with a cache: 103 queries when cold, 3 when repeated. */
function withCache(loaded: LoadedPerformanceMission, recorded = 103) {
  const stored = path.join(loaded.dir, 'comparacoes/listar-pedidos.json')
  const comparison = JSON.parse(readFileSync(stored, 'utf8')) as Comparacao
  const query = { ...comparison.consultas!.original[0]!, chamadas_por_requisicao: 3 }
  comparison.consultas = { original: [query], alterada: [query] }
  comparison.consultas_totais = { original: [3], alterada: [3] }
  comparison.consultas_na_primeira_chamada = { original: 103, alterada: 4 }
  comparison.veredito = verdictOf(comparison, { erroMaximoPercentual: 1 })
  writeFileSync(stored, JSON.stringify(comparison))
  for (const [version, count] of [
    [comparison.original, recorded],
    [comparison.alterada, 4],
  ] as const)
    writeFileSync(
      path.join(loaded.dir, `diagnosticos/listar-pedidos-${version}.json`),
      JSON.stringify({ requisicoes: [{ consultas_na_primeira_chamada: count }] }),
    )
}

test('queries hidden by a cache are shown from the first call', async (t) => {
  const { loaded, findings } = mission(t)
  withCache(loaded)
  const model = await loadModel(loaded, findings)
  const finding = model.achados.find((item) => item.comparacao?.id === 'listar-pedidos')!
  const ticket = renderMarkdown(buildTicket(finding, finding.comparacao!))
  assert.match(ticket, /Consultas na primeira chamada \| até 103 \| até 4 /)
  assert.match(ticket, /Consultas ao repetir a mesma chamada \| 3 \| 3 \| igual/)
  assert.match(renderPanel(model), /na primeira chamada/)
})

test('first call counts that no diagnosis recorded are refused', async (t) => {
  const { loaded, findings } = mission(t)
  withCache(loaded, 50)
  await assert.rejects(loadModel(loaded, findings), /consultas_na_primeira_chamada/)
})

test('the cold count replaces the one of the diagnosis, and only for the reads counted', () => {
  const file = parseProbeFile({ requisicoes: [{ caminho: '/a' }, { caminho: '/b' }] })
  const [read, other] = file.requisicoes
  const diagnosis = file.requisicoes.map((item) => ({
    requisicao: item.caminho,
    chamadas: 10,
    consultas_por_requisicao: 3,
    tempo_sql_por_requisicao_ms: 1,
    consultas: [],
    planos: [],
  }))
  const found = withFirstCalls(file.requisicoes, diagnosis, new Map([[read!, 103]]))
  assert.equal(found.get(read!)!.consultas_na_primeira_chamada, 103)
  assert.equal(found.get(other!)!.consultas_na_primeira_chamada, undefined)
  assert.deepEqual(queries(found, found).primeira, { original: 103, alterada: 103 })
})

/** Declares in the findings file that this comparison was replaced. */
function replace(findings: string, file: AchadosFile, comparacao: string): void {
  file.substituidas = [{ comparacao, motivo: 'Contava antes de ler' }]
  writeFileSync(findings, JSON.stringify(file))
}

test('a replaced comparison stays listed, marked not to be applied', async (t) => {
  const { loaded, findings } = mission(t)
  const file = fictitiousFindings()
  file.achados = file.achados.filter((item) => item.id !== 'PERF-002')
  replace(findings, file, 'buscar-produtos')
  const model = await loadModel(loaded, findings)
  assert.match(renderSummary(model), /Substituída, não aplicar \(resultado: .+\): .*Contava antes/)
  assert.match(renderPanel(model), /Substituída, não aplicar/)
})

test('a comparison in use cannot be declared replaced', async (t) => {
  const { loaded, findings } = mission(t)
  replace(findings, fictitiousFindings(), 'listar-pedidos')
  await assert.rejects(loadModel(loaded, findings), /substituidas: "listar-pedidos"/)
})
