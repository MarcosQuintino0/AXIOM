import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import {
  apiCalls,
  bytesByType,
  maxConcurrent,
} from '../../src/modules/performance/screen/measure/calls.js'
import { findLeads } from '../../src/modules/performance/screen/measure/causes.js'
import {
  assertLocalVersion,
  remoteHosts,
} from '../../src/modules/performance/screen/measure/local-only.js'
import {
  medianMetrics,
  readyTime,
  type Report,
  visitMetrics,
} from '../../src/modules/performance/screen/measure/metrics.js'
import {
  type NetRequest,
  readNetwork,
} from '../../src/modules/performance/screen/measure/netlog.js'
import { renderCauses } from '../../src/modules/performance/screen/measure/render.js'
import { visitProblem } from '../../src/modules/performance/screen/measure/round.js'
import {
  importersOf,
  libraryOf,
  sourceParts,
} from '../../src/modules/performance/screen/measure/sources.js'
import { splitTime, union } from '../../src/modules/performance/screen/measure/split.js'
import { deepMask } from '../../src/modules/performance/screen/measure/store.js'
import {
  parseMeasureScript,
  parseScreenScript,
} from '../../src/modules/performance/screen/script.js'
import { loadScreenMission } from '../../src/modules/performance/shared/screen-mission.js'

const request = (extra: Partial<NetRequest>): NetRequest => ({
  url: 'http://127.0.0.1:1/x',
  method: 'GET',
  type: 'Fetch',
  start: 0,
  headers: null,
  end: 100,
  status: 200,
  bytes: 10,
  responseHeaders: {},
  cached: false,
  ...extra,
})

const page = request({ type: 'Document', url: 'http://127.0.0.1:1/tela', headers: 50, end: 60 })

const report = (audits: Report['audits'] = {}): Report => ({
  finalDisplayedUrl: 'http://127.0.0.1:1/tela',
  audits,
})

const table = (items: unknown[]) => ({ details: { items } })

test('the protocol log gives times from the document, redirects as separate hops and cache', () => {
  const sent = (id: string, url: string, timestamp: number, extra = {}) => ({
    method: 'Network.requestWillBeSent',
    params: {
      requestId: id,
      timestamp,
      type: 'Document',
      request: { url, method: 'GET' },
      ...extra,
    },
  })
  const requests = readNetwork([
    sent('1', 'http://a/old', 10),
    sent('1', 'http://a/new', 10.1, { redirectResponse: { status: 302, encodedDataLength: 7 } }),
    {
      method: 'Network.responseReceived',
      params: {
        requestId: '1',
        timestamp: 10.2,
        response: { status: 200, headers: { 'Content-Encoding': 'gzip' } },
      },
    },
    {
      method: 'Network.loadingFinished',
      params: { requestId: '1', timestamp: 10.3, encodedDataLength: 99 },
    },
    sent('2', 'data:text/plain,x', 10.3),
    sent('3', 'http://a/app.js', 10.4),
    { method: 'Network.requestServedFromCache', params: { requestId: '3' } },
  ])
  assert.deepEqual(
    requests.map((item) => [item.url, item.start, item.end, item.status, item.bytes]),
    [
      ['http://a/old', 0, 100, 302, 7],
      ['http://a/new', 100, 300, 200, 99],
      ['http://a/app.js', 400, null, null, 0],
    ],
  )
  assert.equal(requests[1]!.responseHeaders['content-encoding'], 'gzip')
  assert.equal(requests[2]!.cached, true)
})

test('the union merges overlaps, keeps gaps and clips to the limit', () => {
  assert.deepEqual(
    union(
      [
        [50, 80],
        [-10, 20],
        [10, 30],
        [30, 40],
        [90, 200],
      ],
      100,
    ),
    [
      [0, 40],
      [50, 80],
      [90, 100],
    ],
  )
})

test('the time split counts simultaneous work once and adds up to the total', () => {
  const requests = [
    page,
    // Two calls at once, one of them ending after the data was ready.
    request({ start: 100, end: 400 }),
    request({ start: 150, end: 2000 }),
    request({ type: 'Script', start: 60, end: 500 }),
  ]
  const split = splitTime(1000, requests, [
    [80, 120],
    [300, 350],
  ])
  assert.deepEqual(split, {
    total_ms: 1000,
    esperando_servidor_ms: 50 + 900,
    executando_e_desenhando_ms: 20,
    baixando_arquivos_ms: 30,
    outro_ms: 0,
  })
})

test('gaps are reported as other and an unfinished call does not count as waiting', () => {
  const split = splitTime(500, [page, request({ start: 100, end: null })], [])
  assert.deepEqual(split, {
    total_ms: 500,
    esperando_servidor_ms: 50,
    executando_e_desenhando_ms: 0,
    baixando_arquivos_ms: 10,
    outro_ms: 440,
  })
})

test('calls list repeats, possible queues and concurrency without assuming a path prefix', () => {
  const calls = apiCalls([
    page,
    request({ url: 'http://127.0.0.1:1/dados?a=1', start: 100, end: 200 }),
    request({ url: 'http://127.0.0.1:1/outros', start: 210, end: 300 }),
    request({ url: 'http://127.0.0.1:1/dados?a=1', start: 215, end: 250 }),
    request({ type: 'Image', url: 'http://127.0.0.1:1/i.png', start: 1, end: 9 }),
  ])
  assert.deepEqual(
    calls.map((call) => [call.tipo, call.caminho, call.vezes, call.depois_de]),
    [
      ['documento', '/tela', 1, null],
      ['dados', '/dados', 2, null],
      ['dados', '/outros', 1, 'GET /dados?a=1'],
      ['dados', '/dados', 2, 'GET /dados?a=1'],
    ],
  )
  assert.equal(maxConcurrent(calls), 2)
  assert.equal(bytesByType([page, request({ type: 'Image', bytes: 5 })]).total, 15)
})

test('a value the screen never produced stays null, never zero', () => {
  const metrics = visitMetrics(report({ 'largest-contentful-paint': {} }), [page])
  assert.equal(metrics.conteudo_principal_ms, null)
  assert.equal(metrics.dados_prontos_ms, null)
  assert.equal(medianMetrics([metrics, metrics]).tela_travada_ms, null)
  const marked = report({ 'user-timings': table([{ name: 'qa:dados-prontos', startTime: 12.4 }]) })
  assert.equal(readyTime(marked), 12)
})

test('a visit that ends on another page or without the mark gives no number', () => {
  const expected = new URL('http://127.0.0.1:1/tela')
  assert.equal(visitProblem(report(), [page], expected, 10), undefined)
  const login = { ...report(), finalDisplayedUrl: 'http://127.0.0.1:1/entrar' }
  assert.match(visitProblem(login, [page], expected, 10)!, /login/)
  assert.match(visitProblem(report(), [page], expected, null)!, /pronto/)
  const failed = [request({ type: 'Document', status: 500 })]
  assert.match(visitProblem(report(), failed, expected, 10)!, /500/)
})

test('source maps name the library and who imports it', () => {
  assert.equal(libraryOf('../../node_modules/@a/b/index.js'), '@a/b')
  assert.equal(libraryOf('webpack:///./src/a.ts'), null)
  const parts = sourceParts({
    name: 'http://a/app.js',
    resourceBytes: 100,
    children: [
      {
        name: 'node_modules/pesada',
        resourceBytes: 70,
        children: [{ name: 'a.js', resourceBytes: 70, unusedBytes: 50 }],
      },
      { name: 'src/tela.ts', resourceBytes: 30 },
    ],
  })
  assert.deepEqual(
    parts.map((part) => [part.name, part.library, part.bytes, part.unused]),
    [
      ['pesada', true, 70, 50],
      ['src/tela.ts', false, 30, 0],
    ],
  )
  const maps = [
    {
      scriptUrl: 'http://a/app.js',
      map: { sources: ['../src/tela.ts'], sourcesContent: ["import x from 'pesada/sub'"] },
    },
  ]
  assert.deepEqual(importersOf('pesada', maps), ['src/tela.ts'])
  assert.deepEqual(importersOf('pesa', maps), [])
})

test('leads are ordered by estimated gain and work without source maps', () => {
  const input = {
    report: report({
      'unused-javascript': table([
        { url: 'http://a/app.js', totalBytes: 100_000, wastedBytes: 80_000 },
      ]),
      'layout-shifts': table([
        { node: { selector: '#g' }, score: 0.05 },
        { node: { selector: '#g' }, score: 0.05 },
      ]),
      'long-tasks': table([{ url: 'http://a/app.js', duration: 2000, startTime: 105 }]),
    }),
    requests: [request({ type: 'Image', url: 'http://a/f.png', bytes: 500_000, end: 10 })],
    calls: apiCalls([page, request({ start: 0, end: 100 })]),
    maps: [],
    images: [
      {
        src: 'http://a/f.png',
        displayedWidth: 100,
        displayedHeight: 100,
        naturalDimensions: { width: 2000, height: 2000 },
      },
    ],
    kbps: 10_240,
  }
  const texts = findLeads(input).map((lead) => lead.text)
  assert.match(texts[0]!, /logo depois da resposta de GET \/x/)
  assert.ok(texts.some((text) => /Sem mapa de código/.test(text)))
  assert.equal(texts.filter((text) => text.startsWith('Tela pulando')).length, 1)
  assert.ok(texts.some((text) => text.startsWith('Imagem f.png')))
})

test('the causes file stays short whatever the number of leads', () => {
  const record = {
    nome: 'T',
    perfil: 'computador',
    divisao_mediana: { primeira: null, retorno: null },
  }
  const leads = Array.from({ length: 80 }, (_, index) => ({ impact: index, text: 'pista' }))
  const text = renderCauses(record as never, leads, false)
  assert.ok(text.split('\n').length <= 40)
  assert.match(text, /não publica mapa de código/)
})

test('a version pointing to a database or service elsewhere is refused without showing secrets', () => {
  const version = (ambiente: Record<string, string>) => ({
    descricao: 'd',
    pasta: 'p',
    comando: ['run'],
    ambiente,
  })
  assert.deepEqual(
    remoteHosts(
      'jdbc:postgresql://127.0.0.1:5432/x redis://localhost jdbc:sqlite:file.db file:///tmp/a',
    ),
    [],
  )
  for (const url of [
    'jdbc:postgresql://db.example:5432/x',
    'jdbc:oracle:thin:@db.example:1521:x',
    'postgres://u:segredo@db.example/x',
    'mongodb://localhost,db.example/x',
    'https://db.example/api',
  ])
    assert.throws(
      () => assertLocalVersion('versoes.a', version({ URL: url })),
      (error: Error) => error.message.includes('db.example') && !error.message.includes('segredo'),
      url,
    )
})

test('secrets and personal data are masked everywhere inside a value', () => {
  const value = { a: ['token segredo123', { b: 'x@y.com', n: 3 }] }
  assert.deepEqual(deepMask(value, ['segredo123']), { a: ['token ***', { b: '***', n: 3 }] })
})

test('the measuring script needs no api and validates profile, checks and states', () => {
  const base = { nome: 'T', caminho: '/t', pronto: '#a' }
  assert.equal(parseMeasureScript(base).perfil, 'computador')
  assert.throws(() => parseScreenScript(base), /api precisa/)
  const full = parseMeasureScript({
    ...base,
    perfil: 'celular',
    conferir: [{ nome: 'c', passos: [{ clicar: '#g' }] }],
    estados: [{ nome: 'e', api: 'GET /x', status: 500, esperar: '.a' }],
  })
  assert.equal(full.estados.length, 1)
  assert.throws(
    () =>
      parseMeasureScript({
        ...base,
        perfil: 'tv',
        conferir: [{ nome: 'c', passos: [{ voar: 1 }] }],
        estados: [{ nome: 'e', api: 'x', esperar: '.a' }],
      }),
    (error: Error) =>
      /perfil/.test(error.message) &&
      /passos\[0\]/.test(error.message) &&
      /estados\[0\]\.api/.test(error.message),
  )
})

test('a mission with only product, authorization, sources and screens is enough', (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'qa-tela-'))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  mkdirSync(join(folder, 'app'))
  const mission = {
    produto: 'Loja',
    autorizacao: { responsavel: 'r', inicio: '2026-01-01', fim: '2026-12-31' },
    fontes: ['app'],
    telas: { local: { endereco: 'http://127.0.0.1:9' } },
    frontend: {
      ambiente: 'local',
      versoes: { original: { descricao: 'd', pasta: 'app', comando: ['node'] } },
    },
  }
  writeFileSync(join(folder, 'm.json'), JSON.stringify(mission))
  const loaded = loadScreenMission('m.json', folder, new Date('2026-06-01'))
  assert.equal(loaded.mission.api, undefined)
  writeFileSync(
    join(folder, 'm.json'),
    JSON.stringify({
      ...mission,
      frontend: {
        ambiente: 'local',
        versoes: { alterada: { descricao: 'd', pasta: 'app', comando: ['node'] } },
      },
    }),
  )
  assert.throws(
    () => loadScreenMission('m.json', folder, new Date('2026-06-01')),
    /fora das fontes/,
  )
  assert.throws(() => loadScreenMission('m.json', folder, new Date('2027-06-01')), /venceu/)
})
