import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test, type TestContext } from 'node:test'

import { performanceCommand } from '../../src/cli/performance.js'
import type { AchadosFile, Comparacao } from '../../src/contracts/performance.js'
import { checkResume, earlierAttempts } from '../../src/modules/performance/api/compare.js'
import type { RequestDiagnosis } from '../../src/modules/performance/api/diagnose.js'
import { type Collected, send } from '../../src/modules/performance/api/equivalence.js'
import { countable, queries } from '../../src/modules/performance/api/probe.js'
import { parseProbeFile } from '../../src/modules/performance/api/requests.js'
import { verdictOf } from '../../src/modules/performance/api/verdict.js'
import { change } from '../../src/modules/performance/report/format.js'
import { loadModel } from '../../src/modules/performance/report/model.js'
import { renderPanel } from '../../src/modules/performance/report/panel.js'
import { sameCall } from '../../src/modules/performance/report/screens.js'
import { abbreviateSql } from '../../src/modules/performance/report/sql.js'
import { renderSummary } from '../../src/modules/performance/report/summary.js'
import { assertCleanAddress, maskText } from '../../src/modules/performance/screen/privacy.js'
import type { LoadedPerformanceMission } from '../../src/modules/performance/shared/mission.js'
import { fictitiousFindings, fictitiousMission } from '../support/performance-report.js'

function folder(t: TestContext): string {
  const root = mkdtempSync(path.join(tmpdir(), 'qa-perf-blind-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  return root
}

test('--help explains the stages without a mission', async () => {
  assert.match(await performanceCommand(['--help'], '.'), /Etapas: conferir/)
})

test('a request sends its own headers with a new identifier in each call', async (t) => {
  const seen: unknown[] = []
  const server = createServer((request, reply) => {
    seen.push(request.headers['idempotency-key'])
    reply.end('{}')
  })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  t.after(() => server.close())
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  const file = parseProbeFile({
    requisicoes: [
      { metodo: 'POST', caminho: '/x', cabecalhos: { 'Idempotency-Key': 'qa-{{unico}}' } },
    ],
  })
  for (let index = 0; index < 2; index++)
    await send(file.requisicoes[0]!, `http://127.0.0.1:${address.port}`, new Map())
  assert.match(String(seen[0]), /^qa-[0-9a-f-]{36}$/)
  assert.notEqual(seen[0], seen[1])
  const withLogin = { requisicoes: [{ caminho: '/x', cabecalhos: { authorization: 'Bearer x' } }] }
  assert.throws(() => parseProbeFile(withLogin), /não aceita authorization/)
})

test('a refused case is compared but its queries are not counted', () => {
  const file = parseProbeFile({
    requisicoes: [{ caminho: '/x?size=10' }, { caminho: '/x?size=-1' }, { caminho: '/x?size=99' }],
  })
  const responses = file.requisicoes.map((item, index): Collected => ({
    item,
    requisicao: item.caminho,
    resposta: { status: index === 1 ? 400 : 200, body: '{}', contentType: '' },
  }))
  const [small, , large] = file.requisicoes
  assert.deepEqual(countable(file, responses, 'GET /x'), [small, large])
  const diagnosis = (total: number, time = 1): RequestDiagnosis => ({
    requisicao: 'GET /x',
    chamadas: 1,
    consultas_por_requisicao: total,
    tempo_sql_por_requisicao_ms: time,
    consultas: [],
    planos: [],
  })
  const before = new Map([
    [small!, diagnosis(12)],
    [large!, diagnosis(101)],
  ])
  // The change broke the small page: only the request both versions answered is counted.
  assert.deepEqual(queries(before, new Map([[large!, diagnosis(3)]])).counts, {
    original: [101],
    alterada: [3],
  })
  // Same number of queries: the request that costs the database the most tells the time.
  const pair = (first: number, second: number) =>
    new Map([
      [small!, diagnosis(2, first)],
      [large!, diagnosis(2, second)],
    ])
  assert.deepEqual(queries(pair(1, 40), pair(1, 2)).tempo, {
    requisicao: 'GET /x',
    original_ms: 40,
    alterada_ms: 2,
  })
})

test('a list of ignored fields changed after the rounds stays on record', (t) => {
  const loaded = { dir: folder(t) } as unknown as LoadedPerformanceMission
  const first = { ignorados: 'nenhum', requisicoes: ['GET /a', 'GET /b'] }
  const second = { ignorados: 'timestamp', requisicoes: ['GET /a'] }
  assert.deepEqual(checkResume(loaded, 'c1', 'x', first), [])
  assert.deepEqual(checkResume(loaded, 'c1', 'x', first), [])
  assert.deepEqual(checkResume(loaded, 'c1', 'x', second), [first])
  assert.deepEqual(earlierAttempts([first], second), {
    campos_ignorados_em_tentativas_anteriores: 'nenhum',
    chamadas_retiradas_da_comparacao: 'GET /b',
  })
  assert.deepEqual(earlierAttempts([first], first), {})
  assert.throws(() => checkResume(loaded, 'c1', 'y', second), /outro teste ou versão/)
})

test('a reduction is only called 100% when nothing is left', () => {
  assert.equal(change(6519, 3), 'mais de 99,9% menor')
  assert.equal(change(100, 0), '100% menor')
  assert.equal(change(100, 40), '60% menor')
})

test('a measured comparison without a finding appears in the panel and in the summary', async (t) => {
  const { loaded, findings } = fictitiousMission(folder(t))
  const file: AchadosFile = fictitiousFindings()
  file.achados = file.achados.filter((item) => item.id !== 'PERF-002')
  writeFileSync(findings, JSON.stringify(file))
  const model = await loadModel(loaded, findings)
  for (const text of [renderPanel(model), renderSummary(model)]) {
    assert.match(text, /Outras comparações feitas/)
    assert.match(text, /buscar-produtos/)
    assert.match(text, /mais rápida/)
  }
  const stored = path.join(loaded.dir, 'comparacoes/buscar-produtos.json')
  const forged = JSON.parse(readFileSync(stored, 'utf8')) as Comparacao
  forged.resumo.alterada_ms = 1
  writeFileSync(stored, JSON.stringify(forged))
  const summary = renderSummary(await loadModel(loaded, findings))
  assert.match(summary, /buscar-produtos · Não conferida/)
  assert.doesNotMatch(summary, /mais rápida/)
})

test('an index that spares the database is relevant even with few milliseconds', async (t) => {
  const { loaded } = fictitiousMission(folder(t))
  const stored = path.join(loaded.dir, 'comparacoes/listar-pedidos.json')
  const comparison = JSON.parse(readFileSync(stored, 'utf8')) as Comparacao
  // Shape of the index of the blind test: 42 to 23 ms, same number of queries, noise of 0.2%.
  for (const { original, alterada } of comparison.pares) {
    Object.assign(original, { mediana_ms: 21, p95_ms: 41, p99_ms: 42 })
    Object.assign(alterada, { mediana_ms: 11, p95_ms: 22, p99_ms: 23.5 })
  }
  comparison.consultas_totais = { original: [103, 23], alterada: [103, 23] }
  const verdict = (before: number, after: number) =>
    verdictOf(
      {
        ...comparison,
        tempo_no_banco: { requisicao: 'GET /orders', original_ms: before, alterada_ms: after },
      },
      { erroMaximoPercentual: 1 },
    )
  assert.equal(verdict(21.3, 3.2).situacao, 'comprovado')
  assert.match(verdict(21.3, 3.2).motivos.join(), /banco trabalha menos/)
  assert.equal(verdict(21.3, 12).situacao, 'promissor')
  assert.equal(verdict(4, 0.5).situacao, 'promissor')
})

test('a count that depends on the request is shown as the largest case', async (t) => {
  const { loaded, findings } = fictitiousMission(folder(t))
  const stored = path.join(loaded.dir, 'comparacoes/listar-pedidos.json')
  const comparison = JSON.parse(readFileSync(stored, 'utf8')) as Comparacao
  comparison.consultas_totais = { original: [101, 23], alterada: [2, 3] }
  comparison.veredito = verdictOf(comparison, { erroMaximoPercentual: 1 })
  writeFileSync(stored, JSON.stringify(comparison))
  assert.match(renderSummary(await loadModel(loaded, findings)), /até 101 para até 3/)
})

test('a long list of parameters becomes its size', () => {
  const values = Array.from({ length: 6500 }, (_, index) => `$${index + 1}`).join(',')
  const { texto, abreviado } = abbreviateSql(
    `select c.id from customer c where c.id in (${values})`,
  )
  assert.equal(texto, 'select c.id from customer c where c.id in (6500 valores)')
  assert.equal(abreviado, true)
})

test('a database time that no diagnosis recorded is refused', async (t) => {
  const { loaded, findings } = fictitiousMission(folder(t))
  const stored = path.join(loaded.dir, 'comparacoes/listar-pedidos.json')
  const comparison = JSON.parse(readFileSync(stored, 'utf8')) as Comparacao
  comparison.tempo_no_banco = { requisicao: 'GET /orders', original_ms: 90, alterada_ms: 2 }
  comparison.veredito = verdictOf(comparison, { erroMaximoPercentual: 1 })
  writeFileSync(stored, JSON.stringify(comparison))
  const record = (version: string, requisicoes: object[]) =>
    writeFileSync(
      path.join(loaded.dir, `diagnosticos/listar-pedidos-${version}.json`),
      JSON.stringify({ requisicoes }),
    )
  await assert.rejects(loadModel(loaded, findings), /tempo_no_banco/)
  for (const [version, time] of [
    ['original', 90],
    ['alterada', 2],
  ] as const) {
    record(version, [{ requisicao: 'GET /orders', tempo_sql_por_requisicao_ms: time }])
  }
  await loadModel(loaded, findings)
  // Picking a request that improved more, instead of the costliest one, is refused too.
  record('original', [
    { requisicao: 'GET /orders', tempo_sql_por_requisicao_ms: 90 },
    { requisicao: 'GET /orders?size=100', tempo_sql_por_requisicao_ms: 200 },
  ])
  await loadModel(loaded, findings)
  record('alterada', [
    { requisicao: 'GET /orders', tempo_sql_por_requisicao_ms: 2 },
    { requisicao: 'GET /orders?size=100', tempo_sql_por_requisicao_ms: 190 },
  ])
  await assert.rejects(loadModel(loaded, findings), /tempo_no_banco/)
})

test('a CPF or CNPJ without punctuation never reaches the print', () => {
  const base = 'http://127.0.0.1/clientes'
  assert.throws(() => assertCleanAddress(`${base}/52998224725`, []), /dado pessoal/)
  assert.throws(() => assertCleanAddress(`${base}?q=11222333000181`, []), /dado pessoal/)
  assert.throws(() => assertCleanAddress(`${base}?documento=1`, []), /dado pessoal/)
  assert.doesNotThrow(() => assertCleanAddress(`${base}?tipoDocumento=NF`, []))
  assert.doesNotThrow(() => assertCleanAddress(`${base}/52998224726?de=20261220`, []))
  assert.equal(maskText('cliente 52998224725', []), 'cliente ***')
})

test('the same screen may move its dates with the day, never its volume or period', () => {
  const call = (day: string, query: string) => ({
    inicio: `2026-12-${day}T15:00:00Z`,
    visitas: [{ endereco: `http://127.0.0.1:5173/api/orders?${query}`, status: 200, tempo_ms: 1 }],
  })
  const now = (day: string) => Date.parse(`2026-12-${day}T15:00:01Z`)
  const same = (before: string, after: string) => sameCall(call('08', before), call('18', after))
  const week = 'de=2026-12-01&ate=2026-12-08'
  assert.ok(same(week, 'ate=2026-12-18&de=2026-12-11'), 'last seven days')
  assert.ok(
    same(`${week}&_=${now('08')}`, `${week}&_=${now('18')}`),
    'fixed dates, new cache value',
  )
  assert.ok(same('desde=2026-12-01', 'desde=2026-12-11'), 'open period of the same length')
  assert.ok(!same('desde=2026-01-01', 'desde=2026-12-11'), 'open period of another length')
  assert.ok(!same(week, 'de=2026-01-01&ate=2026-12-18'), 'longer period')
  assert.ok(!same('size=10', 'size=1000'), 'another volume')
  assert.ok(!same('cliente=1000000001', 'cliente=2000000000'), 'long numbers are not dates')
})
