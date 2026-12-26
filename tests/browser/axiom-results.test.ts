/* The result and its cases at the sizes and themes that people use. */
import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'

import { type Browser, chromium, type Page } from 'playwright'

import { serve } from '../../src/modules/axiom/server.js'
import { Workspace } from '../../src/modules/axiom/workspace.js'
import { delivered } from '../support/axiom-deliveries.js'

async function panelOf(t: TestContext) {
  const closing: (() => Promise<void>)[] = []
  // Hooks run in order, and the panel must close before the folder of its data is removed.
  t.after(async () => {
    for (const close of closing) await close()
  })
  const { missions, folder, id } = await delivered(t)
  const sources = { zoho: {}, ids: [], projects: [] }
  const profile = { product: 'Mercado Demo', base: '', scopes: [], sources }
  const options = { folder, demo: true, allowAssistant: false, delay: 1, desk: missions }
  const panel = await serve(new Workspace(profile, options))
  closing.push(() => panel.close())
  const browser = await chromium.launch()
  closing.unshift(() => browser.close())
  const failed = missions.attempt(id)?.cases.find(({ status }) => status === 'failed')?.spec.id
  assert.ok(failed)
  return { id, failed, browser, address: `${panel.url}?view=` }
}

async function open(
  browser: Browser,
  address: string,
  width: number,
  colorScheme: 'dark' | 'light',
) {
  const page = await browser.newPage({ viewport: { width, height: 900 }, colorScheme })
  page.setDefaultTimeout(10_000)
  await page.goto(address)
  if (colorScheme === 'light')
    await page.evaluate(() => document.documentElement.classList.add('light'))
  return page
}

/** Nothing leaves the screen, and no table needs to be moved to be read. */
async function fits(page: Page, label: string) {
  const outside = await page.evaluate(() => {
    const tables = [...document.querySelectorAll('.v2-readings')]
    const cut = tables.filter((item) => item.getBoundingClientRect().right > innerWidth).length
    return { page: document.documentElement.scrollWidth - innerWidth, cut }
  })
  assert.ok(outside.page <= 0, `${label}: horizontal scroll of ${outside.page}`)
  assert.equal(outside.cut, 0, label)
}

test('a result is read, opened and proved at each size and theme', async (t) => {
  const { id, failed, browser, address } = await panelOf(t)
  for (const width of [1440, 390])
    for (const theme of ['dark', 'light'] as const)
      await t.test(`${width} px, ${theme}`, async () => {
        const page = await open(browser, `${address}mission&id=${id}`, width, theme)
        const heading = page.locator('#result h2')
        await heading.waitFor()
        const box = await heading.boundingBox()
        assert.ok(box && box.y + box.height < 900, 'the conclusion is on the first screen')
        await fits(page, 'result')

        const item = page.locator(`#case-${failed}`)
        await item.locator('summary').first().click()
        await item.locator('.v2-readings .v2-off').first().waitFor()
        await fits(page, 'case')

        await page.goto(`${address}mission-proof&id=${id}&case=${failed}`)
        await page.locator('.v2-readings .v2-off').first().waitFor()
        await fits(page, 'proof')
        await page.close()
      })
})
