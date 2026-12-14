import assert from 'node:assert/strict'
import { existsSync, linkSync, mkdtempSync, readFileSync, rmSync, unlinkSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test, { type TestContext } from 'node:test'
import { pathToFileURL } from 'node:url'

import { chromium } from 'playwright'

import { main } from '../../src/cli.js'
import type { ExperimentStep, Observation } from '../../src/contracts/planning.js'
import { digest, read, save, withRun } from '../../src/core/store.js'
import { experiment } from '../../src/modules/investigation.js'
import { port, present } from '../support/fixtures.js'

const finding = {
  title: 'Saldo após reserva',
  run: 'E1',
  steps: 'Consultar saldo',
  source: 'Manual § 2',
  expected: '5 unidades',
  observed: '4 unidades',
  alternative: 'Reserva prévia',
  impact: 'Falta uma unidade',
}
const input = (findings: object[]) => ({
  summary: 'Resultado',
  discarded: [],
  limitations: [],
  findings,
})
const guide = {
  setup: 'Item 7, sem reserva anterior',
  rule: 'O saldo inicial é preservado',
  severity: 'alta',
  control: 'Compare outro item sem reserva',
  database: { run: 'E1', step: 1, idColumn: 'id' },
  steps: [
    {
      title: 'Abra o item',
      kind: 'row',
      screen: 'Itens',
      target: 'Item 7',
      at: 2,
      fields: [['Quantidade', '5']],
      instruction: 'Clique em Item 7',
      expected: 'Ficha aberta',
    },
    {
      title: 'Consulte o saldo',
      kind: 'read',
      at: 3,
      instruction: 'Confira a quantidade',
      expected: '5 unidades',
    },
  ],
}
function fixture(t: TestContext, extra: Record<string, unknown> = {}) {
  const root = mkdtempSync(join(tmpdir(), 'qa-guide-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  save(join(root, 'mission.json'), {
    version: 'A',
    mode: 'explore',
    prompt: 'Saldo',
    environment: 'lab',
    authorized: true,
    url: 'http://127.0.0.1:3333',
    ...extra,
  })
  type Results = {
    run: { status: string; error?: { step: number } }
    close: { report: string; guides: string[] }
    dashboard: { path: string }
  }
  const call = async <Command extends keyof Results>(cmd: Command, data?: object) => {
    if (!data) return main<Results[Command]>(root, [cmd])
    save(join(root, 'input.json'), data)
    return main<Results[Command]>(root, [cmd, join(root, 'input.json')])
  }
  return { root, call, file: (name: string) => join(root, '.qa', name) }
}

test('renders a dark guide per finding with illustration, a real query, printing and local validation', async (t) => {
  const server = createServer((req, res) =>
    res.end(
      '<button onclick="document.querySelector(\'output\').textContent=4">Item 7</button><output></output>',
    ),
  )
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok))
  t.after(() => {
    server.close()
  })
  const { root, call, file } = fixture(t, {
    url: 'http://127.0.0.1:' + port(server),
    database: { path: 'qa.sqlite', tables: { items: ['id', 'category'] } },
  })
  const path = join(root, 'qa.sqlite')
  const db = new DatabaseSync(path)
  db.exec(
    "CREATE TABLE items (id INTEGER, category TEXT); INSERT INTO items VALUES (7,'private-example')",
  )
  db.close()
  const before = digest(readFileSync(path))
  const result = await call('run', {
    ...finding,
    hypothesis: 'Saldo do produto',
    steps: [
      {
        action: 'database',
        table: 'items',
        columns: ['id', 'category'],
        where: { category: 'private-example' },
      },
      { action: 'click', target: { role: 'button', name: 'Item 7' } },
      { action: 'text', target: { css: 'output' }, saveAs: 'stock' },
      { action: 'assert', actual: { ref: 'stock' }, operator: 'equals', expected: '5' },
    ],
  })
  assert.equal(result.status, 'failed', JSON.stringify(result.error))
  assert.equal(result.error?.step, 4)
  assert.equal(digest(readFileSync(path)), before)
  const guide2 = { ...guide, setup: 'Outro registro' }
  const unsafe = '</script><script>window.extra=true</script>'
  const closed = await call(
    'close',
    input([
      { ...finding, guide, title: unsafe },
      { ...finding, guide: guide2 },
    ]),
  )
  assert.deepEqual(closed.guides, [file('F1.html'), file('F2.html')])
  assert.match(readFileSync(closed.report, 'utf8'), /href="F2.html"/)
  await call('dashboard')
  assert.match(readFileSync(file('dashboard.html'), 'utf8'), /href="F1.html"/)
  const first = readFileSync(present(closed.guides[0]), 'utf8')
  assert.doesNotMatch(first, /private-example|Outro registro|<script>window.extra/)
  assert.match(first, /SELECT "id", "category"/)
  assert.match(first, /Identificadores sintéticos sugeridos/)
  const sealed = digest(readFileSync(file('report.json')))
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage({ colorScheme: 'light' })
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('request', (r) => {
    if (!r.url().startsWith('file:')) errors.push(r.url())
  })
  await page.goto(pathToFileURL(present(closed.guides[0])).href)
  assert.equal(await page.locator('h1').innerText(), unsafe)
  assert.equal(
    await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme),
    'dark',
  )
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: 820 })
    await page.click('#reset')
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width)
    await page.click('#zoom')
    await page.click('dialog .target')
    await page.click('#dismiss')
    assert.match(await page.innerText('#count'), /2 DE 3/i)
    await page.click('#next')
    assert.match(await page.innerText('#count'), /3 DE 3/i)
    await page.click('#next')
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'outcome')
  }
  await page.selectOption('#outcome', { label: 'Reproduzi o bug' })
  await page.fill('#notes', 'Confirmação local')
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('form button')])
  assert.match(readFileSync(await download.path(), 'utf8'), /Confirmação local/)
  await page.emulateMedia({ media: 'print' })
  assert.equal(await page.locator('.visual .frame:visible').count(), 3)
  assert.equal(
    await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme),
    'dark',
  )
  assert.deepEqual(errors, [])
  assert.equal(digest(readFileSync(file('report.json'))), sealed)
  assert.equal(existsSync(file('reviews.json')), false)
})

const simulate = (root: string, steps: ExperimentStep[], observations: Observation[]) =>
  withRun(root, 'run', (ctx) =>
    experiment(ctx, { ...finding, hypothesis: 'Saldo', steps }, async () => ({
      status: 'passed',
      observations,
    })),
  )

test('rejects a legacy contract, missing access, missing findings and invalid destinations before sealing', async (t) => {
  const { root, call, file } = fixture(t)
  await simulate(root, [{ action: 'snapshot' }], [{ step: 1, action: 'snapshot' }])
  const other = join(root, 'other')
  save(other, { user: true })
  linkSync(other, file('F1.html'))
  await assert.rejects(call('close', input([finding])), /Saída de QA/)
  assert.equal(existsSync(file('report.json')), false)
  assert.deepEqual(read(other), { user: true })
  unlinkSync(file('F1.html'))
  await assert.rejects(call('close', input([{ ...finding, guide }])), /observação|autorizada/)
  await assert.rejects(
    call('close', input([{ ...finding, guide: { database: guide.database } }])),
    /autorizada/,
  )
  const { guides } = await call('close', input([finding]))
  const source = readFileSync(present(guides[0]), 'utf8')
  assert.match(source, /Sem autorização para ler/)
  assert.match(source, /Consultar saldo/)
  assert.doesNotMatch(source, /class="target /)
  const empty = fixture(t)
  assert.deepEqual((await empty.call('close', input([]))).guides, [])
})

test('the read must exist in the intact plan and may return zero candidates', async (t) => {
  const { root, file, call } = fixture(t, {
    database: { path: 'empty.db', tables: { items: ['id'] } },
  })
  const step = { action: 'database', table: 'items', columns: ['id'], where: { id: 7 } }
  await simulate(
    root,
    [step],
    [{ step: 1, action: 'database', value: { rows: [], hasMore: false } }],
  )
  await simulate(root, [{ action: 'api', url: '/items' }], [{ step: 1, action: 'api' }])
  const end = (database: typeof guide.database) =>
    call('close', input([{ ...finding, run: 'E2', guide: { database } }]))
  await assert.rejects(end({ ...guide.database, step: 2 }), /consulta SQLite/)
  await assert.rejects(end({ ...guide.database, idColumn: 'category' }), /idColumn/)
  const plan = read<Record<string, unknown>>(file('E1/plan.json'))
  save(file('E1/plan.json'), { ...plan, steps: [] })
  await assert.rejects(end(guide.database), /Evidência alterada/)
  save(file('E1/plan.json'), plan)
  const { guides } = await end(guide.database)
  assert.match(readFileSync(present(guides[0]), 'utf8'), /Nenhum registro compatível/)
  assert.match(readFileSync(present(guides[0]), 'utf8'), /A interface não foi validada/)
})
