import assert from 'node:assert/strict'
import test from 'node:test'

import { chromium } from 'playwright'

import { collectMap } from '../../scripts/engineering/map.js'
import { plan, type Result } from '../../scripts/gates/policy.js'
import { buildObservatory } from '../../scripts/observatory/report.js'
import { overview } from '../../scripts/observatory/view/hub.js'
import { renderObservatory } from '../../scripts/observatory/view/index.js'

const data = buildObservatory(process.cwd())
const map = collectMap(process.cwd())
const results: Result[] = plan('release').map((rule) => ({
  ...rule,
  status: 'passed',
  exitCode: 0,
  durationMs: 12,
  warnings: [],
}))
const maintenance = 'inspect:maintainability'

test('missing, duplicate or failed inspections cannot report zero alerts', () => {
  const inspection = results.filter((row) => row.command === maintenance)
  const rest = results.filter((row) => row.command !== maintenance)
  for (const current of [
    rest,
    results.concat(inspection),
    rest.concat(inspection.map((row) => ({ ...row, status: 'failed', exitCode: 2 }))),
  ]) {
    const html = overview(data, { map, results: current })
    assert.match(html, /Revisão necessária/)
    assert.match(html, /Avisos de manutenção<b>—/)
  }
  const failed = results.map((row) =>
    row.command === maintenance
      ? { ...row, status: 'failed' as const, exitCode: 1, warnings: ['<item>'] }
      : row,
  )
  const html = renderObservatory(data, { map, results: failed })
  assert.match(html, /Avisos de manutenção<b>1/)
  assert.match(html, /&lt;item&gt;/)
  assert.doesNotMatch(html, /<item>/)
})

test('the dashboard opens the selected measurement, map and current gates offline', async (t) => {
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage({ offline: true })
  page.setDefaultTimeout(5000)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('request', (r) => {
    if (/^https?:/.test(r.url())) errors.push(r.url())
  })
  await page.setContent(renderObservatory(data, { map, results }))
  await page.waitForSelector('.signal.clear')
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 850 })
    for (const button of await page.locator('[data-page]').all()) {
      await button.click()
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width)
      assert.equal(await page.locator('[data-screen]:visible').count(), 1)
    }
  }
  await page.locator('[aria-controls="overview"]').click()
  await page.locator('.tiles [data-jump="architecture"]').click()
  const diagram = page.frameLocator('iframe')
  await diagram.locator('#filter').fill('core/session/mission.ts')
  await diagram.locator('#files a:visible').first().click()
  assert.match(await diagram.locator('#active').innerText(), /core\/session\/mission\.ts$/)
  await page.locator('[aria-controls="overview"]').click()
  const shortcut = page.locator('[data-skill]').first()
  const name = await shortcut.getAttribute('data-skill')
  const index = await shortcut.getAttribute('data-group')
  await shortcut.click()
  assert.equal(await page.locator('[data-row][aria-pressed=true] b').innerText(), name)
  const metric = page.locator('[data-detail]:visible [data-metric]')
  assert.equal(
    await metric.evaluate((picker: HTMLSelectElement) => picker.selectedIndex),
    Number(index),
  )
  await page.locator('[aria-controls="overview"]').click()
  await page.locator('.signal').click()
  assert.equal(await page.locator('.control[data-state=ok]').count(), results.length)
  const detail = page.locator('details.control').filter({ hasText: maintenance })
  await detail.locator('summary').click()
  assert.equal(await detail.locator('code').innerText(), 'npm run ' + maintenance)
  assert.deepEqual(errors, [])
})
