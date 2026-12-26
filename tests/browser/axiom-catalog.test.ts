import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { chromium } from 'playwright'

import { productSpace } from '../../src/modules/axiom/center.js'
import { laboratory } from '../../src/modules/axiom/lab.js'
import { Registry } from '../../src/modules/axiom/products.js'
import { serve } from '../../src/modules/axiom/server.js'
import { Workspace } from '../../src/modules/axiom/workspace.js'

const views = ['repos', 'repo-new', 'permissions&name=demo%2Fapi', 'isolation', 'knowledge']

test('mobile registration distinguishes agent restrictions from an unlocked clone', async (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'axiom-mobile-'))
  const clone = join(folder, 'sample')
  execFileSync('git', ['init', '--quiet', clone])
  const product = new Registry(folder).add({ name: 'Example', base: '' })
  const panel = await serve(productSpace(product, { folder, delay: 1, allowAssistant: false }))
  t.after(async () => {
    await panel.close()
    rmSync(folder, { recursive: true, force: true, maxRetries: 5 })
  })
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  page.setDefaultTimeout(6000)
  await page.goto(panel.url + '?view=repos')
  await page.locator('main a[href*="repo-new"]').first().click()
  await page.getByRole('textbox', { name: /^Repositório/ }).fill('example/api')
  await page.getByRole('textbox', { name: /^Pasta local/ }).fill(clone)
  await page.getByRole('button', { name: 'Adicionar repositório' }).click()
  await page.getByRole('link', { name: 'example/api' }).waitFor()
  await page.getByText(/Commit e push são proibidos mesmo com o Git liberado/).waitFor()
  for (const lock of ['Commit permitido', 'Push permitido'])
    assert.equal(await page.locator('main').getByText(lock, { exact: true }).count(), 1)
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
})

test('repositories and rules fit both widths and themes, and work with the keyboard', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'axiom-catalog-'))
  const lab = await laboratory()
  const space = new Workspace(lab.profile, { demo: true, allowAssistant: false, folder, delay: 1 })
  const panel = await serve(space)
  const browser = await chromium.launch()
  const errors: string[] = []
  try {
    for (const width of [1440, 390]) {
      const page = await browser.newPage({ viewport: { width, height: 900 } })
      page.setDefaultTimeout(10000)
      page.on('pageerror', (error) => errors.push(error.message))
      for (const view of [...views, 'knowledge&tab=rules', 'knowledge&tab=sources']) {
        await page.goto(panel.url + '?view=' + view)
        for (const theme of ['Tema claro', 'Tema escuro']) {
          const fits = await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)
          assert.ok(fits, `${view} at ${width}`)
          await page.getByRole('button', { name: theme }).click()
        }
      }
      await page.goto(panel.url + '?view=knowledge&tab=rules')
      const rows = page.locator('tbody tr')
      const total = await rows.count()
      assert.ok(total > 1)
      const search = page.getByRole('searchbox')
      await search.fill('nothing matches this text')
      await search.press('Enter')
      await page.waitForURL(/q=nothing/)
      assert.equal(await rows.count(), 0)
      await page.goto(panel.url + '?view=knowledge&tab=rules')
      assert.equal(await rows.count(), total)
      const first = rows.first().locator('th a')
      const title = await first.innerText()
      await first.press('Enter')
      await page.waitForURL(/view=rule/)
      assert.equal(await page.getByRole('heading', { level: 1 }).innerText(), title)
      await page.close()
    }
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    await panel.close()
    lab.close()
    rmSync(folder, { recursive: true, force: true })
  }
})
