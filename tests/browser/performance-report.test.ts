import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { launchBrowser } from '../../src/modules/performance/report/browser.js'
import { renderReports } from '../../src/modules/performance/report/index.js'
import { loadModel } from '../../src/modules/performance/report/model.js'
import { renderPanel } from '../../src/modules/performance/report/panel.js'
import {
  fictitiousFindings,
  fictitiousMission,
  recordScreens,
  withScreens,
} from '../support/performance-report.js'

test('writes the dashboard and one Markdown ticket for the proven finding', async (t) => {
  const root = mkdtempSync(path.join(tmpdir(), 'qa-perf-tickets-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const { loaded, findings } = fictitiousMission(root)
  writeFileSync(findings, JSON.stringify(withScreens(fictitiousFindings())))
  recordScreens(loaded.dir)
  const files = await renderReports(loaded, findings)
  for (const file of [files.resultado, files.resumo, files.painel]) assert.ok(existsSync(file))
  assert.deepEqual(
    files.chamados.map((file) => path.basename(file)),
    ['PERF-001.md'],
  )
  const folder = path.join(loaded.dir, 'chamados')
  // The "before" Network print is shown twice and written once.
  assert.equal(readdirSync(path.join(folder, 'imagens')).length, 5)
  const markdown = readFileSync(path.join(folder, 'PERF-001.md'), 'utf8')
  for (const [, image] of markdown.matchAll(/!\[[^\]]*\]\(([^)]+)\)/g))
    assert.ok(existsSync(path.join(folder, image ?? '')), image)
  assert.deepEqual(readdirSync(folder).sort(), ['PERF-001.md', 'imagens'])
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

test('opens each print on a phone at the side where the time is', async (t) => {
  const root = mkdtempSync(path.join(tmpdir(), 'qa-perf-prints-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const { loaded, findings } = fictitiousMission(root)
  writeFileSync(findings, JSON.stringify(withScreens(fictitiousFindings())))
  recordScreens(loaded.dir)
  const panel = renderPanel(await loadModel(loaded, findings))
  const browser = await launchBrowser()
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 390, height: 800 } })
  await page.setContent(
    panel.replace('<main>', '<main><style>#vista-prints{display:block}</style>'),
  )
  const image = page.locator('#vista-prints figure img').first()
  const box = page.locator('#vista-prints figure .rolagem').first()
  const [picture, frame] = [await image.boundingBox(), await box.boundingBox()]
  assert.ok(picture && frame)
  assert.ok(picture.x < frame.x, 'the image is wider than its box')
  assert.ok(Math.abs(picture.x + picture.width - (frame.x + frame.width)) <= 1)
  assert.match(await page.locator('#vista-prints figcaption').first().innerText(), /à esquerda/)
})
