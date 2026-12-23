import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test, { type TestContext } from 'node:test'

import { chromium, type Page } from 'playwright'

import { renderReports } from '../../src/modules/performance/report/index.js'
import {
  CHANNELS,
  launchDebuggable,
  openNetworkPanel,
} from '../../src/modules/performance/screen/devtools.js'
import { findTimeMark } from '../../src/modules/performance/screen/mark.js'
import {
  fictitiousFindings,
  fictitiousMission,
  recordScreen,
  withScreens,
} from '../support/performance-report.js'
import { requireBrowser } from '../support/performance-screen.js'

/** Three calls of the same path; the measured one is neither the first nor the last row. */
const PAGE = `<script>
fetch('/api/v1/orders?size=10')
  .then(() => fetch('/api/v1/orders?size=100'))
  .then(() => fetch('/api/v1/orders?size=1'))
</script>`

async function site(t: TestContext) {
  const server = createServer((request, response) => {
    const url = request.url!
    if (url.startsWith('/api/'))
      return void setTimeout(() => response.end('[1]'), url.endsWith('=100') ? 150 : 30)
    response.setHeader('content-type', 'text/html')
    response.end(url === '/pedidos' ? PAGE : '')
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`
}

/** Capture the real DevTools list and keep what was measured for the second call. */
async function pictureSecondCall(t: TestContext, origin: string) {
  const chrome = await launchDebuggable()
  t.after(() => chrome.browser.close())
  const context = await chrome.browser.newContext()
  const page = await context.newPage()
  await page.goto(origin + '/blank')
  const api = { rule: 'GET /api/v1/orders', prefix: '' }
  const panel = await openNetworkPanel(chrome, { context, page }, api, 10_000)
  const url = origin + '/api/v1/orders?size=100'
  const last = page.waitForEvent('requestfinished', (request) => request.url().endsWith('=1'))
  await page.goto(origin + '/pedidos')
  await last
  const devtools = chrome.browser.contexts().at(-1)!.pages()[0]!
  const row = devtools.locator(`tr:has(td.name-column[title="${url}"]) td.time-column`)
  const read = () => row.evaluate((cell) => cell.firstChild?.textContent ?? '')
  await row.waitFor()
  let written = await read()
  while (!/\sms$/.test(written)) written = await read()
  const taken = await panel.capture({ url, tempo_ms: Number.parseFloat(written) })
  return { ...taken, cell: (await row.boundingBox())!, time: Number.parseFloat(written) }
}

test('the mark falls on the time of the measured call, among several rows', async (t) => {
  if (!(await requireBrowser(t))) return
  const origin = await site(t)
  const { marca, cell, rede } = await pictureSecondCall(t, origin)
  assert.ok(marca)
  assert.ok(marca.x >= cell.x && marca.x + marca.largura <= cell.x + cell.width + 1)
  assert.ok(marca.y >= cell.y && marca.y + marca.altura <= cell.y + cell.height + 1)
  assert.ok(marca.largura < cell.width / 2, 'the mark is around the text, not the whole cell')
  assert.ok(rede.length > 5000)
})

const rows = (...times: string[]) =>
  `<table style="width:300px">${times
    .map(
      (time) =>
        `<tr><td class="name-column" title="http://a/x">x</td><td class="time-column">${time}</td></tr>`,
    )
    .join('')}</table>`

async function plainPage(t: TestContext): Promise<Page> {
  const browser = await chromium.launch({ channel: CHANNELS[0]! }).catch(() => chromium.launch())
  t.after(() => browser.close())
  return browser.newPage({ viewport: { width: 400, height: 100 } })
}

test('no mark when the row is ambiguous, covered or out of the picture', async (t) => {
  if (!(await requireBrowser(t))) return
  const page = await plainPage(t)
  const call = { url: 'http://a/x', tempo_ms: 62 }
  await page.setContent(rows('62 ms', '90 ms'))
  assert.ok(await findTimeMark(page, call))
  await page.setContent(rows('62 ms', '63 ms'))
  assert.equal(await findTimeMark(page, call), null)
  await page.setContent(rows('90 ms'))
  assert.equal(await findTimeMark(page, call), null)
  await page.setContent(rows('62 ms') + '<div style="position:fixed;inset:0;background:red"></div>')
  assert.equal(await findTimeMark(page, call), null)
  await page.setContent('<div style="height:200px"></div>' + rows('62 ms'))
  assert.equal(await findTimeMark(page, call), null)
})

test('the report draws the circle and keeps the captured print byte for byte', async (t) => {
  if (!(await requireBrowser(t))) return
  const taken = await pictureSecondCall(t, await site(t))
  const root = mkdtempSync(path.join(tmpdir(), 'qa-perf-marked-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const { loaded, findings } = fictitiousMission(root)
  writeFileSync(findings, JSON.stringify(withScreens(fictitiousFindings())))
  const images = { screen: taken.rede, network: taken.rede }
  for (const [id, version, time] of [
    ['pedidos-antes', 'original', 610],
    ['pedidos-depois', 'alterada', 251],
    ['pedidos-rls', null, 905],
  ] as const)
    recordScreen(loaded.dir, {
      id,
      version,
      local: version !== null,
      ...(version === null ? { environment: 'RLS' } : {}),
      times: [time],
      images,
      ...(id === 'pedidos-rls' ? {} : { mark: taken.marca }),
    })
  const files = await renderReports(loaded, findings)
  assert.deepEqual(files.avisos, [])
  const folder = path.join(loaded.dir, 'chamados')
  const read = (name: string) => readFileSync(path.join(folder, 'imagens', name))
  for (const slot of ['antes', 'depois']) {
    assert.ok(read(`PERF-001-${slot}-rede-original.png`).equals(taken.rede))
    assert.ok(!read(`PERF-001-${slot}-rede.png`).equals(taken.rede))
  }
  assert.ok(read('PERF-001-ambiente-antes-rede.png').equals(taken.rede))
  assert.ok(readFileSync(path.join(loaded.dir, 'telas/pedidos-antes/rede.png')).equals(taken.rede))
  const markdown = readFileSync(path.join(folder, 'PERF-001.md'), 'utf8')
  assert.match(markdown, /acrescentados pelo relatório; o print original.*antes-rede-original\.png/)
  const marked = read('PERF-001-depois-rede.png').toString('base64')
  assert.ok(readFileSync(files.painel, 'utf8').includes(marked))
})
