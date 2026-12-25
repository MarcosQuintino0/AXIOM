import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import type { Par, Rodada } from '../../src/contracts/performance.js'
import { refusingWrites } from '../../src/modules/performance/api/diagnose.js'
import { declaredRead } from '../../src/modules/performance/api/probe.js'
import {
  enoughCalls,
  metricsOf,
  runQuick,
  timedRequest,
} from '../../src/modules/performance/api/quick.js'
import { parseProbeFile } from '../../src/modules/performance/api/requests.js'
import {
  chooseMeasure,
  pairStability,
  QUICK_TEST,
  summarizePairs,
} from '../../src/modules/performance/api/statistics.js'
import { verdictOf } from '../../src/modules/performance/api/verdict.js'
import { request } from '../../src/tools/performance/http.js'
import { parseSummary } from '../../src/tools/performance/k6.js'

const round = (typical: number): Rodada => ({
  id: 'r',
  teste: QUICK_TEST,
  versao: 'v',
  inicio: '2026-01-01T00:00:00Z',
  respostas: 6,
  requisicoes_por_segundo: 1,
  erros_percentual: 0,
  conferencias_percentual: 100,
  descartadas: 0,
  primeira_ms: typical * 1.5,
  mediana_ms: typical,
  p95_ms: typical * 3,
  p99_ms: typical * 4,
  maximo_ms: typical * 4,
  log: 'chamadas.log',
  resumo: 'resumo.json',
})

const pairs = (values: readonly [number, number][]): Par[] =>
  values.map(([before, after], index) => ({
    ordem: index % 2 ? 'alterada-original' : 'original-alterada',
    original: round(before),
    alterada: round(after),
  }))

const steady: [number, number][] = [
  [1700, 830],
  [1750, 840],
  [1690, 820],
  [1720, 850],
  [1710, 835],
]

const judged = (values: readonly [number, number][], api: string, read?: boolean) =>
  judgedPairs(pairs(values), api, read)

function judgedPairs(pares: Par[], api: string, read?: boolean, counts: object = {}) {
  return verdictOf(
    {
      api,
      pares,
      resumo: summarizePairs(pares, 'mediana'),
      estabilidade: pairStability(pares),
      equivalencia: { comparadas: 10, iguais: 10, diferencas: [], da_api: 10 },
      consultas: null,
      ...counts,
      ...(read === undefined ? {} : { leitura_conferida: read }),
    } as unknown as Parameters<typeof verdictOf>[0],
    { erroMaximoPercentual: 1 },
  )
}

test('the typical time decides a quick proof and few calls are enough', () => {
  const pares = pairs(steady)
  assert.equal(chooseMeasure(pares.map((pair) => pair.original)), 'mediana')
  assert.equal(summarizePairs(pares, 'mediana').original_ms, 1710)
  assert.equal(judged(steady, 'GET /x').situacao, 'comprovado')
})

test('a k6 round in the middle never lets the typical time decide', () => {
  const { teste, ...loaded } = round(100)
  assert.equal(teste, QUICK_TEST)
  assert.equal(chooseMeasure([round(100), loaded]), 'p95')
})

test('one pair against the change, or a gain below the noise, is not proven', () => {
  const lost: [number, number][] = [...steady.slice(0, 4), [1710, 1800]]
  assert.notEqual(judged(lost, 'GET /x').situacao, 'comprovado')
  // The original oscillates 20% between odd and even pairs, so 15% proves nothing.
  const noisy: [number, number][] = [
    [1000, 850],
    [1200, 1020],
    [1000, 850],
    [1200, 1020],
    [1000, 850],
  ]
  assert.notEqual(judged(noisy, 'GET /x').situacao, 'comprovado')
})

test('a POST is proven only when it was checked to be a read', () => {
  assert.notEqual(judged(steady, 'POST /reports').situacao, 'comprovado')
  assert.equal(judged(steady, 'POST /reports', true).situacao, 'comprovado')
})

test('a gain that only the repeated call shows is not proven', () => {
  const pares = pairs(steady).map((pair) => ({
    ...pair,
    alterada: { ...round(4), primeira_ms: 2600 },
  }))
  const verdict = judgedPairs(pares, 'GET /x')
  assert.equal(verdict.situacao, 'inconclusivo')
  assert.match(verdict.motivos[0]!, /primeira chamada.*pode ser um cache/)
  const { primeira_ms: first, ...unknown } = round(830)
  assert.ok(first)
  const missing = pairs(steady).map((pair) => ({ ...pair, alterada: unknown }))
  assert.match(judgedPairs(missing, 'GET /x').motivos[0]!, /não foi gravado/)
})

test('a cache is found by the queries even when the first call was faster by luck', () => {
  const pares = pairs(steady)
  const counts = {
    consultas_totais: { original: [1], alterada: [0] },
    consultas_na_primeira_chamada: { original: 1, alterada: 1 },
  }
  const verdict = judgedPairs(pares, 'GET /x', undefined, counts)
  assert.equal(verdict.situacao, 'inconclusivo')
  assert.match(verdict.motivos[0]!, /só a repetição faz menos/)
  const real = { ...counts, consultas_na_primeira_chamada: { original: 1, alterada: 0 } }
  assert.equal(judgedPairs(pares, 'GET /x', undefined, real).situacao, 'comprovado')
})

test('a declared read that writes is refused, and only it is watched', async () => {
  let transaction = 7
  const read = () => String(transaction)
  const writes = () => Promise.resolve(++transaction)
  const report = { metodo: 'POST', caminho: '/reports', leitura: true }
  await assert.rejects(refusingWrites(report, read, writes), /gravou ou travou registros/)
  assert.equal(await refusingWrites(report, read, () => Promise.resolve('ok')), 'ok')
  await refusingWrites({ metodo: 'POST', caminho: '/orders' }, read, writes)
})

test('an API with one call that writes is not a declared read', () => {
  const file = (second: object) =>
    parseProbeFile({
      requisicoes: [
        { metodo: 'POST', caminho: '/reports', leitura: true },
        { metodo: 'POST', caminho: '/reports', ...second },
      ],
    })
  assert.equal(declaredRead(file({ leitura: true }), 'POST /reports'), true)
  assert.equal(declaredRead(file({}), 'POST /reports'), false)
  assert.equal(declaredRead(parseProbeFile({ requisicoes: [{ caminho: '/x' }] }), 'GET /x'), false)
})

test('the timed call is the first read of the measured API', () => {
  const file = parseProbeFile({
    requisicoes: [
      { caminho: '/other' },
      { metodo: 'POST', caminho: '/reports', corpo: { size: 1 } },
      { metodo: 'POST', caminho: '/reports', corpo: { size: 2 }, leitura: true },
    ],
  })
  assert.deepEqual(timedRequest(file, 'POST /reports').corpo, { size: 2 })
  assert.throws(() => timedRequest(file, 'POST /orders'), /"leitura": true/)
  assert.throws(
    () => parseProbeFile({ requisicoes: [{ caminho: '/a', leitura: 'sim' }] }),
    /leitura precisa ser true ou false/,
  )
})

test('a slow API stops at three calls and a fast one goes on', () => {
  assert.equal(enoughCalls(3, 14_000), false)
  assert.equal(enoughCalls(3, 15_000), true)
  assert.equal(enoughCalls(2, 30_000), false)
  assert.equal(enoughCalls(6, 4_000), false)
  assert.equal(enoughCalls(6, 5_000), true)
})

test('failed calls are counted as errors', () => {
  const metrics = metricsOf([30, 10, 20, 40], 1, 2000)
  assert.equal(metrics.mediana_ms, 25)
  assert.equal(metrics.maximo_ms, 40)
  assert.equal(metrics.erros_percentual, 25)
  assert.equal(metrics.conferencias_percentual, 75)
  assert.equal(metrics.requisicoes_por_segundo, 2)
})

test('a round leaves out the first call and writes the summary the report reads', async (t) => {
  let calls = 0
  const server = createServer((_, reply) => {
    calls++
    setTimeout(() => reply.end('{}'), calls === 1 ? 1500 : 5)
  })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  t.after(() => server.close())
  const root = mkdtempSync(join(tmpdir(), 'qa-perf-quick-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  const file = parseProbeFile({ requisicoes: [{ caminho: '/x' }] })
  const input = {
    calls: { file, request: timedRequest(file, 'GET /x') },
    base: `http://127.0.0.1:${address.port}`,
    env: {},
    dir: join(root, 'r1'),
    rps: 2,
    timeoutMs: 60_000,
  }
  const { metrics, summaryFile } = await runQuick(input)
  assert.equal(metrics.respostas, calls - 1)
  assert.ok(metrics.respostas >= 6)
  assert.ok(metrics.maximo_ms < 1000)
  assert.ok(metrics.primeira_ms! >= 1400)
  assert.equal(
    parseSummary(JSON.parse(readFileSync(summaryFile, 'utf8'))).mediana_ms,
    metrics.mediana_ms,
  )
  await assert.rejects(runQuick({ ...input, timeoutMs: -1 }), /limite de minutos/)
})

test('a call works after a pause longer than the backend keeps a connection', async (t) => {
  const headers: (string | undefined)[] = []
  const server = createServer((received, reply) => {
    headers.push(received.headers.connection)
    reply.end('{}')
  })
  server.keepAliveTimeout = 50
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  t.after(() => server.close())
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  const url = `http://127.0.0.1:${address.port}/x`
  assert.equal((await request({ url })).status, 200)
  // Blocks the event loop, as reading a plan does, so the closed connection is not noticed.
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1500)
  assert.equal((await request({ url })).status, 200)
  assert.deepEqual(headers, ['close', 'close'])
})
