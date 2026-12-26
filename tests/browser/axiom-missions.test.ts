import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'

import { type Browser, chromium, type Page } from 'playwright'

import { marketFolder, openMarket } from '../support/axiom-market.js'

interface Visit {
  market: Awaited<ReturnType<typeof openMarket>>
  page: Page
  /** Press a button or follow a link by its exact name. */
  press: (name: string) => Promise<void>
}

async function fits(page: Page) {
  const inside = await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)
  assert.ok(inside, 'horizontal scroll at ' + page.url())
}

async function openPage(browser: Browser, url: string, width: number, errors: string[]) {
  const page = await browser.newPage({ viewport: { width, height: 900 } })
  page.setDefaultTimeout(15_000)
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('request', (request) => {
    if (!request.url().startsWith(url)) errors.push('external request ' + request.url())
  })
  return page
}

/** Run one visit to a new simulation and require a page without errors or external requests. */
async function visit(
  context: TestContext,
  options: { width: number; delay: number },
  steps: (visit: Visit) => Promise<void>,
) {
  const market = await openMarket(marketFolder(context), { delay: options.delay })
  const errors: string[] = []
  try {
    const browser = await chromium.launch()
    try {
      const page = await openPage(browser, market.url, options.width, errors)
      const press = async (name: string) => {
        const main = page.locator('main')
        const button = main.getByRole('button', { name, exact: true })
        await button
          .or(main.getByRole('link', { name, exact: true }))
          .first()
          .click()
      }
      await steps({ market, page, press })
      assert.deepEqual(errors, [])
    } finally {
      await browser.close()
    }
  } finally {
    await market.close()
  }
}

const heading = (page: Page, name: string | RegExp) =>
  page.getByRole('heading', { level: 1, name }).waitFor()

/** Receive ticket 4521 from the first screen and start it with the default effort. */
async function begin({ market, page, press }: Visit) {
  await page.goto(market.address)
  await press('Receber chamado #4521')
  assert.ok(await page.locator('input[name=effort][value=light]').isChecked())
  await fits(page)
  await press('Investigar')
  await page.getByRole('navigation', { name: 'Partes da investigação' }).waitFor()
}

for (const width of [1440, 390])
  test(`a person goes from the ticket to the release note at ${width} px`, async (context) => {
    await visit(context, { width, delay: 20 }, async (current) => {
      const { page, press } = current
      await begin(current)
      // The page follows the work alone until the result can be opened.
      await press('Ver parecer')
      await page.getByText('Reprovado', { exact: true }).first().waitFor()
      await page
        .getByText(/Não há prova de crédito em dobro/)
        .first()
        .waitFor()
      await fits(page)
      await press('Revisar relato')
      await heading(page, 'Aprovar o relato?')
      await fits(page)
      await press('Aprovar e enviar na simulação')
      await heading(page, 'Relato enviado na simulação')
      await press('Disponibilizar versão 4.18.3 no laboratório')
      await press('Retestar correção')
      await press('Ver parecer')
      await page.getByText('Aprovado', { exact: true }).first().waitFor()
      await press('Comparar com a tentativa original')
      await page.getByText('Correção verificada').waitFor()
      await fits(page)
      await press('Revisar RN')
      await heading(page, 'Prévia da Release Note')
      await press('Aprovar a RN na simulação')
      await heading(page, 'Release Note aprovada na simulação')
      await fits(page)
    })
  })

test('reading, writing and pausing never lose the place of the person', async (context) => {
  await visit(context, { width: 390, delay: 400 }, async (current) => {
    const { market, page, press } = current
    await begin(current)
    await press('Orientar agente')
    const text = 'Confira também a venda com parcelas já liquidadas.'
    await page.getByRole('textbox', { name: 'Orientação' }).fill(text)
    const [attempt] = market.desk.attempts()
    assert.ok(attempt)
    const recorded = () => market.desk.attempt(attempt.id)?.events.length ?? 0
    const before = recorded()
    // Longer than one refresh of the live screens, with new records arriving meanwhile.
    await page.waitForTimeout(1500)
    assert.ok(recorded() > before, 'the work goes on while the person writes')
    assert.equal(await page.getByRole('textbox', { name: 'Orientação' }).inputValue(), text)
    await press('Enviar orientação')
    await page.getByText(text).first().waitFor()
    await press('Pausar')
    await press('Retomar investigação')
    await page.getByRole('link', { name: /^Leitura do chamado/ }).click()
    await page.getByRole('heading', { name: 'Leitura do chamado' }).waitFor()
    await market.desk.idle()
    assert.match(page.url(), /step=ticket/)
    assert.ok(await page.getByRole('heading', { name: 'Leitura do chamado' }).isVisible())
    assert.equal(market.desk.attempt(attempt.id)?.outcome, 'failed')
  })
})

test('the effort is chosen with the keyboard and reaches the choice of agents', async (context) => {
  await visit(context, { width: 1440, delay: 1 }, async ({ market, page, press }) => {
    await page.goto(market.address)
    await press('Receber chamado #4521')
    await page.locator('input[name=effort][value=light]').focus()
    await page.keyboard.press('ArrowRight')
    assert.ok(await page.locator('input[name=effort][value=moderate]').isChecked())
    await press('Personalizar agentes')
    assert.ok(await page.locator('input[name=effort][value=moderate]').isChecked())
    const options = page.getByRole('combobox', { name: 'Revisor' }).locator('option:disabled')
    assert.equal(await options.count(), 2, 'real clients stay off by default')
    await press('Investigar com esta equipe')
    await press('Ver parecer')
    await page.getByText('Confirmada pelo revisor').waitFor()
  })
})

test('every step of a finished investigation fits a phone in both themes', async (context) => {
  await visit(context, { width: 390, delay: 1 }, async (current) => {
    const { market, page } = current
    await page.goto(market.address)
    await market.go({ op: 'mission-receive', id: 'batch' })
    await market.go({ op: 'mission-start-all', id: '', effort: 'light' })
    await market.desk.idle()
    const attempt = market.desk.attempts().find((item) => item.ticketNumber === '4521')
    assert.ok(attempt)
    const own = ['mission', 'mission-verdict', 'mission-report', 'mission-question']
    const tabs = ['impact', 'plan', 'evidence', 'log'].map(
      (tab) => `mission&id=${attempt.id}&tab=${tab}`,
    )
    const addresses = [
      ...['home', 'activities', 'missions', 'reports', 'knowledge'],
      ...own.map((view) => `${view}&id=${attempt.id}`),
      ...tabs,
    ]
    for (const theme of ['', 'light']) {
      await page.evaluate((value) => {
        localStorage.setItem('axiom', value)
      }, theme)
      for (const address of addresses) {
        await page.goto(`${market.address}?view=${address}`)
        assert.equal(await page.locator('html.light').count(), theme === 'light' ? 1 : 0)
        await fits(page)
      }
    }
  })
})
