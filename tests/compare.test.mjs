import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { save, withRun } from '../src/core/store.mjs'
import { compare } from '../src/modules/compare.mjs'
import { compareObservations, validateChecks } from '../src/modules/compare-observations.mjs'
import { experiment } from '../src/modules/investigation.mjs'
import { remaining } from '../src/modules/planning.mjs'
import { runExperiment } from '../src/tools/browser.mjs'
import { decodeScreenshot } from '../src/tools/visual-diff.mjs'

const fixture = { id: 'inventory', setup: 'Carga sintética independente e estática', synthetic: true, isolated: true,
  preconditions: [{ step: 1, path: ['body', 'seed'], equals: 'inventory' }] }

async function serve(t, version) {
  const next = version === 'v2'
  const server = createServer((req, res) => {
    if (req.url === '/version' || req.url === '/stock') {
      res.setHeader('content-type', 'application/json')
      res.end(JSON.stringify(req.url === '/version' ? { build: version } : { seed: 'inventory', level: next ? 4 : 5 }))
    } else if (req.url === '/export') {
      res.writeHead(200, { 'content-type': 'text/csv', 'content-disposition': 'attachment; filename=stock.csv' })
      res.end(`sku,level\na,${next ? 4 : 5}\n`)
    } else {
      res.setHeader('content-type', 'text/html; charset=utf-8')
      res.end(`<!doctype html><title>Estoque</title><style>
        body { margin:0; }
        #swatch { position:absolute; width:40px; height:30px; left:10px; top:10px; background:${next ? '#00f' : '#f00'}; }
        main { padding-top:65px; }
        @media (max-width:499px) { main { width:${next ? '460px' : '100%'}; } }
        </style><div id="swatch"></div><main><h1>${next ? 'Itens' : 'Estoque'}</h1>
        <a href="/export" download="stock.csv">Baixar</a></main>`)
    }
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise(resolve => server.close(resolve)))
  return `http://127.0.0.1:${server.address().port}/`
}

function sqlite(file, qty) {
  const db = new DatabaseSync(file)
  try {
    db.exec('CREATE TABLE items (id INTEGER, qty INTEGER)')
    db.prepare('INSERT INTO items VALUES (?, ?)').run(1, qty)
  } finally {
    db.close()
  }
}

async function workspace(t) {
  const root = await mkdtemp(join(tmpdir(), 'qa-comparison-'))
  t.after(async () => rm(root, { recursive: true, force: true }))
  const [baselineUrl, candidateUrl] = await Promise.all([serve(t, 'v1'), serve(t, 'v2')])
  const candidate = { version: 'v2', url: candidateUrl }
  const mission = { url: baselineUrl, version: 'v1', environment: 'lab', authorized: true, mode: 'ticket', prompt: 'Estoque local',
    comparison: { targets: [{ ...candidate, databasePath: 'candidate.sqlite' }], fixtures: ['inventory'],
      versionCheck: { url: '/version', path: ['build'] } },
    database: { path: 'baseline.sqlite', tables: { items: ['id', 'qty'] } },
    budget: { maxRuns: 12, maxSteps: 150, maxMinutes: 5 } }
  sqlite(join(root, 'baseline.sqlite'), 5)
  sqlite(join(root, 'candidate.sqlite'), 5)
  save(join(root, 'mission.json'), mission)
  return { root, baselineUrl, candidate, mission }
}

test('compara um replay real em duas larguras e situa diferenças por camada', async t => {
  const { root, baselineUrl, candidate } = await workspace(t)
  const steps = [
    { action: 'api', url: new URL('/stock', baselineUrl).href },
    { action: 'text', target: 'h1' },
    { action: 'download', target: { role: 'link', name: 'Baixar' } },
    { action: 'database', table: 'items', columns: ['qty'], where: { id: 1 } },
    { action: 'geometry', target: 'main' },
  ]
  const original = await withRun(root, 'run', ctx => experiment(ctx, { steps }, runExperiment))
  assert.equal(original.status, 'passed')
  const output = await withRun(root, 'compare', ctx => compare(ctx, {
    candidate, fixture, replay: original.id,
    viewports: [{ id: 'desktop', width: 600, height: 200 }, { id: 'phone', width: 360, height: 200 }],
    checks: [
      { id: 'api', at: 1, path: ['body', 'level'], rule: { expectation: 'preserve', baseline: 5, source: 'EST-41 saldo' } },
      { id: 'heading', at: 2, rule: { expectation: 'change', baseline: 'Estoque', candidate: 'Itens', source: 'EST-51 texto' } },
      { id: 'csv', at: 3, path: ['rows', 1, 1], rule: { expectation: 'preserve', source: 'EST-41 exportação' } },
      { id: 'db', at: 4, path: ['rows', 0, 'qty'], rule: { expectation: 'preserve', source: 'EST-41 persistência' } },
      { id: 'viewport', at: 5, path: ['outside', 'x'], rule: { expectation: 'preserve', source: 'EST-62 responsividade' } },
      { id: 'aria', at: 'accessibility' },
      { id: 'color', at: 'screenshot', visual: { region: { x: 0, y: 0, width: 60, height: 60 } },
        rule: { expectation: 'preserve', source: 'EST-68 cores' } },
    ],
  }))
  assert.equal(output.id, 'C1')
  assert.equal(output.status, 'regression')
  assert.equal(output.replay.id, 'E1')
  assert.equal(output.identity, 'endpoint')
  assert.equal(output.runs.length, 8)
  assert.ok(output.runs.every(run => run.status === 'passed' && run.artifacts.screenshot.hash && run.artifacts.trace.hash))
  const find = (view, id) => view.observations.find(item => item.id === id)
  const [desktop, phone] = output.viewports
  assert.equal(find(phone, 'api').status, 'regression')
  assert.equal(find(phone, 'heading').status, 'expected-change')
  assert.equal(find(phone, 'csv').status, 'regression')
  assert.equal(find(phone, 'csv').layer, 'csv')
  assert.equal(find(phone, 'db').status, 'unchanged')
  assert.equal(find(phone, 'viewport').status, 'regression')
  assert.equal(find(desktop, 'viewport').status, 'unchanged')
  assert.match(find(phone, 'aria').aria.added.join('\n'), /heading "Itens"/)
  assert.equal(phone.duration.baseline.samples.length, 2)
  const pixels = find(phone, 'color').visual
  assert.equal(pixels.changedPixels, 1200)
  assert.equal(pixels.pixelRatio, 1 / 3)
  assert.deepEqual(pixels.bounds, { x: 10, y: 10, width: 40, height: 30 })
  assert.equal(pixels.regions[0].changedPixels, 1200)
  assert.equal(pixels.candidateNoise, 0)
  const comparisonDir = join(root, '.qa', 'comparisons', 'C1')
  const overlay = await readFile(join(comparisonDir, pixels.difference.path))
  assert.equal(decodeScreenshot(overlay).width, 60)

  const list = await withRun(root, 'compare', ctx => compare(ctx))
  assert.equal(list.comparisons[0].executions, 8)
  const history = await withRun(root, 'compare', ctx => compare(ctx, { id: 'C1' }))
  assert.equal(history.receipt.hash, output.receipt.hash)
  assert.equal(history.request.repeats, 2)
  assert.equal(await withRun(root, 'compare', async ctx => remaining(ctx).runs), 3)
  await writeFile(join(comparisonDir, pixels.difference.path), 'modified')
  await assert.rejects(withRun(root, 'compare', ctx => compare(ctx, { id: 'C1' })), /Evidência alterada/)
})

test('rejeita alvos e massa sem concessão, e replays com resultado adulterado', async t => {
  const { root, baselineUrl, candidate } = await workspace(t)
  let launches = 0
  const run = (ctx, payload) => compare(ctx, payload, () => { launches++ })
  const common = { candidate, fixture, steps: [{ action: 'api', url: '/stock' }] }
  await assert.rejects(withRun(root, 'compare', ctx => run(ctx, { ...common, candidate: { ...candidate, version: 'another' } })), /autorização única/)
  await assert.rejects(withRun(root, 'compare', ctx => run(ctx, { ...common, fixture: { ...fixture, id: 'other' } })), /Massa fora/)
  await assert.rejects(withRun(root, 'compare', ctx => run(ctx, { ...common, candidate: { ...candidate, url: baselineUrl } })), /origens locais distintas/)
  await assert.rejects(withRun(root, 'compare', ctx => run(ctx, { ...common, steps: [{ action: 'api', url: candidate.url }] })), /fora da origem/)
  const original = await withRun(root, 'run', ctx => experiment(ctx, { steps: common.steps }, async () => ({ status: 'passed' })))
  await writeFile(join(root, '.qa', original.id, 'result.json'), '{}')
  await assert.rejects(withRun(root, 'compare', ctx => run(ctx, { candidate, fixture, replay: original.id })), /Evidência alterada/)
  assert.equal(launches, 0)
})

test('separa asserção repetida, valores instáveis e regressão cronometrada', () => {
  const steps = [{ action: 'api', saveAs: 'values' },
    { action: 'assert', actual: { ref: 'values', path: ['body', 'present'] }, operator: 'equals', expected: true }]
  const checks = validateChecks([
    { id: 'assertion', at: 2 },
    { id: 'unstable', at: 1, path: ['body', 'price'], rule: { expectation: 'preserve', source: 'Regra de preço' } },
    { id: 'time', at: 1, timing: { maxIncreaseMs: 10, maxIncreaseRatio: 0.2 }, rule: { expectation: 'preserve', source: 'Prazo local' } },
  ], steps, 3)
  function results(side, prices, durations) {
    return prices.map((price, i) => ({
      side, indexes: [1, 2], artifactsVerified: true, result: {
        status: 'passed', durationMs: 500, observations: [
          { step: 1, action: 'api', durationMs: durations[i], value: { body: { price, present: true } } },
          { step: 2, action: 'assert', value: { actual: true, expected: true, operator: 'equals' } },
        ],
      },
    }))
  }
  const base = results('baseline', [3, 3, 3], [100, 103, 105])
  const candidate = results('candidate', [4, 5, 4], [150, 160, 155])
  const compareGroups = () => compareObservations({ checks, steps, assertionSource: 'Contrato local',
    fixture: { preconditions: [] }, groups: [base, candidate] }).observations
  let rows = compareGroups()
  assert.deepEqual(rows.map(row => row.status), ['unchanged', 'inconclusive', 'regression'])
  assert.equal(rows[2].medianDeltaMs, 52)
  for (const run of candidate) {
    run.result.status = 'failed'
    run.result.observations.pop()
    run.result.error = { step: 2, action: 'assert', actual: false, expected: true, operator: 'equals' }
  }
  rows = compareGroups()
  assert.deepEqual(rows.map(row => row.status), ['regression', 'inconclusive', 'inconclusive'])
  candidate[0].result.unsettledNetwork = [{ session: 'primary' }]
  assert.ok(compareGroups().every(row => row.status === 'inconclusive'))
})
