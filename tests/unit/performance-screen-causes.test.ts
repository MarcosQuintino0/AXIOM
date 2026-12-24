import assert from 'node:assert/strict'
import test from 'node:test'

import type { ChamadaDaTela } from '../../src/contracts/screen-measure.js'
import { findLeads } from '../../src/modules/performance/screen/measure/causes.js'
import { hotFunctions } from '../../src/modules/performance/screen/measure/hot.js'
import type { CauseInput } from '../../src/modules/performance/screen/measure/lead.js'
import { type Report, visitMetrics } from '../../src/modules/performance/screen/measure/metrics.js'

const report = (audits: Report['audits']): Report => ({
  finalDisplayedUrl: 'http://127.0.0.1:1/tela',
  audits,
})

const input = (extra: Partial<CauseInput>): CauseInput => ({
  report: report({}),
  requests: [],
  calls: [],
  maps: [],
  images: [],
  kbps: 10_000,
  ...extra,
})

const texts = (extra: Partial<CauseInput>) => findLeads(input(extra)).map((lead) => lead.text)

const table = (items: unknown[], extra: object = {}) => ({ details: { items, ...extra } })

const call = (path: string, start: number, end: number, after: string | null): ChamadaDaTela => ({
  metodo: 'GET',
  caminho: path,
  consulta: '',
  tipo: 'dados',
  inicio_ms: start,
  fim_ms: end,
  status: 200,
  bytes: 1,
  vezes: 1,
  depois_de: after,
})

test('a chain of queued calls is one line with the most parallel work could save', () => {
  const found = texts({
    calls: [
      call('/a', 0, 300, null),
      call('/b', 310, 500, 'GET /a'),
      call('/c', 510, 600, 'GET /b'),
    ],
  })
  assert.deepEqual(found, [
    'Fila de 3 chamadas: GET /a (300 ms) -> GET /b (190 ms) -> GET /c (90 ms). Em paralelo economizaria no máximo 280 ms; confirme se uma usa o resultado da outra.',
  ])
})

test('a queue with one call per row asks for a batch instead of parallel calls', () => {
  const path = (row: number) => `/itens/${row}/saldo`
  const found = texts({
    calls: [1, 2, 3].map((row) =>
      call(path(row), row * 100, row * 100 + 90, row > 1 ? `GET ${path(row - 1)}` : null),
    ),
  })
  assert.match(
    found[0]!,
    /uma chamada por linha \(GET \/itens\/\{id\}\/saldo\): busque todas em lote/,
  )
  assert.doesNotMatch(found[0]!, /Em paralelo/)
})

test('a shift names the unsized image and the content inserted above, once per element', () => {
  const item = (score: number, cause?: string) => ({
    node: { selector: 'main > section > figure.grafico' },
    score,
    ...(cause
      ? { subItems: { items: [{ cause, extra: { selector: 'section > img.faixa' } }] } }
      : {}),
  })
  const [first, ...others] = texts({
    report: report({
      'layout-shifts': table([item(0.05, 'Unsized image element'), item(0.03)]),
    }),
    shifts: [{ moved: 'section > figure.grafico', inserted: 'main > aside.aviso', score: 0.03 }],
  })
  assert.equal(others.length, 0)
  assert.match(first!, /0,080, 2 vezes/)
  assert.match(
    first!,
    /imagem sem largura e altura section > img\.faixa; main > aside\.aviso inserido acima/,
  )
})

test('noise is dropped: short blocking, tiny css and the framework runtime', () => {
  const found = texts({
    report: report({
      'long-tasks': table([{ url: 'http://h/a.js', duration: 90, startTime: 1 }]),
      'render-blocking-insight': table([{ url: 'http://h/a.css', wastedMs: 80, totalBytes: 1000 }]),
      'script-treemap-data': {
        details: {
          nodes: [
            {
              name: 'http://h/a.js',
              resourceBytes: 200_000,
              children: [{ name: 'node_modules/react-dom/index.js', resourceBytes: 200_000 }],
            },
          ],
        },
      },
    }),
  })
  assert.deepEqual(found, [])
})

test('a task that is mostly layout is said to be drawing', () => {
  const found = texts({
    report: report({
      'long-tasks': table([{ url: 'http://h/page', duration: 240, startTime: 3000 }], {
        debugData: { tasks: [{ urlIndex: 0, startTime: 3000, styleLayout: 180 }] },
      }),
    }),
  })
  assert.match(found[0]!, /calculando o desenho/)
})

/** Published line 0 of the bundle maps to line 2 of the source, inside `saldo`. */
const map = {
  scriptUrl: 'http://h/a.js',
  map: {
    version: 3,
    sources: ['../../src/dominio/conta.ts'],
    names: [],
    sourcesContent: [
      'const zero = 0\nexport function saldo() {\n  return lista.filter(x => x)\n}\n',
    ],
    mappings: 'AAEA',
  },
}

const sampled = (url: string) => [
  {
    name: 'ProfileChunk',
    id: '0x1',
    pid: 1,
    args: {
      data: {
        cpuProfile: {
          nodes: [
            { id: 1, callFrame: { functionName: 'b', url, lineNumber: 0, columnNumber: 0 } },
            { id: 2, parent: 1, callFrame: { functionName: 'Date' } },
          ],
          samples: [1, 2],
        },
        timeDeltas: [100_000, 200_000],
      },
    },
  },
]

test('a frame outside the source map is skipped instead of breaking the report', () => {
  const trace = sampled('http://h/a.js')
  const nodes = trace[0]!.args.data.cpuProfile.nodes
  Object.assign(nodes[0]!.callFrame, { lineNumber: 40 })
  const bare = { ...map, map: { ...map.map, mappings: '' } }
  assert.deepEqual(hotFunctions(trace, [bare]), [])
})

test('processor samples, native work included, are charged to the product function', () => {
  assert.deepEqual(hotFunctions(sampled('http://h/a.js'), [map]), [
    { name: 'saldo', file: 'src/dominio/conta.ts', ms: 300 },
  ])
  assert.deepEqual(hotFunctions(sampled('http://h/other.js'), [map]), [])
})

test('without the Lighthouse value, blocked time is added up from the tasks after the paint', () => {
  const audits = {
    'first-contentful-paint': { numericValue: 100 },
    'main-thread-tasks': table([
      { startTime: 0, duration: 90 },
      { startTime: 80, duration: 100 },
      { startTime: 500, duration: 250 },
    ]),
  }
  assert.equal(visitMetrics(report(audits), []).tela_travada_ms, 230)
})
