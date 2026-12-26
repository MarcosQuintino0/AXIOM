import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'

import { type Browser, chromium, type Page } from 'playwright'

import { beginCapture } from '../../src/modules/axiom/proofs/capture.js'
import { deliveryView } from '../../src/modules/axiom/proofs/delivery.js'
import { serve } from '../../src/modules/axiom/server.js'
import { Workspace } from '../../src/modules/axiom/workspace.js'
import { completeOf, investigate, openProofs } from '../support/axiom-proofs.js'

/** Ticket 4521: one failure that was repeated, four approvals and one scenario that never ran. */
async function investigated(t: TestContext) {
  const closing: (() => Promise<void>)[] = []
  // Hooks run in order, and the panel must close before the folder of its data is removed.
  t.after(async () => {
    for (const close of closing) await close()
  })
  const { desk, folder } = openProofs(t, (options) => beginCapture({ ...options, pace: 0.05 }))
  const id = investigate(desk, '4521')
  await desk.idle()
  const sources = { zoho: {}, ids: [], projects: [] }
  const profile = { product: 'Mercado Demo', base: '', scopes: [], sources }
  const panel = await serve(
    new Workspace(profile, { folder, demo: true, allowAssistant: false, delay: 1, desk }),
  )
  closing.push(() => panel.close())
  const browser = await chromium.launch()
  closing.unshift(() => browser.close())
  const cases = desk.attempt(id)?.cases ?? []
  const failed = cases.find((item) => item.status === 'failed')?.spec.id
  const absent = cases.find((item) => !item.results.length)?.spec
  assert.ok(failed && absent)
  return { desk, id, browser, failed, absent, address: `${panel.url}?view=` }
}

async function open(browser: Browser, address: string, width = 1440) {
  const page = await browser.newPage({ viewport: { width, height: 900 } })
  page.setDefaultTimeout(15_000)
  await page.goto(address)
  return page
}

const marked = (page: Page) =>
  page
    .locator('input[name=attachments]:checked')
    .evaluateAll((items) => items.map((item) => item.getAttribute('value') ?? '').toSorted())

test('a person finds what matters without scrolling through every file', async (t) => {
  const { desk, id, browser, failed, absent, address } = await investigated(t)
  const delivery = `${address}mission-delivery&id=${id}`
  const files = deliveryView(desk, id)?.attachments ?? []
  const [first, second] = completeOf(desk, id, failed)
  assert.ok(first && second)
  const saleOf = (proof: typeof first) => proof.steps.at(-1)?.after[0]?.id ?? ''
  assert.notEqual(saleOf(first), saleOf(second))

  await t.test('only the failures are marked, counted by type and saved', async () => {
    const page = await open(browser, delivery)
    await page.getByRole('button', { name: 'Marcar todos', exact: true }).click()
    assert.equal((await marked(page)).length, files.length)
    await page.getByRole('button', { name: 'Só as falhas' }).click()
    const wanted = files.filter((item) => item.caseId === failed)
    const ids = wanted.map((item) => item.id).toSorted()
    assert.deepEqual(await marked(page), ids)
    await page.getByText(`${ids.length} anexos marcados`).waitFor()
    const count = (kind: string) => wanted.filter((item) => item.kind === kind).length
    const videos = count('video')
    const status = page.getByRole('status').filter({ hasText: 'anexos marcados' })
    assert.equal(videos, 2)
    await status.getByText(`${videos} vídeos`).waitFor()
    await status.getByText(`${count('image')} imagens`).waitFor()

    const video = first.media.find((item) => item.kind === 'video')
    await page.locator(`input[value="${video?.id}"]`).uncheck()
    await status.getByText('1 vídeo', { exact: true }).waitFor()
    await page.getByRole('button', { name: 'Salvar', exact: true }).click()
    await page.waitForLoadState()
    const saved = ids.filter((item) => item !== video?.id)
    assert.deepEqual(await marked(page), saved, 'closed groups are sent with the form')
    const kept = deliveryView(desk, id)?.attachments.filter((item) => item.selected) ?? []
    assert.deepEqual(kept.map((item) => item.id).toSorted(), saved)
    await page.close()
  })

  await t.test('each execution is a group, and only the first failure starts open', async () => {
    const page = await open(browser, delivery)
    const groups = page.locator('#files details')
    assert.equal(await groups.count(), new Set(desk.proofs?.of(id).map((item) => item.id)).size)
    assert.equal(await page.locator('#files details[open]').count(), 1)
    const repeated = groups.filter({ hasText: `Reprodução · venda ${saleOf(second)}` })
    await repeated.locator('summary').press('Enter')
    await page
      .getByRole('group', { name: `Reprodução · venda ${saleOf(second)}` })
      .getByRole('checkbox')
      .first()
      .waitFor()
    await page.close()
  })

  await t.test('the buttons that save are close to the start on a phone', async () => {
    const page = await open(browser, delivery, 390)
    const wide = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)
    assert.equal(wide, false)
    assert.equal(await page.locator('#files details[open]').count(), 0)
    const heightOf = (selector: string) =>
      page.locator(selector).evaluate((item) => item.getBoundingClientRect().height)
    const closed = await heightOf('#files')
    await page.locator('#files details').evaluateAll((items) => {
      for (const item of items) item.setAttribute('open', '')
    })
    assert.ok(closed < (await heightOf('#files')) / 2)
    await page.close()
  })

  await t.test('the scenario without evidence is named and leads to the open plan', async () => {
    const page = await open(browser, `${address}mission&id=${id}`)
    const proofs = page.locator('#proofs')
    assert.equal(await proofs.locator('.v2-gallery li').count(), 5)
    await proofs.getByText('1 cenário ficou sem evidência, de 6 no plano.').waitFor()
    await proofs.getByRole('link', { name: `${absent.id} · ${absent.title}` }).waitFor()
    await page.getByText('ela não comprova o sintoma relatado no chamado').waitFor()
    assert.equal(await page.locator('#plan').isVisible(), false)
    await proofs.getByRole('link', { name: 'Ver plano de testes' }).click()
    await page.locator('#plan').getByText(absent.title).waitFor()
    await page.close()
  })

  await t.test('the original and the repetition say which sale the video shows', async () => {
    const address1 = `${address}mission-proof&id=${id}&case=${failed}&proof=`
    const page = await open(browser, address1 + first.id)
    await page.getByText(`Dados usados: venda ${saleOf(first)}.`).waitFor()
    await page.getByText('O vídeo e as imagens abaixo são só desta execução.').waitFor()
    await page.getByRole('link', { name: `Reprodução · venda ${saleOf(second)}` }).click()
    await page
      .getByText(`Execução original: venda ${saleOf(first)}. Repetição: venda ${saleOf(second)}.`)
      .waitFor()
    await page.getByText('O vídeo e as imagens abaixo são só da repetição.').waitFor()
    await page.close()
  })
})
