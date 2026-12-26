import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'

import { type Browser, chromium, type Page } from 'playwright'

import { marketFolder, openMarket } from '../support/axiom-market.js'
import { diagnosis, openLab, scripted } from '../support/failure-lab.js'

type Market = Awaited<ReturnType<typeof openMarket>>

/** Close the browser before the panel, whatever the steps did. */
async function browse(market: Market, steps: (browser: Browser) => Promise<void>) {
  try {
    const browser = await chromium.launch()
    try {
      await steps(browser)
    } finally {
      await browser.close()
    }
  } finally {
    await market.close()
  }
}

async function open(browser: Browser, width: number, light = false) {
  const page = await browser.newPage({ viewport: { width, height: 900 } })
  page.setDefaultTimeout(10_000)
  await page.addInitScript((mode) => localStorage.setItem('axiom', mode), light ? 'light' : '')
  return page
}

async function fits(page: Page) {
  const inside = await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)
  assert.ok(inside, 'horizontal scroll at ' + page.url())
}

/** Ticket 4521 fails, its report is approved, the fix is installed and the retest passes. */
async function retested({ go, desk }: Market) {
  await go({ op: 'mission-receive', id: 'batch' })
  await go({ op: 'mission-start-all', id: '', effort: 'light' })
  await desk.idle()
  const origin = desk.attempts().find((item) => item.ticketNumber === '4521')
  assert.ok(origin)
  const report = desk.publication(origin.id, 'report')
  assert.ok(report)
  await go({ op: 'mission-approve', id: report.id, digest: report.digest })
  await go({ op: 'mission-install', id: origin.id })
  await go({ op: 'mission-retest', id: origin.id, expected: '2' })
  await desk.idle()
  return origin.id
}

async function readHistory(page: Page, address: string, origin: string) {
  await page.goto(address + '?view=missions&origin=tickets&q=4521')
  assert.equal(await page.locator('.v2-inbox-row').count(), 1, 'a retest is not another ticket')
  await fits(page)
  await page.locator('.v2-inbox-history summary').press('Enter')
  await fits(page)
  await page.locator('.v2-inbox-history').getByRole('link', { name: 'Tentativa 1' }).press('Enter')
  await page.waitForURL(new RegExp('view=mission&id=' + origin))
  await page.getByRole('heading', { level: 1, name: 'Cancelamento sem estorno' }).waitFor()
  await fits(page)
  await page.getByRole('link', { name: 'Ver chamado simulado' }).click()
  await page.getByRole('heading', { name: 'Tentativas e resultados' }).waitFor()
  assert.equal(await page.getByRole('link', { name: 'Ver chamado simulado' }).count(), 0)
  await fits(page)
}

test('one row leads to every attempt of a ticket on the phone and on the desktop', async (t) => {
  const market = await openMarket(marketFolder(t))
  await browse(market, async (browser) => {
    const origin = await retested(market)
    for (const [width, light] of [
      [1440, false],
      [390, true],
    ] as const)
      await readHistory(await open(browser, width, light), market.address, origin)
  })
})

/** Investigate every ticket, twice: the second time each one is received again. */
async function receivedTwice({ go, desk }: Market) {
  for (let round = 0; round < 2; round++) {
    await go({ op: 'mission-receive', id: 'batch' })
    await go({ op: 'mission-start-all', id: '', effort: 'light' })
    await desk.idle()
  }
}

test('the result of a ticket and its report return to the list with the same filters', async (t) => {
  const market = await openMarket(marketFolder(t))
  await browse(market, async (browser) => {
    await receivedTwice(market)
    const page = await open(browser, 390)
    await page.goto(market.address + '?view=missions&origin=tickets&state=waiting&q=4521')
    await page.locator('.v2-inbox-history summary').click()
    for (const arrival of [1, 2])
      await page
        .locator('.v2-inbox-history')
        .getByRole('link', { name: `Recebimento ${arrival} · Tentativa 1` })
        .waitFor()
    await fits(page)
    await page.locator('.v2-inbox-row > a').click()
    await page.getByRole('navigation', { name: 'Tentativas deste chamado' }).waitFor()
    await fits(page)
    await page.getByRole('link', { name: 'Revisar e enviar' }).click()
    await page.getByRole('heading', { level: 1, name: 'Aprovar o relato?' }).waitFor()
    await page.getByRole('button', { name: 'Aprovar e enviar na simulação' }).click()
    await page.getByRole('heading', { level: 1, name: 'Relato enviado na simulação' }).waitFor()
    await page.getByRole('link', { name: 'Voltar à investigação' }).click()
    await page.getByRole('link', { name: 'Voltar às investigações' }).click()
    await page.getByRole('searchbox').waitFor()
    assert.match(page.url(), /view=missions&origin=tickets&state=waiting&q=4521$/)
    assert.equal(await page.getByRole('searchbox').inputValue(), '4521')
  })
})

test('a refresh keeps the text of the search and the open history', async (t) => {
  const market = await openMarket(marketFolder(t), { delay: 60 })
  await browse(market, async (browser) => {
    await retested(market)
    const ticket = market.desk.tickets().find((item) => item.spec.number === '4522')
    assert.ok(ticket)
    await market.go({ op: 'mission-start', id: ticket.id, expected: '2', effort: 'light' })
    const page = await open(browser, 390)
    await page.goto(market.address + '?view=missions&origin=tickets')
    const running = page.locator('.v2-inbox .tone-run').first()
    await running.waitFor()
    const search = page.getByRole('searchbox')
    await search.fill('estor')
    const history = page.locator('#history-ticket-4521')
    await history.locator('summary').click()
    await search.focus()
    await market.desk.idle()
    await running.waitFor({ state: 'detached' })
    assert.equal(await search.inputValue(), 'estor')
    assert.ok(await search.evaluate((field) => field === document.activeElement))
    assert.equal(await history.getAttribute('open'), '')
  })
})

async function openFailure(t: TestContext) {
  const { agent } = scripted(diagnosis('automation', 'saldo-atual'))
  const { lab } = openLab(t, { agent })
  lab.execute()
  await lab.idle()
  lab.investigate('2-saldo-apos-cancelamento')
  await lab.idle()
  return openMarket(marketFolder(t), { failures: lab })
}

test('the review of an automation returns to the list with the same filters', async (t) => {
  const market = await openFailure(t)
  await browse(market, async (browser) => {
    const page = await open(browser, 390)
    await page.goto(market.address + '?view=missions&origin=automations&state=waiting&q=saldo')
    await page.locator('.v2-inbox-row > a').click()
    await page.getByRole('heading', { name: 'Por que quebrou' }).waitFor()
    await fits(page)
    await page.locator('details#more > summary').click()
    await page.locator('#checks').waitFor()
    await fits(page)
    await page.getByRole('button', { name: 'Marcar como revisado' }).click()
    await page.getByText('Revisado', { exact: true }).waitFor()
    await page.getByRole('link', { name: 'Voltar às investigações' }).click()
    await page.getByText('Nenhuma investigação com estes filtros').waitFor()
    assert.equal(await page.getByRole('searchbox').inputValue(), 'saldo')
    await page.getByRole('link', { name: /^Todas/ }).click()
    await page.getByRole('heading', { name: /^Concluídas/ }).waitFor()
    assert.match(page.url(), /origin=automations&q=saldo$/)
  })
})
