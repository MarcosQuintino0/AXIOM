import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'

import { chromium } from 'playwright'

import { Center, productSpace } from '../../src/modules/axiom/center.js'
import { Registry } from '../../src/modules/axiom/products.js'
import { serve } from '../../src/modules/axiom/server.js'
import { boardStore } from '../../src/modules/axiom/zoho/board-store.js'
import { type Secrets, zohoLink } from '../../src/modules/axiom/zoho/link.js'
import { childEvent, comment, fakeSprints, ids } from '../support/zoho-sprints.js'

const long = 'Total do pedido fica diferente quando a pessoa troca a quantidade e aplica o cupom'
const items = [
  ...[201, 202, 203, 204, 205].map((number) => ({
    id: String(number * 10),
    number,
    title: `${long} ${number}`,
    status: ids.backlog,
    type: number % 2 ? 'Bug' : 'Atendimento legal',
  })),
  {
    id: '3010',
    number: 301,
    title: `[QUALITY] ${long}`,
    status: ids.active,
    owners: [ids.ana],
    description: `<p>${'Passo a passo do erro. '.repeat(80)}</p><p>FIM</p>`,
  },
  { id: '3110', number: 311, title: '[NC] Falta um centavo', status: '104', parent: '3010' },
]

async function open(t: TestContext) {
  const folder = mkdtempSync(join(tmpdir(), 'axiom-queue-ui-'))
  const service = fakeSprints(items)
  service.events.set('3010', [comment('Corrigido', '2026-01-05T09:00:00Z'), childEvent(311)])
  let saved: Secrets | undefined = {
    clientId: 'synthetic',
    clientSecret: 'synthetic',
    refreshToken: 'synthetic',
  }
  const vault = {
    read: async () => saved,
    save: async (data: Secrets) => void (saved = data),
    clear: async () => void (saved = undefined),
  }
  const product = new Registry(folder).add({ name: 'Loja Demo', base: '' })
  boardStore(folder, product.id).save({
    team: { id: ids.team, name: 'Equipe Demo', workspace: 'equipedemo' },
    project: { id: ids.project, name: 'Loja Demo', number: 12 },
    prefix: 'DEMO',
    sprint: ids.sprint,
    backlog: { id: ids.backlog, name: 'Backlog homologação' },
    active: { id: ids.active, name: 'Em Homologação' },
  })
  const linkFor = () => zohoLink(vault, { fetch: service.fetch })
  const space = productSpace(product, { folder, allowAssistant: false, delay: 0, linkFor })
  const server = await serve(new Center(space))
  const browser = await chromium.launch()
  t.after(async () => {
    await browser.close()
    await server.close()
    rmSync(folder, { recursive: true, force: true, maxRetries: 5 })
  })
  const page = await browser.newPage()
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  const shot = async (name: string) => {
    const target = process.env.AXIOM_SHOTS
    if (target) await page.screenshot({ path: join(target, name + '.png'), fullPage: true })
  }
  return { page, errors, shot, url: server.url }
}

test('the queue fits each width, expands, and the ticket reads well by keyboard', async (t) => {
  const { page, errors, shot, url } = await open(t)
  const cards = page.locator('.v2-qa-card')
  /** Quantity of cards in the first row of the page, and whether the page scrolls sideways. */
  const layout = async (width: number) => {
    await page.setViewportSize({ width, height: 900 })
    await page.goto(url)
    await shot(`queue-${width}`)
    const boxes = await Promise.all((await cards.all()).map((card) => card.boundingBox()))
    const top = Math.min(...boxes.map((box) => box?.y ?? 0))
    const sideways = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    )
    assert.equal(sideways, false, `no sideways scroll at ${width}`)
    return boxes.filter((box) => Math.abs((box?.y ?? 0) - top) < 2).length
  }
  const [wide, medium, narrow] = [await layout(1440), await layout(1100), await layout(390)]
  assert.deepEqual([wide, medium, narrow], [4, 3, 1])

  await page.setViewportSize({ width: 1440, height: 900 })
  await page.getByRole('link', { name: 'Mostrar mais 2 chamados' }).press('Enter')
  await page.getByRole('link', { name: 'Mostrar menos' }).waitFor()
  assert.equal(await cards.count(), 6)
  await shot('queue-all')
  await page.getByRole('link', { name: 'Investigar chamado DEMO-I301' }).click()
  await page.getByRole('heading', { level: 1, name: /QUALITY/ }).waitFor()
  assert.equal(await page.getByText('FIM').isVisible(), false)
  await page.getByText('Descrição completa').press('Enter')
  assert.equal(await page.getByText('FIM').isVisible(), true)
  assert.equal(await page.locator('.v2-qa-start').isVisible(), false)
  await page.getByText('DEMO-I311 · [NC]').click()
  await shot('ticket-1440')
  await page.setViewportSize({ width: 390, height: 900 })
  await shot('ticket-390')
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    ),
    false,
  )
  await page.getByRole('link', { name: 'Fila de QA' }).click()
  await page.getByRole('heading', { name: 'Em Homologação' }).waitFor()
  await page.goto(url + '?view=connections')
  await shot('connections')
  assert.deepEqual(errors, [])
})
