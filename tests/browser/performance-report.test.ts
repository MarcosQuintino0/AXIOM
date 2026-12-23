import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { pathToFileURL } from 'node:url'

import type { Comparacao } from '../../src/contracts/performance.js'
import { renderReports } from '../../src/modules/performance/report/index.js'
import { loadModel } from '../../src/modules/performance/report/model.js'
import { renderPanel } from '../../src/modules/performance/report/panel.js'
import { launchBrowser } from '../../src/modules/performance/report/pdf.js'
import {
  fictitiousFindings,
  fictitiousMission,
  recordScreen,
  recordScreens,
  withScreens,
} from '../support/performance-report.js'

test('writes the dashboard and one ticket in PDF, HTML and Markdown for the proven finding', async (t) => {
  const root = mkdtempSync(path.join(tmpdir(), 'qa-perf-tickets-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const { loaded, findings } = fictitiousMission(root)
  writeFileSync(findings, JSON.stringify(withScreens(fictitiousFindings())))
  recordScreens(loaded.dir)
  const files = await renderReports(loaded, findings)
  for (const file of [files.resultado, files.resumo, files.painel]) assert.ok(existsSync(file))
  assert.deepEqual(
    files.chamados.map((file) => path.basename(file)),
    ['PERF-001.pdf'],
  )
  const pdf = readFileSync(files.chamados[0] ?? '')
  assert.equal(pdf.subarray(0, 5).toString(), '%PDF-')
  const folder = path.join(loaded.dir, 'chamados')
  // The "before" Network print is shown twice and written once.
  assert.equal(readdirSync(path.join(folder, 'imagens')).length, 5)
  const markdown = readFileSync(path.join(folder, 'PERF-001.md'), 'utf8')
  for (const [, image] of markdown.matchAll(/!\[[^\]]*\]\(([^)]+)\)/g))
    assert.ok(existsSync(path.join(folder, image ?? '')), image)
  const html = readFileSync(path.join(folder, 'PERF-001.html'), 'utf8')
  assert.equal(html.match(/src="data:image\/png;base64,/g)?.length, 5)
})

test('keeps the four values of each API on a phone and the whole text on paper', async (t) => {
  const root = mkdtempSync(path.join(tmpdir(), 'qa-perf-phone-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const { loaded, findings } = fictitiousMission(root)
  const panel = renderPanel(await loadModel(loaded, findings))
  const browser = await launchBrowser()
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  await page.setContent(panel)
  const table = page.getByRole('table', { name: 'Resultado de cada API' })
  assert.equal(await table.getByRole('row').count(), 5)
  const box = await table.boundingBox()
  assert.ok(box && box.x >= 0 && box.x + box.width <= 390)
  for (const cell of await table.getByRole('cell').all()) {
    const size = await cell.boundingBox()
    assert.ok(size && size.x + size.width <= 390)
  }
  await page.emulateMedia({ media: 'print' })
  const button = page.locator('.botao.principal').first()
  assert.equal(
    await button.evaluate((node) => getComputedStyle(node).backgroundColor),
    'rgba(0, 0, 0, 0)',
  )
  const sql = page.locator('td details code.sql').first()
  assert.ok(((await sql.boundingBox())?.height ?? 0) > 0)
})

test('the HTML ticket fits a phone screen without sideways scrolling', async (t) => {
  const root = mkdtempSync(path.join(tmpdir(), 'qa-perf-phone-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const { loaded, findings } = fictitiousMission(root)
  writeFileSync(findings, JSON.stringify(withScreens(fictitiousFindings())))
  // Marked prints bring the longest caption, with the path of the original file.
  for (const [id, version] of [
    ['pedidos-antes', 'original'],
    ['pedidos-depois', 'alterada'],
    ['pedidos-rls', null],
  ] as const)
    recordScreen(loaded.dir, {
      id,
      version,
      local: version !== null,
      ...(version === null ? { environment: 'RLS' } : {}),
      times: [610],
      mark: { x: 0, y: 0, largura: 1, altura: 1 },
    })
  // Long addresses in the totals table, as a real list endpoint has.
  const file = path.join(loaded.dir, 'comparacoes/listar-pedidos.json')
  const comparison = JSON.parse(readFileSync(file, 'utf8')) as Comparacao
  const totals =
    'GET /api/v1/orders?page=0&size=100&sort=createdAt&direction=desc&status=PENDING: 103'
  comparison.ambiente.consultas_por_requisicao_original = totals
  comparison.ambiente.consultas_por_requisicao_alterada = totals
  writeFileSync(file, JSON.stringify(comparison))
  await renderReports(loaded, findings)
  const browser = await launchBrowser()
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 390, height: 800 } })
  await page.goto(pathToFileURL(path.join(loaded.dir, 'chamados/PERF-001.html')).href)
  const wide = await page.evaluate(() => {
    const limit = document.documentElement.clientWidth
    return {
      overflow: document.documentElement.scrollWidth - limit,
      elements: [...document.querySelectorAll('body *')]
        .filter((item) => item.getBoundingClientRect().right > limit + 0.5)
        .slice(0, 8)
        .map((item) => `${item.tagName}.${item.className} ${item.textContent.slice(0, 40)}`),
    }
  })
  assert.equal(wide.overflow, 0, wide.elements.join('\n'))
})
