/* Tying tests that already exist to a case, and leaving the dialogs of the map with the keyboard. */
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { test, type TestContext } from 'node:test'

import { type BrowserContextOptions, chromium, type Page } from 'playwright'

import { markerOf } from '../../src/modules/axiom/coverage/model.js'
import { linkStamp } from '../../src/modules/axiom/coverage/stamps.js'
import { credits } from '../../src/modules/axiom/coverage/tests.js'
import { type CoveragePanel, coveragePanel, startFields } from '../support/coverage-panel.js'
import { nav, type Sandbox } from '../support/coverage-product.js'

const ledger = 'specs/financeiro/teto.spec.ts'
const unrelated = 'cenário 07 fecha com valor alto'
const check = '{ expect(1).toBe(1) }'

/** Tests whose names say nothing about the rules of the synthetic manual. */
function suite(box: Sandbox) {
  box.write(
    'qa',
    ledger,
    `test('${unrelated}', () => ${check})
test('cenário 08 <img src=x>', () => ${check})
test.skip('cenário 09 desligado', () => ${check})`,
  )
  box.write('qa', 'specs/abre.spec.ts', "test('cenário 10 só abre', () => { open() })")
}
const caseIn = ({ map }: CoveragePanel, title: string) => {
  const item = map.need().cases.find((entry) => entry.title.includes(title))
  assert.ok(item, title)
  return item
}
async function mapped(t: TestContext, prepare = suite) {
  const panel = await coveragePanel(t, {}, prepare)
  await panel.post(startFields(), 'view=coverage-setup')
  const item = caseIn(panel, 'no máximo')
  return { panel, item, query: `view=coverage-case&id=${item.id}` }
}
const covered = ({ map }: CoveragePanel, id: string) => !!map.tests.get(id)?.some(credits)
/** The part of the page with the search of tests. */
const offered = (html: string) => {
  const found = /<div id="v2-cov-tests">[^]*?<\/details>/.exec(html)?.[0]
  assert.ok(found, 'the case has a search of tests')
  return found
}
const forms = (html: string) => html.match(/name="op" value="coverage-link"/g)?.length ?? 0

test('a test with an unrelated name is found by title or file, linked and taken back', async (t) => {
  const { panel, item, query } = await mapped(t)
  const first = await panel.get(query)
  assert.doesNotMatch(first, /testes? parecidos? no repositório/, 'no title looks like the case')
  assert.equal(forms(offered(first)), 2, 'only the tests that can count')

  for (const words of ['CENARIO 07', 'financeiro/teto', 'valor teto.spec'])
    assert.ok(
      offered(await panel.get(`${query}&q=${encodeURIComponent(words)}`)).includes(unrelated),
      words,
    )
  assert.match(
    offered(await panel.get(`${query}&q=nada-assim`)),
    /Nenhum outro teste para vincular nesta busca/,
  )

  const file = panel.map.need().tests.find((entry) => entry.title === unrelated)?.file ?? ''
  const link = { op: 'coverage-link', id: item.id, file, title: unrelated }
  const linked = await panel.post({ ...link, accepted: '1' }, `${query}&q=07`)
  assert.match(linked.html, /Vínculo confirmado/)
  assert.match(linked.html, /aria-label="Desfazer vínculo: cenário 07/)
  assert.equal(linked.query.get('q'), '07', 'the search stays')
  assert.match(offered(linked.html), /1 teste já está vinculado ao caso/)
  assert.equal(forms(offered(linked.html)), 0, 'a linked test is not offered again')
  assert.ok(covered(panel, item.id))

  const back = await panel.post({ ...link, accepted: '' }, `${query}&q=07`)
  assert.doesNotMatch(back.html, /Desfazer vínculo/)
  assert.match(offered(back.html), /Você marcou que não confere/)
  assert.equal(forms(offered(back.html)), 1, 'a wrong refusal can be corrected')
  assert.equal(covered(panel, item.id), false)
})

test('tests that cannot count are explained, and a forged form gives no credit', async (t) => {
  const { panel, item, query } = await mapped(t)
  const html = offered(await panel.get(`${query}&q=cen%C3%A1rio`))
  assert.match(html, /2 testes não podem contar/)
  assert.doesNotMatch(html, /cenário 09|cenário 10/)
  assert.match(html, /cenário 08 &lt;img src=x&gt;/)
  assert.doesNotMatch(html, /<img src=x>/)

  const { tests } = panel.map.need()
  for (const title of ['cenário 09 desligado', 'cenário 10 só abre']) {
    const known = tests.find((entry) => entry.title === title)
    assert.ok(known, title)
    // The page has no form for it, so this one is forged with everything else right.
    const seen = linkStamp(panel.map.need(), item, known)
    const answer = {
      op: 'coverage-link',
      id: item.id,
      file: known.file,
      title,
      accepted: '1',
      seen,
    }
    const forced = await panel.post(answer, query)
    assert.match(forced.html, /não conta como automação/, title)
    assert.equal(covered(panel, item.id), false, title)
  }
  const invented = { op: 'coverage-link', id: item.id, file: ledger, title: 'inventado' }
  const refused = await panel.post({ ...invented, accepted: '1' }, query)
  assert.match(refused.html, /não está mais no repositório de automação/)
})

test('repeated, similar and marked tests appear once, each in its own place', async (t) => {
  const { panel, item, query } = await mapped(t)
  const similar = `${item.title} no fechamento`
  box(panel, 'specs/a.spec.ts', [similar, 'igual', 'igual', `${markerOf(item.id)} marcado`])
  await panel.post({ op: 'coverage-refresh', id: '' })
  const page = await panel.get(`${query}&q=a.spec`)
  assert.match(page, /1 teste parecido no repositório/)
  const html = offered(page)
  assert.equal(forms(html), 1)
  assert.match(html, /<b>igual<\/b>/)
  assert.match(html, /1 teste já está vinculado ao caso/)
  assert.match(html, /1 teste parecido aparece nas sugestões acima/)
  assert.doesNotMatch(page, /Desfazer vínculo/, 'a mark in the title is not a choice of the person')
})
function box(panel: CoveragePanel, path: string, titles: string[]) {
  const lines = titles.map((title) => `test(${JSON.stringify(title)}, () => ${check})`)
  panel.box.write('qa', path, lines.join('\n'))
}

test('a large suite is limited on screen and every test is still reachable', async (t) => {
  const { panel, query } = await mapped(t)
  const titles = Array.from({ length: 130 }, (_, index) => `lote ${index + 1}`)
  box(panel, 'specs/lote.spec.ts', titles.toReversed())
  await panel.post({ op: 'coverage-refresh', id: '' })
  const all = offered(await panel.get(`${query}&q=lote`))
  assert.match(all, /130 testes podem ser vinculados nesta busca\. Mostrando 20\./)
  assert.equal(forms(all), 20)
  const exact = offered(await panel.get(`${query}&q=lote+1`))
  assert.equal(/<b>([^<]+)<\/b>/.exec(exact)?.[1], 'lote 1', 'the exact title comes first')
})

test('a question and a product without tests have nothing to link', async (t) => {
  const { panel, query } = await mapped(t, () => undefined)
  assert.doesNotMatch(await panel.get(query), /Vincular outro teste/)
  const question = panel.map.need().cases.find((entry) => entry.state === 'question')
  assert.ok(question)
  box(panel, 'specs/a.spec.ts', ['qualquer'])
  await panel.post({ op: 'coverage-refresh', id: '' })
  assert.match(await panel.get(query), /Vincular outro teste/)
  assert.doesNotMatch(
    await panel.get(`view=coverage-case&id=${question.id}`),
    /Vincular outro teste/,
  )
})

async function browse(t: TestContext, panel: CoveragePanel, options: BrowserContextOptions = {}) {
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, ...options })
  const page = await context.newPage()
  page.setDefaultTimeout(10_000)
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  const open = (query: string) => page.goto(`${panel.url}?${query}`)
  return { page, errors, open }
}
const phone = { width: 390, height: 844 }
const desktop = { width: 1440, height: 900 }
/** Accessible name of the control in use. */
const focused = (page: Page) =>
  page.evaluate(() => {
    const active = document.activeElement
    return active?.getAttribute('aria-label') ?? active?.textContent ?? ''
  })

test('the keyboard finds, links and takes back a test without leaving the case', async (t) => {
  const { panel, item, query } = await mapped(t)
  const { page, errors, open } = await browse(t, panel)
  await open(query)
  await page.locator('#coverage-links > summary').focus()
  await page.keyboard.press('Enter')
  const field = page.getByRole('searchbox', { name: 'Buscar teste por nome ou arquivo' })
  await field.focus()
  await field.pressSequentially('teto.spec 07')
  await page.getByText('1 teste pode ser vinculado nesta busca.').waitFor()
  assert.ok(await field.evaluate((input) => input === document.activeElement))
  await page.keyboard.press('Tab')
  assert.equal(await focused(page), `Vincular: ${unrelated}`)
  await page.keyboard.press('Enter')
  await page.getByRole('status').filter({ hasText: 'Vínculo confirmado.' }).waitFor()
  assert.equal(await focused(page), `Desfazer vínculo: ${unrelated}`)
  assert.ok(covered(panel, item.id))
  await page.keyboard.press('Enter')
  await page.getByText('Você marcou que não confere').waitFor()
  assert.equal(await focused(page), `Vincular: ${unrelated}`)
  assert.equal(await field.inputValue(), 'teto.spec 07')
  assert.equal(covered(panel, item.id), false)
  assert.deepEqual(errors, [])
})

test('the search works without script and fits each size, theme and palette', async (t) => {
  const { panel, item, query } = await mapped(t)
  const plain = await browse(t, panel, { javaScriptEnabled: false, viewport: phone })
  await plain.open(query)
  await plain.page.locator('#coverage-links > summary').click()
  await plain.page.getByRole('searchbox').fill('cenario 07')
  await plain.page.getByRole('button', { name: 'Buscar', exact: true }).click()
  await plain.page.getByRole('button', { name: `Vincular: ${unrelated}` }).click()
  await plain.page.getByRole('button', { name: `Desfazer vínculo: ${unrelated}` }).waitFor()
  assert.ok(covered(panel, item.id))

  const { page, open } = await browse(t, panel)
  for (const [name, viewport] of Object.entries({ desktop, phone }))
    for (const palette of ['azul', 'lagoa', 'ambar', 'orquidea'])
      for (const light of [true, false]) {
        await page.setViewportSize(viewport)
        await open(`${query}&q=cen%C3%A1rio`)
        await page.evaluate(
          ([tone, on]) => {
            document.documentElement.dataset.palette = String(tone)
            document.documentElement.classList.toggle('light', Boolean(on))
          },
          [palette, light] as const,
        )
        const label = `${name}-${palette}-${light ? 'light' : 'dark'}`
        const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
        assert.ok(over <= 0, `${label}: horizontal scroll of ${over}`)
      }
})

/** The synthetic product on a local address, so that its screens have real pictures. */
async function pictured(t: TestContext) {
  const server = createServer((_request, response) => {
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(nav)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  const panel = await coveragePanel(t, { base: `http://127.0.0.1:${address.port}` })
  await panel.post(startFields(), 'view=coverage-setup')
  const end = Date.now() + 30_000
  while (panel.map.photos.running && Date.now() < end)
    await new Promise((done) => setTimeout(done, 50))
  const area = panel.map.need().areas.find((entry) => entry.name === 'Pedidos')
  assert.ok(area && panel.map.need().photos[area.id])
  return { panel, query: `view=coverage-area&id=${area.id}` }
}

test('Escape always closes the enlarged picture and gives the focus back', async (t) => {
  const { panel, query } = await pictured(t)
  const { page, errors, open } = await browse(t, panel)
  await open(query)
  const shot = page.locator('.v2-cov-shot')
  const dialog = page.locator('dialog')
  for (let round = 0; round < 12; round++) {
    // The same path of the laboratory: the button, a smaller window, the zoom and then Escape.
    await page.setViewportSize(desktop)
    await shot.click()
    await page.getByRole('button', { name: 'Fechar' }).click()
    await page.setViewportSize(phone)
    await shot.click()
    if (round % 2) await page.getByRole('button', { name: 'Aproximar' }).click()
    if (round % 3 === 0) await page.locator('.v2-cov-full').focus()
    await page.screenshot({ animations: 'disabled' })
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'detached' })
    assert.ok(await shot.evaluate((link) => link === document.activeElement), `round ${round}`)
  }
  assert.deepEqual(errors, [])
})

test('the focus comes back when the page was drawn again behind the dialog', async (t) => {
  const { panel, query } = await pictured(t)
  const { page, open } = await browse(t, panel)
  await open(query)
  await page.locator('.v2-cov-shot').click()
  await page.evaluate(() => {
    const main = document.querySelector('main')
    main?.replaceWith(main.cloneNode(true))
  })
  await page.keyboard.press('Escape')
  await page.locator('dialog').waitFor({ state: 'detached' })
  assert.match(await focused(page), /^Ampliar Tela Pedidos/)
})

test('two quick clicks on the explanation open one dialog, and one Escape closes it', async (t) => {
  const { panel } = await mapped(t)
  const { page, open } = await browse(t, panel)
  await open('view=coverage')
  const answers: string[] = []
  page.on('response', (response) => {
    if (response.url().includes('view=coverage-math')) answers.push(response.url())
  })
  await page.getByRole('link', { name: 'Como calculamos?' }).evaluate((link: HTMLElement) => {
    link.focus()
    link.click()
    link.click()
  })
  await page.locator('dialog').first().waitFor()
  await page.waitForLoadState('networkidle')
  assert.equal(answers.length, 2)
  assert.equal(await page.locator('dialog').count(), 1)
  await page.keyboard.press('Escape')
  await page.locator('dialog').waitFor({ state: 'detached' })
  assert.match(await focused(page), /Como calculamos/)
})
