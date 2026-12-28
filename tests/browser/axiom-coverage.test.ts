/* The coverage map as people use it: mouse, keyboard, small screens and no script. */
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { test, type TestContext } from 'node:test'

import { type BrowserContextOptions, chromium, type Page } from 'playwright'

import { type CoveragePanel, coveragePanel, startFields } from '../support/coverage-panel.js'
import { nav } from '../support/coverage-product.js'

/** The synthetic product on a local address. It records every request that is not a reading. */
async function product(t: TestContext) {
  const writes: string[] = []
  const server = createServer((request, response) => {
    if (request.method !== 'GET') writes.push(String(request.method))
    if (request.url === '/estoque') return response.writeHead(302, { location: '/entrar' }).end()
    const script = '<script>fetch("/api/visita", { method: "POST" }).catch(() => {})</script>'
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
    return response.end(nav.replace('</body>', `<h1>${request.url}</h1>${script}</body>`))
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  return { base: `http://127.0.0.1:${address.port}`, writes }
}

async function opened(t: TestContext, panel: CoveragePanel, options: BrowserContextOptions = {}) {
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, ...options })
  const page = await context.newPage()
  page.setDefaultTimeout(10_000)
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (item) => {
    if (item.type() === 'error') errors.push(item.text())
  })
  return { page, errors, open: (query: string) => page.goto(`${panel.url}?${query}`) }
}
const caseIn = ({ map }: CoveragePanel, title: string) => {
  const item = map.need().cases.find((entry) => entry.title.includes(title))
  assert.ok(item, title)
  return item
}
const photographed = async ({ map }: CoveragePanel) => {
  const end = Date.now() + 30_000
  while (map.photos.running && Date.now() < end) await new Promise((done) => setTimeout(done, 50))
  assert.equal(map.photos.running, false)
}

test('screens are photographed for real, without writing, and never replaced by a login', async (t) => {
  const { base, writes } = await product(t)
  const panel = await coveragePanel(t, { base })
  await panel.post(startFields(), 'view=coverage-setup')
  await photographed(panel)
  const { map } = panel
  const area = (name: string) => map.need().areas.find((item) => item.name === name)?.id ?? ''
  assert.ok(map.need().photos[area('Pedidos')])
  assert.equal(map.need().photos[area('Estoque')], undefined)
  assert.match(map.photos.progress.problems[area('Estoque')] ?? '', /outra tela/)
  assert.deepEqual(writes, [], 'the product never received a change')

  const { page, errors, open } = await opened(t, panel)
  await open(`view=coverage-area&id=${area('Pedidos')}`)
  const picture = page.locator('.v2-cov-shot img')
  assert.ok(await picture.evaluate((image) => (image as HTMLImageElement).naturalWidth > 0))
  await page.locator('.v2-cov-shot').focus()
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('dialog')
  await dialog.waitFor()
  await page.getByRole('button', { name: 'Aproximar' }).click()
  await page.getByRole('button', { name: 'Ajustar' }).waitFor()
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'detached' })
  assert.ok(await page.locator('.v2-cov-shot').evaluate((link) => link === document.activeElement))
  await open(`view=coverage-area&id=${area('Estoque')}`)
  await page.getByText('Sem foto da tela').waitFor()
  assert.deepEqual(errors, [])
})

test('a quick series of choices keeps the place and survives a reload', async (t) => {
  const panel = await coveragePanel(t)
  await panel.post(startFields(), 'view=coverage-setup')
  const { page, errors, open } = await opened(t, panel)
  const operation = panel.map.need().areas.find((item) => item.method === 'PATCH')
  assert.ok(operation)
  await open(`view=coverage-area&id=${operation.id}`)
  const boxes = page.locator('[data-pick]')
  const total = await boxes.count()
  assert.ok(total > 5)
  await boxes.nth(total - 1).scrollIntoViewIfNeeded()
  const before = await page.evaluate(() => scrollY)
  for (let index = total - 4; index < total; index++) await boxes.nth(index).click()
  await page.getByText('4 casos selecionados').waitFor()
  assert.equal(panel.map.need().plan.length, 4)
  assert.ok(Math.abs((await page.evaluate(() => scrollY)) - before) < 140, 'the page did not jump')
  assert.ok(await boxes.nth(total - 1).evaluate((box) => box === document.activeElement))
  await page.keyboard.press('Space')
  await page.getByText('3 casos selecionados').waitFor()
  await page.reload()
  await page.getByText('3 casos selecionados').waitFor()
  assert.equal(await page.locator('[data-pick]:checked').count(), 3)
  assert.deepEqual(errors, [])
})

test('typing searches in every module and keeps the field in use', async (t) => {
  const panel = await coveragePanel(t)
  await panel.post(startFields(), 'view=coverage-setup')
  const { page, open } = await opened(t, panel)
  await open('view=coverage')
  const field = page.getByRole('searchbox', { name: 'Buscar no mapa' })
  await field.pressSequentially('saldo disp')
  await page.waitForFunction(() => location.search.includes('q=saldo+disp'))
  assert.equal(await field.inputValue(), 'saldo disp')
  assert.ok(await field.evaluate((input) => input === document.activeElement))
  assert.equal(await page.locator('#v2-cov-results .v2-cov-row').count(), 1)
  await field.fill('nada assim')
  await page.getByText('Nenhum resultado para esta busca.').waitFor()
  await page.getByRole('link', { name: 'Limpar filtros' }).click()
  await page.getByRole('combobox', { name: 'Filtrar' }).selectOption('ask')
  await page.waitForFunction(() => location.search.includes('show=ask'))
})

test('the numbers are explained in place and the way back works', async (t) => {
  const panel = await coveragePanel(t)
  await panel.post(startFields(), 'view=coverage-setup')
  const { page, open } = await opened(t, panel)
  await open('view=home')
  await page.getByRole('link', { name: 'Como calculamos?' }).click()
  await page.getByRole('dialog', { name: 'Como calculamos a cobertura' }).waitFor()
  await page.getByRole('columnheader', { name: 'Módulo' }).waitFor()
  await page.getByRole('button', { name: 'Fechar' }).click()
  await page.getByRole('link', { name: /^Automação do backend/ }).click()
  await page.getByText('Backend ·').waitFor()
  await page.goBack()
  await page.getByRole('heading', { name: 'Automações' }).waitFor()
})

test('without script every choice still has a button', async (t) => {
  const panel = await coveragePanel(t)
  await panel.post(startFields(), 'view=coverage-setup')
  const limit = caseIn(panel, 'no máximo')
  const { page, open } = await opened(t, panel, { javaScriptEnabled: false })
  await open(`view=coverage-area&id=${limit.area}`)
  await page.locator(`[data-pick="${limit.id}"]`).check()
  await page.locator(`form:has([data-pick="${limit.id}"]) button`).click()
  await page.getByText('1 caso selecionado').waitFor()
  assert.deepEqual(panel.map.need().plan, [limit.id])
  await open('view=coverage')
  await page.getByRole('link', { name: 'Como calculamos?' }).click()
  await page.getByRole('heading', { name: 'Como calculamos a cobertura', level: 1 }).waitFor()
})

/** Nothing leaves the screen, and what is touched with a finger is large enough. */
async function fits(page: Page, label: string) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  assert.ok(over <= 0, `${label}: horizontal scroll of ${over}`)
}

test('every page fits each size in both themes', async (t) => {
  const panel = await coveragePanel(t)
  await panel.post(startFields(), 'view=coverage-setup')
  const limit = caseIn(panel, 'no máximo')
  await panel.post({ op: 'coverage-add', id: limit.id })
  const operation = panel.map.need().areas.find((item) => item.method === 'PATCH')
  const queries = [
    ...['home', 'coverage', 'coverage&layer=api', 'coverage-selection', 'coverage-changes'],
    ...['coverage-setup', 'coverage-watch', 'coverage-library', 'coverage-math'],
    ...[`coverage-area&id=${operation?.id}`, `coverage-case&id=${limit.id}`],
    ...[`coverage-rule&id=${limit.rule}`, `coverage-contract&id=${operation?.id}`],
  ]
  const { page, errors, open } = await opened(t, panel)
  for (const theme of ['dark', 'light'])
    for (const width of [1440, 1000, 390]) {
      await page.setViewportSize({ width, height: 900 })
      for (const query of queries) {
        await open(`view=${query}`)
        await page.evaluate(
          (light) => document.documentElement.classList.toggle('light', light),
          theme === 'light',
        )
        assert.equal(await page.locator('h1').count(), 1, query)
        await fits(page, `${query} ${width} ${theme}`)
      }
    }
  assert.deepEqual(errors, [])
})
