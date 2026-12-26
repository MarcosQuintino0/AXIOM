import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'

import { chromium, type Page } from 'playwright'

import { marketFolder, openMarket } from '../support/axiom-market.js'
import { diagnosis, openLab, scripted } from '../support/failure-lab.js'
import { scriptedAgent, written } from '../support/scripted-agent.js'

type Market = Awaited<ReturnType<typeof openMarket>>

async function browse(
  market: Market,
  width: number,
  steps: (page: Page, errors: string[]) => Promise<void>,
) {
  const errors: string[] = []
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ viewport: { width, height: 900 } })
    page.setDefaultTimeout(10_000)
    page.on('pageerror', (error) => errors.push(error.message))
    await steps(page, errors)
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    await market.close()
  }
}

async function fits(page: Page) {
  const inside = await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)
  assert.ok(inside, 'horizontal scroll at ' + page.url())
}

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

/** Closing waits for the agent. A failed check must end the test and never leave it waiting. */
const releasing = (market: Market, release: () => void): Market => ({
  ...market,
  async close() {
    release()
    await market.close()
  },
})

async function openReal(context: TestContext) {
  const provider = scriptedAgent()
  const extra = { delay: 5, allowAssistant: true, agents: provider.agents }
  const market = await openMarket(marketFolder(context), extra)
  return { provider, market: releasing(market, provider.release) }
}

for (const width of [1440, 390])
  test(`an investigation with agents is followed, guided and reviewed at ${width} px`, async (t) => {
    const { provider, market } = await openReal(t)
    await browse(market, width, async (page) => {
      await market.go({ op: 'mission-receive', id: 'one' })
      const ticket = market.desk.tickets()[0]?.id ?? ''
      await page.goto(`${market.address}?view=ticket&id=${ticket}`)
      await fits(page)
      await page.locator('input[name=effort][value=moderate]').check()
      await button(page, 'Investigar').click()

      const analysis = page.locator('#agents .v2-literal').first()
      await analysis.waitFor()
      assert.equal(await analysis.textContent(), written, 'the words of the agent are intact')
      await fits(page)

      const draft = 'Confira também a venda com parcelas já liquidadas.'
      await page.locator('#note').fill(draft)
      const attempt = new URL(page.url()).searchParams.get('id')
      assert.ok(attempt)
      provider.release()
      // The banner follows a finished mission. Its UI deadline starts after the worker finishes.
      await market.desk.idle()
      assert.equal(market.desk.attempt(attempt)?.status, 'ended')
      assert.equal(market.desk.attempt(attempt)?.outcome, 'failed')
      await page.locator('#v2-ready').waitFor()
      assert.equal(await page.locator('#note').inputValue(), draft)

      await page.locator('#v2-ready a').click()
      await page
        .locator('#result')
        .getByRole('heading', { name: 'A venda gerou 2 solicitações de estorno' })
        .waitFor()
      await page.getByText('Confirmada pelo revisor').first().waitFor()
      await fits(page)
      // The words of the agents stay whole, closed at the end of the page.
      const opinion = 'A evidência sustenta o resultado.'
      assert.equal(await page.locator('#result').getByText(opinion).count(), 0)
      assert.equal(await page.locator('#agents').isVisible(), false)
      await page.getByRole('link', { name: 'Agentes e histórico' }).click()
      await page.locator('#agents').getByText(opinion, { exact: true }).waitFor()
      const texts = await page.locator('#agents .v2-literal').allTextContents()
      assert.equal(texts.filter((text) => text === written).length, 2, 'analysis and reading')
      await fits(page)

      await page.getByRole('navigation', { name: 'Filtrar casos' }).getByText('Do revisor').click()
      await page.waitForURL(/cases=review/)
      assert.equal(await page.locator('.v2-case').count(), 1)
      await fits(page)

      await button(page, 'Marcar como revisado').click()
      await page.getByText('Revisado', { exact: true }).waitFor()
      await page.goto(market.address + '?view=missions')
      await page.getByRole('heading', { name: /^Concluídas/ }).waitFor()
      assert.equal(await page.getByRole('heading', { name: /^Esperam você/ }).count(), 0)
      await fits(page)
    })
  })

/** The work stops again after the plan, so the page always refreshes with the reader in it. */
async function openInSteps(context: TestContext) {
  const provider = scriptedAgent()
  let finish = () => {}
  const reading = new Promise<void>((resolve) => (finish = resolve))
  const ask: typeof provider.agents.ask = async (call, signal) => {
    if ('readings' in (call.schema as { properties: object }).properties) await reading
    return provider.agents.ask(call, signal)
  }
  const extra = { delay: 5, allowAssistant: true, agents: { ...provider.agents, ask } }
  const market = releasing(await openMarket(marketFolder(context), extra), () => {
    provider.release()
    finish()
  })
  return { market, plan: provider.release, finish: () => finish() }
}

// The text being read is in a region that is replaced, or in one that stays as it is.
for (const place of ['#agents details[id] pre', '#understood h3'])
  test(`a refresh keeps the open text and the place of the reader at ${place}`, async (t) => {
    const { market, plan, finish } = await openInSteps(t)
    await browse(market, 1440, async (page) => {
      await market.go({ op: 'mission-receive', id: 'one' })
      const ticket = market.desk.tickets()[0]?.id ?? ''
      await page.goto(`${market.address}?view=ticket&id=${ticket}`)
      await button(page, 'Investigar').click()
      // From here until `plan`, the investigation records nothing else.
      await page.getByText('Plano de testes · em andamento').waitFor()
      const raw = page.locator('#agents details[id]').first()
      await raw.locator('summary').first().click()
      const text = page.locator(place).first()
      await text.evaluate((item) => scrollBy(0, item.getBoundingClientRect().top - 100))
      const top = () => text.evaluate((item) => Math.round(item.getBoundingClientRect().top))
      const before = await top()
      assert.ok(before >= 0 && before < 900, 'the text is on the screen')
      assert.ok((await page.evaluate(() => scrollY)) >= 200, 'the reader left the top')

      assert.equal(await page.locator('#plan').count(), 0)
      plan()
      await page.getByText('Leitura dos resultados · em andamento').waitFor()
      assert.ok(await page.locator('#plan').isVisible(), 'a block came in above the text')
      assert.equal(await top(), before, 'the text did not move on the screen')
      assert.equal(await raw.getAttribute('open'), '')

      finish()
      await page.locator('#v2-ready').waitFor()
      assert.equal(await top(), before, 'the end does not move it either')
      assert.equal(await raw.getAttribute('open'), '')
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }))
      await page.locator('main[data-live="false"]').waitFor()
      assert.equal(await page.locator('#v2-ready').count(), 0, 'the result needs no update notice')
    })
  })

test('a failed automated test is investigated, explained and reviewed', async (t) => {
  const { agent } = scripted(diagnosis('automation', 'saldo-atual'), ['previous-screen'])
  const { lab } = openLab(t, { agent })
  lab.execute()
  await lab.idle()
  const failure = lab.failures().find((item) => item.spec.id === 'saldo-apos-cancelamento')
  assert.ok(failure)
  const id = lab.investigate(failure.id)
  await lab.idle()
  const market = await openMarket(marketFolder(t), { failures: lab })
  await browse(market, 390, async (page) => {
    await page.goto(market.address + '?view=missions')
    await page.getByRole('heading', { name: /^Esperam você/ }).waitFor()
    await page.goto(`${market.address}?view=failure&id=${id}`)
    await page.getByText('Correção validada na cópia').waitFor()
    await page.locator('#correction').getByText('O teste original não foi alterado.').waitFor()
    await fits(page)
    await button(page, 'Marcar como revisado').click()
    await page.getByText('Revisado', { exact: true }).waitFor()
    assert.ok(lab.investigation(id)?.readAt)
  })
})
