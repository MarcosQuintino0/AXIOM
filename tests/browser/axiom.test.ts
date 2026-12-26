import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { chromium } from 'playwright'

import { laboratory } from '../../src/modules/axiom/lab.js'
import { serve } from '../../src/modules/axiom/server.js'
import { Workspace } from '../../src/modules/axiom/workspace.js'

test('manual QA can inspect completed steps and keep a local comment on desktop and mobile', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'axiom-browser-'))
  const lab = await laboratory()
  const space = new Workspace(lab.profile, { demo: true, allowAssistant: false, folder, delay: 40 })
  const panel = await serve(space)
  const browser = await chromium.launch()
  const errors: string[] = []
  try {
    for (const width of [1440, 390]) {
      const page = await browser.newPage({ viewport: { width, height: 900 } })
      page.setDefaultTimeout(10000)
      page.on('pageerror', (error) => errors.push(error.message))
      page.on('request', (request) => {
        if (!request.url().startsWith(panel.url)) errors.push(request.url())
      })
      const click = async (name: string) => page.getByText(name, { exact: true }).first().click()
      const fits = async () =>
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      await page.goto(panel.url)
      await fits()
      await click('Ver todos')
      await page.getByRole('searchbox').fill('missing')
      await page.getByText('Nenhum resultado para esta busca.').waitFor()
      await page.getByRole('searchbox').fill('1842')
      await click('Alteração no cálculo de desconto')
      await fits()
      await click('Executar fluxo completo de QA')
      await page.getByText('Parecer: Reprovado', { exact: true }).waitFor()
      await fits()
      await click('Reprodução')
      await page.getByText(/1ª leitura .*combined/).waitFor()
      await click('Execução')
      await page.getByText('Observado: 140', { exact: true }).waitFor()
      await click('Parecer')
      assert.match(await page.getByRole('textbox').inputValue(), /Parecer: Reprovado/)
      await page.getByRole('textbox').fill('Revisar <script> em nova entrega')
      // Saving posts a form and loads the page again. Reloading before that load ends races the
      // save, so wait for it and for the confirmation on screen.
      const saved = page.waitForEvent('load')
      await click('Salvar rascunho local')
      await saved
      await page.getByText('Rascunho salvo').waitFor()
      await page.reload()
      assert.equal(await page.getByRole('textbox').inputValue(), 'Revisar <script> em nova entrega')
      await page.getByRole('button', { name: 'Tema claro' }).click()
      if (width === 390) await page.getByRole('button', { name: 'Menu', exact: true }).click()
      await page.locator('#side nav').getByRole('link', { name: 'Investigações' }).click()
      const download = page.waitForEvent('download')
      await page.locator('main a.flow-row').first().click()
      await click('Exportar registro')
      assert.equal((await download).suggestedFilename(), 'AXIOM-1842.md')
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
