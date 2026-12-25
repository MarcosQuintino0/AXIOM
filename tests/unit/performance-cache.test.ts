import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test, type TestContext } from 'node:test'

import type { AchadosFile, Comparacao } from '../../src/contracts/performance.js'
import { describeDiagnosis } from '../../src/modules/performance/api/diagnose.js'
import { queries, withFirstCalls } from '../../src/modules/performance/api/probe.js'
import { parseProbeFile } from '../../src/modules/performance/api/requests.js'
import { cacheHides } from '../../src/modules/performance/api/statistics.js'
import { verdictOf } from '../../src/modules/performance/api/verdict.js'
import { loadModel } from '../../src/modules/performance/report/model.js'
import { renderPanel } from '../../src/modules/performance/report/panel.js'
import { renderSummary } from '../../src/modules/performance/report/summary.js'
import { buildTicket } from '../../src/modules/performance/report/ticket.js'
import { renderMarkdown } from '../../src/modules/performance/report/ticket-markdown.js'
import type { LoadedPerformanceMission } from '../../src/modules/performance/shared/mission.js'
import { fictitiousFindings, fictitiousMission } from '../support/performance-report.js'

function mission(t: TestContext) {
  const root = mkdtempSync(path.join(tmpdir(), 'qa-perf-cache-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  return fictitiousMission(root)
}

type Counts = Record<'primeira' | 'repetida', [before: number, after: number]>

/** 103 queries when the cache is empty and 3 when the same call is repeated. */
const CACHED: Counts = { primeira: [103, 4], repetida: [3, 3] }

function withCache(loaded: LoadedPerformanceMission, counts = CACHED, recorded = 103) {
  const stored = path.join(loaded.dir, 'comparacoes/listar-pedidos.json')
  const comparison = JSON.parse(readFileSync(stored, 'utf8')) as Comparacao
  const { primeira, repetida } = counts
  const query = (total: number) => [
    { ...comparison.consultas!.original[0]!, chamadas_por_requisicao: total },
  ]
  comparison.consultas = { original: query(repetida[0]), alterada: query(repetida[1]) }
  comparison.consultas_totais = { original: [repetida[0]], alterada: [repetida[1]] }
  comparison.consultas_na_primeira_chamada = { original: primeira[0], alterada: primeira[1] }
  comparison.veredito = verdictOf(comparison, { erroMaximoPercentual: 1 })
  writeFileSync(stored, JSON.stringify(comparison))
  for (const [version, count] of [
    [comparison.original, recorded],
    [comparison.alterada, primeira[1]],
  ] as const)
    writeFileSync(
      path.join(loaded.dir, `diagnosticos/listar-pedidos-${version}.json`),
      JSON.stringify({ requisicoes: [{ consultas_na_primeira_chamada: count }] }),
    )
}

async function rendered({ loaded, findings }: ReturnType<typeof mission>) {
  const model = await loadModel(loaded, findings)
  const finding = model.achados.find((item) => item.comparacao?.id === 'listar-pedidos')!
  return { model, ticket: renderMarkdown(buildTicket(finding, finding.comparacao!)) }
}

test('queries hidden by a cache are shown from the first call', async (t) => {
  const files = mission(t)
  withCache(files.loaded)
  const { model, ticket } = await rendered(files)
  assert.match(ticket, /Consultas na primeira chamada \| até 103 \| até 4 /)
  assert.match(ticket, /Consultas ao repetir a mesma chamada \| 3 \| 3 \| igual/)
  assert.match(renderPanel(model), /na primeira chamada/)
})

test('a cache added by the change does not look like queries that are gone', async (t) => {
  const files = mission(t)
  withCache(files.loaded, { primeira: [103, 103], repetida: [103, 0.3] })
  const { ticket } = await rendered(files)
  assert.match(ticket, /Consultas na primeira chamada \| até 103 \| até 103 \| igual/)
})

test('one heavy query answered by a new cache still counts in the first call', async (t) => {
  const files = mission(t)
  withCache(files.loaded, { primeira: [1, 1], repetida: [1, 0] }, 1)
  const { ticket } = await rendered(files)
  assert.match(ticket, /Consultas na primeira chamada \| até 1 \| até 1 \| igual/)
  assert.match(ticket, /Consultas ao repetir a mesma chamada \| 1 \| 0 \| 100% menor/)
})

test('a query that is really gone is told in a single line', async (t) => {
  const files = mission(t)
  withCache(files.loaded, { primeira: [4, 1], repetida: [3, 1] }, 4)
  const { ticket } = await rendered(files)
  assert.match(ticket, /Consultas ao banco por chamada \| 3 \| 1 /)
  assert.doesNotMatch(ticket, /primeira chamada/)
})

test('a cache is only suspected when the first call makes clearly more queries', () => {
  assert.equal(cacheHides(103, 3), true)
  for (const [first, repeated] of [
    [0, 0],
    [2, 1],
    [5, 1],
    [103, 100],
  ] as const)
    assert.equal(cacheHides(first, repeated), false, `${first} e ${repeated}`)
  const item = {
    requisicao: 'GET /a',
    chamadas: 10,
    consultas_por_requisicao: 3,
    tempo_sql_por_requisicao_ms: 1,
    consultas: [],
    planos: [],
  }
  assert.doesNotMatch(describeDiagnosis(item), /ATENÇÃO/)
  const cold = { ...item, consultas_na_primeira_chamada: 103 }
  assert.match(describeDiagnosis(cold), /ATENÇÃO: foram 103 na primeira chamada; procure um cache/)
})

/** Edits the stored comparison and signs its verdict again. */
function edit(loaded: LoadedPerformanceMission, change: (comparison: Comparacao) => void): void {
  const stored = path.join(loaded.dir, 'comparacoes/listar-pedidos.json')
  const comparison = JSON.parse(readFileSync(stored, 'utf8')) as Comparacao
  change(comparison)
  writeFileSync(stored, JSON.stringify(comparison))
}

test('fields left out of the comparison are named next to the equal answers', async (t) => {
  const files = mission(t)
  edit(files.loaded, ({ ambiente }) => void (ambiente.campos_ignorados = 'total, itens[].preco'))
  const { ticket } = await rendered(files)
  assert.match(
    ticket,
    /não mudou nos campos comparados\.\*\* .*Ficaram fora.*`total, itens\[\]\.preco`/,
  )
})

test('the ticket says why p95 took the place of p99, which is not shown', async (t) => {
  const { loaded, findings } = mission(t)
  const model = await loadModel(loaded, findings)
  const finding = model.achados.find((item) => item.comparacao?.id === 'listar-pedidos')!
  const comparison = structuredClone(finding.comparacao!)
  comparison.medida_principal = 'p95'
  comparison.pares[0]!.original.respostas = 400
  const ticket = renderMarkdown(buildTicket(finding, comparison))
  assert.match(ticket, /Usamos o p95 no lugar do p99: uma rodada teve 400 respostas/)
  assert.doesNotMatch(ticket, /99 de cada 100/)
})

test('first call counts that no diagnosis recorded are refused', async (t) => {
  const { loaded, findings } = mission(t)
  withCache(loaded, CACHED, 50)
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

test('a number typed in the reason of a replaced comparison is checked', async (t) => {
  const { loaded, findings } = mission(t)
  const file = fictitiousFindings()
  file.achados = file.achados.filter((item) => item.id !== 'PERF-002')
  file.substituidas = [{ comparacao: 'buscar-produtos', motivo: 'Ficou em 3,7 ms.' }]
  writeFileSync(findings, JSON.stringify(file))
  await assert.rejects(loadModel(loaded, findings), /substituidas: medida "3,7 ms"/)
})

test('a comparison in use cannot be declared replaced', async (t) => {
  const { loaded, findings } = mission(t)
  replace(findings, fictitiousFindings(), 'listar-pedidos')
  await assert.rejects(loadModel(loaded, findings), /substituidas: "listar-pedidos"/)
})
