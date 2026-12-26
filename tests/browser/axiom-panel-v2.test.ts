import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'

import { chromium, type Page } from 'playwright'

import { openMarket } from '../support/axiom-market.js'

const tones = ['azul', 'lagoa', 'ambar', 'orquidea']

async function open(context: TestContext) {
  const folder = mkdtempSync(join(tmpdir(), 'axiom-panel-v2-'))
  const market = await openMarket(folder)
  const browser = await chromium.launch()
  const errors: string[] = []
  context.after(async () => {
    await browser.close()
    await market.close()
    rmSync(folder, { recursive: true, force: true, maxRetries: 5 })
  })
  const tab = async (width: number) => {
    const page = await browser.newPage({ viewport: { width, height: 900 } })
    page.setDefaultTimeout(8000)
    page.on('pageerror', (error) => errors.push(error.message))
    return page
  }
  return { market, tab, errors }
}

const look = (page: Page) =>
  page.evaluate(() => ({
    tone: document.documentElement.dataset.palette,
    light: document.documentElement.classList.contains('light'),
    canvas: getComputedStyle(document.body).backgroundColor,
    fits: document.documentElement.scrollWidth <= innerWidth,
  }))

test('palette and mode are chosen in the settings and survive on every page', async (t) => {
  const { market, tab, errors } = await open(t)
  const page = await tab(1280)
  await page.goto(market.address)
  assert.deepEqual([(await look(page)).tone, (await look(page)).light], ['azul', false])
  await page.getByRole('link', { name: 'Configurações' }).click()
  const seen = new Set<string>()
  for (const tone of tones)
    for (const mode of ['Claro', 'Escuro']) {
      await page.locator(`button[data-tone=${tone}]`).click()
      await page.getByRole('button', { name: mode, exact: true }).click()
      assert.equal(await page.locator('[data-tone][aria-pressed=true]').count(), 1)
      const { tone: chosen, light, canvas } = await look(page)
      assert.deepEqual([chosen, light], [tone, mode === 'Claro'])
      seen.add(canvas)
    }
  assert.equal(seen.size, 8, 'every palette and mode has its own background')
  await page.getByRole('button', { name: 'Tema claro' }).click()
  // The clinic is another product of the same panel, so the choice follows the person.
  await page.goto(market.url + '?view=repos')
  assert.deepEqual([(await look(page)).tone, (await look(page)).light], ['orquidea', true])
  await page.evaluate(() => {
    localStorage.setItem('axiom-palette', 'x" onload="')
  })
  await page.reload()
  assert.equal((await look(page)).tone, 'azul')
  assert.deepEqual(errors, [])
})

test('the days of an automation work with the keyboard and open the run', async (t) => {
  const { market, tab, errors } = await open(t)
  const page = await tab(1280)
  await page.goto(market.url)
  const days = page.locator('.v2-days').first().locator('.v2-day')
  assert.equal(await days.count(), 30)
  await days.last().focus()
  await page.keyboard.press('ArrowLeft')
  assert.ok(await days.nth(28).evaluate((day) => day === document.activeElement))
  assert.equal(
    await page.locator('#tip').innerText(),
    await days.nth(28).getAttribute('aria-label'),
  )
  await page.keyboard.press('Home')
  assert.ok(await days.first().evaluate((day) => day === document.activeElement))
  assert.equal(await page.locator('.v2-days').first().locator('[tabindex="0"]').count(), 1)
  await page.keyboard.press('Enter')
  await page.waitForURL(/view=(?:run|history)/)
  assert.deepEqual(errors, [])
})

test('the main screens fit the phone and the desktop without scrolling sideways', async (t) => {
  const { market, tab, errors } = await open(t)
  await market.go({ op: 'mission-receive', id: 'batch' })
  const views = ['home', 'knowledge', 'repos', 'settings', 'reports', 'suites', 'activities']
  const run = 'run&project=demo%2Fapi&id=4582'
  await Promise.all(
    [1440, 820, 390].map(async (width) => {
      const page = await tab(width)
      for (const address of [market.address, market.url])
        for (const view of [...views, ...(address === market.url ? [run] : [])]) {
          await page.goto(address + '?view=' + view)
          assert.ok((await look(page)).fits, `${address}${view} at ${width}`)
        }
    }),
  )
  assert.deepEqual(errors, [])
})
