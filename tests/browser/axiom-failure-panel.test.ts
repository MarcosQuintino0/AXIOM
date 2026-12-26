import assert from 'node:assert/strict'
import { join } from 'node:path'
import { test } from 'node:test'

import { chromium, type Page } from 'playwright'

import { type FailureLab, openFailureLab } from '../../src/modules/axiom/failure-lab/lab.js'
import { marketFolder, openMarket } from '../support/axiom-market.js'
import { diagnosis, scripted, shortPatience } from '../support/failure-lab.js'

async function investigateFromHome(page: Page, address: string, failures: FailureLab) {
  await page.goto(address)
  await page.getByRole('button', { name: 'Rodar testes' }).click()
  await failures.idle()
  await page.goto(address)
  await page
    .getByRole('button', { name: 'Investigar falha de Saldo zerado após o cancelamento' })
    .click()
  await page.waitForURL(/view=failure&id=F-1/)
  await failures.idle()
  await page.reload()
  const result = page.locator('main')
  await result.getByText('Falha da automação').first().waitFor()
  await result.getByText('Correção validada na cópia').waitFor()
  await result.getByText('A cópia passou em 2 de 2 execuções.').waitFor()
  const print = await page.locator('img.v2-shot').first().getAttribute('src')
  assert.ok(print)
  const answer = await page.request.get(address + print)
  assert.match(answer.headers()['content-type'] ?? '', /^image\/png/)
}

test('from the main page, a person runs the tests, investigates a failure and sees the proof', async (t) => {
  const folder = marketFolder(t)
  const { agent } = scripted(diagnosis('automation', 'saldo-atual'))
  const failures = openFailureLab({
    folder: join(folder, 'mercado-demo'),
    allowAssistant: true,
    agent,
    patience: shortPatience,
  })
  const market = await openMarket(folder, { failures, allowAssistant: true })
  try {
    const browser = await chromium.launch()
    try {
      const page = await browser.newPage()
      page.setDefaultTimeout(10_000)
      await investigateFromHome(page, market.address, failures)
    } finally {
      await browser.close()
    }
  } finally {
    await market.close()
  }
})
