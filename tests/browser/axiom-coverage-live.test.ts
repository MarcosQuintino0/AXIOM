/* What the person types in the map stays while the page follows a job or saves another choice. */
import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'

import { chromium, type Page } from 'playwright'

import { type CoveragePanel, coveragePanel, startFields } from '../support/coverage-panel.js'

const expected = 'A tela mostra 3 pedidos'
const source = 'Reunião de produto'

/** The panel with an agent that only answers when the test lets it, and one page of the browser. */
async function scene(t: TestContext) {
  let release: () => void = () => undefined
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  // An answer out of the format ends the update without changing the cases.
  const claude = async () => {
    await gate
    return { answer: { nonsense: true }, model: 'fake', tokens: 0 } as never
  }
  // Unblock the fake before teardown closes a panel with an update still in flight.
  t.after(() => release())
  const panel = await coveragePanel(t, { allowed: true, agents: { claude } })
  await panel.post(startFields(), 'view=coverage-setup')
  const browser = await chromium.launch()
  t.after(async () => {
    release()
    await browser.close()
  })
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  page.setDefaultTimeout(10_000)
  const errors: string[] = []
  const dialogs: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('dialog', (dialog) => {
    dialogs.push(dialog.type())
    void dialog.accept()
  })
  const questions = panel.map.need().cases.filter((item) => item.state === 'question')
  const [question, other] = questions
  assert.ok(question && other)
  const open = (query: string) => page.goto(`${panel.url}?${query}`)
  const update = () => panel.post({ op: 'coverage-update', id: 'claude' }, 'view=coverage-changes')
  return { panel, page, errors, dialogs, question, other, open, update, release }
}
const answer = (page: Page) => page.getByRole('textbox', { name: 'Resultado esperado' })
const origin = (page: Page) => page.getByRole('textbox', { name: 'De onde veio a confirmação' })
const bell = (page: Page) => page.locator('.topbar .v2-cov-bell')
const held = (page: Page) => page.getByText('O seu texto continua nesta página')

async function write(page: Page) {
  await page.locator('#coverage-confirm>summary').click()
  await answer(page).fill(expected)
  await origin(page).fill(source)
  await page.locator('h1').click()
}
async function kept(page: Page) {
  assert.equal(await answer(page).inputValue(), expected)
  assert.equal(await origin(page).inputValue(), source)
  assert.ok(await answer(page).isVisible(), 'the detail stays open')
}
/** Wait for complete rounds of the page that follows the job. */
async function rounds(page: Page, count = 3) {
  for (let turn = 0; turn < count; turn++)
    await page.waitForResponse((response) => response.request().resourceType() === 'fetch')
}
const stopped = (page: Page) => page.locator('main[data-live=false]').waitFor()
/** Change a part of the page that is not the form, so that the next round has to redraw it. */
const alter = (page: Page) =>
  page.evaluate(() => {
    document.querySelector('main h1')?.append(' (antigo)')
  })
const redrawn = (page: Page) =>
  page.waitForFunction(() => !document.querySelector('main h1')?.textContent.includes('(antigo)'))
const openVersion = ({ post }: CoveragePanel, version: string) =>
  post(startFields(version), 'view=coverage-setup')

test('an answer survives the rounds and the end of an update, and is then recorded', async (t) => {
  const { panel, page, errors, dialogs, question, open, update, release } = await scene(t)
  await update()
  await open(`view=coverage-case&id=${question.id}`)
  assert.match(await bell(page).innerText(), /Atualizando mapa/)
  await write(page)
  await rounds(page)
  await kept(page)
  await alter(page)
  await redrawn(page)
  await kept(page)

  release()
  await stopped(page)
  await kept(page)
  assert.equal(await page.getByText('Atualizando mapa').count(), 0, 'the alert ends with the job')
  await page.getByRole('button', { name: 'Registrar regra' }).click()
  await page.getByText('Regra confirmada por você').waitFor()
  assert.ok(panel.map.need().rules.some((rule) => rule.text === expected && rule.title === source))
  assert.deepEqual(dialogs, [], 'sending the kept answer asks nothing')
  assert.deepEqual(errors, [])
})

test('opening a detail does not redraw the page', async (t) => {
  const { page, question, open, update } = await scene(t)
  await update()
  await open(`view=coverage-case&id=${question.id}`)
  await page.locator('#coverage-confirm>summary').click()
  const main = await page.locator('main').elementHandle()
  await rounds(page)
  assert.ok(await main?.evaluate((node) => node.isConnected))
})

test('keeping the question does not erase the answer', async (t) => {
  const { panel, page, errors, dialogs, question, other, open } = await scene(t)
  await open(`view=coverage-case&id=${question.id}`)
  await write(page)
  await page.getByRole('button', { name: 'Guardar dúvida' }).click()
  await page.getByRole('button', { name: 'Remover das pendências' }).waitFor()
  assert.deepEqual(panel.map.need().asked, [question.id])
  await kept(page)

  await open(`view=coverage-case&id=${other.id}`)
  assert.deepEqual(dialogs, ['beforeunload'], 'leaving with an answer still asks')
  await page.locator('#coverage-confirm>summary').click()
  assert.equal(await answer(page).inputValue(), '', 'another case starts empty')
  assert.equal(await origin(page).inputValue(), '')
  assert.deepEqual(errors, [])
})

test('an answer that was erased leaves nothing behind', async (t) => {
  const { page, dialogs, question, open } = await scene(t)
  await open(`view=coverage-case&id=${question.id}`)
  await write(page)
  await answer(page).fill('')
  await origin(page).fill('')
  await page.getByRole('button', { name: 'Guardar dúvida' }).click()
  await page.getByRole('button', { name: 'Remover das pendências' }).waitFor()
  assert.equal(await answer(page).inputValue(), '')
  await open('view=coverage')
  assert.deepEqual(dialogs, [])
})

test('another version never receives the answer, and the text is not lost', async (t) => {
  const { panel, page, question, open, update, release } = await scene(t)
  await update()
  await open(`view=coverage-case&id=${question.id}`)
  await write(page)
  // Without an answer from the server the page stays as it is while the version changes.
  await page.route('**/*', (route) => route.abort())
  release()
  while (panel.map.update.running) await new Promise((done) => setTimeout(done, 10))
  await openVersion(panel, '2.5.0')
  assert.ok(panel.map.caseOf(question.id), 'the same case exists in both versions')
  await page.unroute('**/*')
  // The failed round paused the page, so the choice of the person is what brings the news.
  await page.getByRole('button', { name: 'Guardar dúvida' }).click()
  await held(page).waitFor()
  await kept(page)
  assert.deepEqual(panel.map.need().asked, [], 'the other version did not change')

  await page.getByRole('link', { name: 'Atualizar página' }).click()
  await held(page).waitFor({ state: 'detached' })
  await page.locator('#coverage-confirm>summary').click()
  assert.equal(await answer(page).inputValue(), '', 'the new version starts empty')
})

test('a round that finds another version holds the page and stops following', async (t) => {
  const { panel, page, question, open, update, release } = await scene(t)
  await update()
  await open(`view=coverage-case&id=${question.id}`)
  await write(page)
  let resume: () => void = () => undefined
  const wait = new Promise<void>((resolve) => {
    resume = resolve
  })
  await page.route('**/*', async (route) => {
    await wait
    await route.continue()
  })
  release()
  while (panel.map.update.running) await new Promise((done) => setTimeout(done, 10))
  await openVersion(panel, '2.5.0')
  resume()
  await held(page).waitFor()
  await kept(page)
  await stopped(page)
  assert.equal(await held(page).count(), 1)
})

test('sources and assistant chosen by the person stay, and the rest follows the server', async (t) => {
  const { panel, page, open, update, release } = await scene(t)
  await update()
  await open('view=coverage-setup')
  const tickets = page.getByRole('checkbox', { name: /Chamados já lidos/ })
  await tickets.uncheck()
  await page.locator('h1').click()
  await alter(page)
  await redrawn(page)
  assert.equal(await tickets.isChecked(), false)
  assert.ok(await page.getByRole('checkbox', { name: /Contrato da API/ }).isChecked())
  release()
  await stopped(page)
  assert.equal(await tickets.isChecked(), false)

  await open('view=coverage-changes')
  const client = page.getByRole('combobox', { name: 'Assistente' })
  await client.selectOption('codex')
  // The page is told to follow once, as it does during the pictures.
  await page.evaluate(() => {
    document.querySelector('main')?.setAttribute('data-live', 'true')
    document.querySelector('main h1')?.append(' (antigo)')
    ;(globalThis as unknown as { follow: () => void }).follow()
  })
  await redrawn(page)
  assert.equal(await client.inputValue(), 'codex')
  assert.equal(panel.map.update.running, false)
})

test('the alert follows the job while a field is in use and keeps its focus', async (t) => {
  const { page, question, open, update, release } = await scene(t)
  await update()
  await open(`view=coverage-case&id=${question.id}`)
  await page.locator('#coverage-confirm>summary').click()
  await answer(page).pressSequentially('A tela')
  release()
  await page.waitForFunction(
    () => !document.querySelector('.topbar')?.textContent.includes('Atualizando mapa'),
  )
  assert.ok(await answer(page).evaluate((field) => field === document.activeElement))
  await answer(page).pressSequentially(' abre')
  assert.equal(await answer(page).inputValue(), 'A tela abre')
})

test('the alert that ends while focused gives the focus to the next button', async (t) => {
  const { page, question, open, update, release } = await scene(t)
  await update()
  await open(`view=coverage-case&id=${question.id}`)
  await bell(page).focus()
  await rounds(page, 2)
  assert.ok(await bell(page).evaluate((link) => link === document.activeElement))
  release()
  await stopped(page)
  assert.equal(await bell(page).count(), 0)
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'theme')
})

test('a new alert appears and a changed one is replaced after a choice', async (t) => {
  const { panel, page, question, open } = await scene(t)
  await open(`view=coverage-case&id=${question.id}`)
  assert.equal(await bell(page).count(), 0)
  panel.box.write('web', 'docs/novo.md', '# Novo\n\nTexto novo.\n')
  await page.getByRole('button', { name: 'Guardar dúvida' }).click()
  await bell(page).filter({ hasText: '1 mudança' }).waitFor()
  panel.box.write('web', 'docs/outro.md', '# Outro\n\nOutro texto.\n')
  await page.getByRole('button', { name: 'Remover das pendências' }).click()
  await bell(page).filter({ hasText: '2 mudanças' }).waitFor()
  assert.equal(await bell(page).count(), 1)
})
