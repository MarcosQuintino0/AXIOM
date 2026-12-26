import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test, type TestContext } from 'node:test'

import { type BrowserContext, chromium, type Page } from 'playwright'

import { beginCapture } from '../../src/modules/axiom/proofs/capture.js'
import type { BeginCapture } from '../../src/modules/axiom/proofs/recorder.js'
import { serve } from '../../src/modules/axiom/server.js'
import { Workspace } from '../../src/modules/axiom/workspace.js'
import { completeOf, investigate, openProofs } from '../support/axiom-proofs.js'

/** The real page of the product, with shorter reading pauses. */
const quick: BeginCapture = (options) => beginCapture({ ...options, pace: 0.05 })
const caseId = 'CT-02'

/** The panel with one failure that was really recorded, and a browser that only sees it. */
async function recorded(t: TestContext) {
  const closing: (() => Promise<void>)[] = []
  // Hooks run in order, and the panel must close before the folder of its data is removed.
  t.after(async () => {
    for (const close of closing) await close()
  })
  const { desk, folder } = openProofs(t, quick)
  const id = investigate(desk, '4527')
  await desk.idle()
  const profile = {
    product: 'Mercado Demo',
    base: '',
    scopes: [],
    sources: { zoho: {}, ids: [], projects: [] },
  }
  const options = { folder, demo: true, allowAssistant: false, delay: 1, desk }
  const panel = await serve(new Workspace(profile, options))
  const browser = await chromium.launch()
  closing.push(
    () => browser.close(),
    () => panel.close(),
  )
  const errors: string[] = []
  const visit = async (context: BrowserContext) => {
    const page = await context.newPage()
    page.setDefaultTimeout(15_000)
    page.on('pageerror', (error) => errors.push(error.message))
    // A refusal of the content policy arrives as an error of the console.
    page.on('console', (message) => message.type() === 'error' && errors.push(message.text()))
    page.on('request', (request) => {
      if (!request.url().startsWith(panel.url)) errors.push('external request ' + request.url())
    })
    return page
  }
  return { desk, id, url: panel.url, browser, visit, errors }
}

const scrolls = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)

test('a person watches, compares and hands over a recorded failure', async (t) => {
  const { desk, id, url, browser, visit, errors } = await recorded(t)
  const [original, repeated] = completeOf(desk, id, caseId)
  assert.ok(original && repeated)
  const proofPage = `${url}?view=mission-proof&id=${id}&case=${caseId}&proof=${original.id}`

  await t.test('two clicks lead from the result to the video, which plays and seeks', async () => {
    const page = await visit(await browser.newContext({ viewport: { width: 1440, height: 900 } }))
    await page.goto(`${url}?view=mission&id=${id}`)
    await page.getByRole('link', { name: new RegExp(`^Ver evidência de ${caseId}`) }).click()
    await page.waitForFunction(() => (document.querySelector('video')?.readyState ?? 0) > 0)
    const steps = page.locator('[data-seek]')
    const asked = Number(await steps.last().getAttribute('data-seek')) / 1000
    assert.ok(asked > 0)
    await steps.last().press('Enter')
    await page.waitForFunction(
      (time) => (document.querySelector('video')?.currentTime ?? 0) >= time,
      asked,
    )
    await page.locator('[data-seek][aria-current]').first().waitFor()
    await page.close()
  })

  await t.test('the images and the repetition open on the same stage', async () => {
    const page = await visit(await browser.newContext({ viewport: { width: 1440, height: 900 } }))
    await page.goto(proofPage)
    await page.getByRole('link', { name: 'Próxima' }).click()
    const image = page.locator('#stage img')
    await image.waitFor()
    assert.ok(await image.evaluate((item: HTMLImageElement) => item.naturalWidth > 600))
    await page.getByRole('link', { name: 'Reprodução' }).click()
    await page.getByText('a falha apareceu de novo').waitFor()
    assert.match(page.url(), new RegExp(`proof=${repeated.id}`))
    await page.getByRole('link', { name: 'Execução original' }).waitFor()
    await page.locator('#requests summary').first().click()
    await page.locator('#requests').getByText('Enviado', { exact: true }).first().waitFor()
    await page.close()
  })

  await t.test('ranges of the video are answered, and an unknown file is not', async () => {
    const video = original.media.find((item) => item.kind === 'video')
    assert.ok(video)
    const address = `${url}?view=proof-media&id=${id}&media=`
    const part = await fetch(address + video.id, { headers: { range: 'bytes=4-9' } })
    assert.equal(part.status, 206)
    assert.equal(part.headers.get('content-range'), `bytes 4-9/${video.bytes}`)
    assert.equal(part.headers.get('content-type'), 'video/webm')
    const whole = Buffer.from(await (await fetch(address + video.id)).arrayBuffer())
    assert.deepEqual(Buffer.from(await part.arrayBuffer()), whole.subarray(4, 10))
    const beyond = await fetch(address + video.id, {
      headers: { range: `bytes=${video.bytes}-` },
    })
    assert.equal(beyond.status, 416)
    const other = await fetch(`${url}?view=proof-media&id=4521-1-1&media=${video.id}`)
    assert.equal(other.status, 404, 'a file is only served inside its own investigation')
  })

  await t.test('evidence, delivery and preferences fit a phone', async () => {
    const page = await visit(await browser.newContext({ viewport: { width: 390, height: 844 } }))
    for (const query of [
      `mission&id=${id}`,
      `mission-proof&id=${id}&case=${caseId}`,
      `mission-delivery&id=${id}`,
      'settings',
    ]) {
      await page.goto(`${url}?view=${query}`)
      assert.equal(await scrolls(page), false, query)
    }
    await page.close()
  })

  await t.test('the downloaded package has only what the person marked', async () => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const page = await visit(context)
    await page.goto(`${url}?view=mission-delivery&id=${id}`)
    await page.getByRole('button', { name: 'Desmarcar todos' }).click()
    await page.getByText('0 anexos marcados').waitFor()
    const image = original.media.find((item) => item.kind === 'screenshot')
    assert.ok(image)
    // The first execution of a failure starts open.
    const count = page.locator(`details[id="files-${original.id}"][open] > summary small`)
    await count.getByText(/^0 de \d+ marcados$/).waitFor()
    await page.locator(`input[name=attachments][value="${image.id}"]`).check()
    await count.getByText(/^1 de \d+ marcados$/).waitFor()
    await page.getByText('1 anexo marcado').waitFor()
    const text = 'Resumo conferido por uma pessoa.'
    await page.getByRole('textbox', { name: 'Texto que vai no relatório' }).fill(text)
    const waiting = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Baixar pacote técnico' }).click()
    const download = await waiting
    assert.match(download.suggestedFilename(), /\.zip$/)
    const content = readFileSync(await download.path())
    const names = content.toString('latin1')
    assert.match(names, /imagem-\d+\.png/)
    assert.doesNotMatch(names, /\.webm/)
    await page.getByText('Preparando pacote técnico').waitFor()
    assert.equal(
      await page.getByRole('textbox', { name: 'Texto que vai no relatório' }).inputValue(),
      text,
    )
    await page.close()
  })

  await t.test('deleted files are explained, and their data stay', async () => {
    const page = await visit(await browser.newContext({ viewport: { width: 1440, height: 900 } }))
    await page.goto(`${url}?view=mission-delivery&id=${id}`)
    await page.getByText('Apagar vídeos e imagens desta investigação').click()
    await page.getByRole('button', { name: 'Apagar os arquivos' }).click()
    await page.goto(proofPage)
    await page.getByText('As imagens foram apagadas a pedido de uma pessoa.').waitFor()
    await page.getByRole('heading', { name: 'Dados antes e depois' }).waitFor()
    const video = original.media.find((item) => item.kind === 'video')
    const gone = await fetch(`${url}?view=proof-media&id=${id}&media=${video?.id}`)
    assert.equal(gone.status, 410)
    await page.close()
  })
  assert.deepEqual(errors, [])
})
