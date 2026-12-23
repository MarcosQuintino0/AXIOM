import assert from 'node:assert/strict'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { pathToFileURL } from 'node:url'

import { chromium } from 'playwright'

import { automationCommand } from '../../src/modules/automation/index.js'
import type { publishApiMap } from '../../src/modules/automation/maintenance/map/index.js'
import { mapWorkspace } from '../support/maintenance-map.js'

const LONG = 'Cancelar devolve as vagas ' + 'semespaco'.repeat(50)

async function openMap(t: TestContext, width: number) {
  const { root, path } = mapWorkspace(t, LONG)
  const result = (await automationCommand(root, ['maintenance', 'map', path])) as Awaited<
    ReturnType<typeof publishApiMap>
  >
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage({
    viewport: { width, height: 850 },
    offline: true,
    javaScriptEnabled: false,
  })
  page.setDefaultTimeout(3500)
  const requests: string[] = []
  page.on('request', (request) => {
    if (!request.url().startsWith('file:')) requests.push(request.url())
  })
  await page.goto(pathToFileURL(join(result.directory, 'mapa-api.html')).href)
  const overflow = () =>
    page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  return { page, requests, overflow }
}

for (const width of [375, 1366])
  test(`a reader goes from the matrix down to an attempt at ${width} px`, async (t) => {
    const { page, requests, overflow } = await openMap(t, width)
    assert.equal(await page.locator('h1').count(), 1)
    assert.equal(await page.locator('main').count(), 1)
    assert.equal(await page.locator('html').getAttribute('lang'), 'pt-BR')
    assert.equal(await page.getByRole('heading', { name: 'O que fazer agora' }).isVisible(), true)
    assert.equal(await overflow(), 0)
    const matrix = page.getByRole('region', { name: 'Matriz de famílias por operação' })
    await matrix.focus()
    assert.equal(await matrix.evaluate((node) => node === document.activeElement), true)
    const operation = page.locator('details.operation').filter({ hasText: 'cancelar' }).first()
    assert.equal(await operation.getAttribute('open'), null)
    await matrix.getByRole('link', { name: /cancelar, Persistência: provada/u }).click()
    assert.notEqual(await operation.getAttribute('open'), null)
    await operation.locator('details.rule > summary').click()
    await operation.locator('details.case > summary').click()
    await operation.locator('details.requirement > summary').press('Enter')
    const requirement = operation.locator('details.requirement')
    assert.match(await requirement.innerText(), /Aprovação da regra\s+aprovada no mapa/u)
    assert.match(await requirement.innerText(), /run run-1 · repetição 0 · nova tentativa 0/u)
    assert.match(await requirement.innerText(), /Releitura: passou/u)
    assert.equal(await overflow(), 0)
    // Page scripts stay disabled; the test itself expands every block to measure the whole page.
    await page.evaluate(() => {
      for (const block of document.querySelectorAll('details')) block.open = true
    })
    assert.equal(await overflow(), 0)
    await page.emulateMedia({ media: 'print' })
    assert.equal(await page.getByRole('navigation', { name: 'Seções' }).isVisible(), false)
    assert.equal(await page.locator('script, img, iframe').count(), 0)
    assert.deepEqual(requests, [])
  })
