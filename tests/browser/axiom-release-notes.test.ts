import assert from 'node:assert/strict'
import { test } from 'node:test'

import { chromium, type Page } from 'playwright'

import { marketFolder, openMarket } from '../support/axiom-market.js'

const fits = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)

for (const width of [1440, 390])
  for (const theme of ['dark', 'light'])
    test(`a person asks for a note, changes it and undoes it at ${width} px, ${theme}`, async (context) => {
      const market = await openMarket(marketFolder(context))
      const browser = await chromium.launch()
      const errors: string[] = []
      try {
        await market.go({ op: 'mission-receive', id: 'batch' })
        const page = await browser.newPage({ viewport: { width, height: 900 } })
        page.setDefaultTimeout(10_000)
        page.on('pageerror', (error) => errors.push(error.message))
        await page.addInitScript((value) => localStorage.setItem('axiom', value), theme)
        await page.goto(market.address)
        if (width < 1050) await page.locator('#menu').click()
        await page.locator('#side').getByRole('link', { name: 'Release Notes' }).click()
        await page.getByRole('heading', { level: 1, name: 'Release Notes' }).waitFor()
        assert.ok(await fits(page))

        const rows = page.locator('main li.ticket:visible')
        assert.equal(await rows.count(), 10)
        const search = page.getByRole('searchbox', { name: 'Buscar chamado' })
        await search.fill('nada parecido')
        await page.getByText('Nenhum chamado encontrado nesta busca.').waitFor()
        await search.fill('#4521')
        assert.equal(await rows.count(), 1)
        await page.getByRole('link', { name: 'Criar Release Note do chamado 4521' }).press('Enter')

        const bug = page.getByRole('radio', { name: /^BUG/ })
        const ask = page.getByRole('button', { name: 'Solicitar Release Note' })
        await ask.click()
        assert.equal(market.space.notes.list().length, 0, 'the browser asks for a type first')
        await bug.focus()
        await page.keyboard.press('Space')
        await page.keyboard.press('ArrowDown')
        assert.ok(await page.getByRole('radio', { name: /^Melhoria/ }).isChecked())
        await ask.press('Enter')
        await page.getByText('Solicitação guardada.').waitFor()
        assert.match(page.url(), /#request$/)
        assert.ok(await page.locator('#request').isVisible())
        assert.ok(await fits(page))

        await page.getByRole('radio', { name: /^Atendimento legal/ }).check()
        await page.getByRole('button', { name: 'Salvar tipo' }).click()
        await page.getByText(/Tipo: Atendimento legal/).waitFor()
        await page.reload()
        assert.ok(await page.getByRole('radio', { name: /^Atendimento legal/ }).isChecked())
        await page.getByRole('button', { name: 'Desfazer solicitação' }).click()
        await ask.waitFor()
        assert.equal(market.space.notes.list().length, 0)
        assert.deepEqual(errors, [])
      } finally {
        await browser.close()
        await market.close()
      }
    })
