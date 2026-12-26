/* What a person may copy, lose or read as a failure on the evidence pages. */
import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'

import { chromium, type Page } from 'playwright'

import { propose, saveDelivery } from '../../src/modules/axiom/proofs/delivery.js'
import { serve } from '../../src/modules/axiom/server.js'
import { Workspace } from '../../src/modules/axiom/workspace.js'
import { type Script, single } from '../support/agents.js'
import { delivered, delivery } from '../support/axiom-deliveries.js'

const contact = 'pessoa.ficticia@exemplo.test'
const summary = 'Texto que vai no relatório'

/** The panel over one finished investigation whose agents are scripted. No provider is called. */
async function panelOf(t: TestContext, script: Script = {}) {
  const closing: (() => Promise<void>)[] = []
  // Hooks run in order, and the panel must close before the folder of its data is removed.
  t.after(async () => {
    for (const close of closing) await close()
  })
  const { missions, folder, id } = await delivered(t, script)
  const sources = { zoho: {}, ids: [], projects: [] }
  const profile = { product: 'Mercado Demo', base: '', scopes: [], sources }
  const options = { folder, demo: true, allowAssistant: false, delay: 1, desk: missions }
  const panel = await serve(new Workspace(profile, options))
  closing.push(() => panel.close())
  const browser = await chromium.launch()
  closing.unshift(() => browser.close())
  /** A page that keeps what is copied, away from the clipboard of the computer. */
  const open = async (query: string) => {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
    page.setDefaultTimeout(10_000)
    // Plain text, because the compiler of the tests adds helpers that a page does not have.
    await page.addInitScript({
      content: `window.copied=[]
Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{window.copied.push(text)}}})`,
    })
    await page.goto(`${panel.url}?view=${query}`)
    return page
  }
  return { missions, id, open, review: () => open(`mission-delivery&id=${id}`) }
}

const copied = (page: Page) => page.evaluate<string[]>('window.copied')
const copyButton = (page: Page) => page.getByRole('button', { name: 'Copiar texto' })
const note = (page: Page) => page.locator('#copy-note')
const field = (page: Page) => page.getByRole('textbox', { name: summary })

/** Answer every warning about unsaved changes and count them. */
function warned(page: Page) {
  const state = { count: 0, leave: false }
  page.on('dialog', (dialog) => {
    assert.equal(dialog.type(), 'beforeunload')
    state.count++
    void (state.leave ? dialog.accept() : dialog.dismiss())
  })
  return state
}
type Warned = ReturnType<typeof warned>

/** Press a button whose form must be held by the warning, and stay on the page. */
async function held(page: Page, warnings: Warned, name: string | RegExp) {
  const before = warnings.count
  const asked = page.waitForEvent('dialog')
  await page.getByRole('button', { name }).first().click({ noWaitAfter: true })
  await asked
  assert.equal(warnings.count, before + 1)
}

/** Press a button that must send its form at once. */
async function sent(page: Page, warnings: Warned, name: string | RegExp) {
  const before = warnings.count
  await Promise.all([
    page.waitForEvent('load'),
    page
      .getByRole('button', { name, exact: typeof name === 'string' })
      .first()
      .click(),
  ])
  assert.equal(warnings.count, before)
}

test('only the saved and protected text of a delivery can be copied', async (t) => {
  const { missions, id, review } = await panelOf(t)

  await t.test('the suggested text is copied as it is on the screen', async () => {
    const page = await review()
    await copyButton(page).click()
    await page.getByText('Texto copiado.').waitFor()
    assert.deepEqual(await copied(page), [delivery(missions, id).text])
    await page.close()
  })

  await t.test('a typed contact is only copied after it was protected', async () => {
    const page = await review()
    const original = await field(page).inputValue()
    await field(page).fill(`Avisar ${contact} sobre o resultado.`)
    assert.equal(await copyButton(page).isDisabled(), true)
    await page.getByText('Salve antes de copiar.').waitFor()
    // Even a click that reaches the button copies nothing.
    await copyButton(page).evaluate((button: HTMLButtonElement) => {
      button.disabled = false
      button.click()
    })
    await field(page).fill(original)
    assert.equal(await copyButton(page).isDisabled(), false)
    assert.deepEqual(await copied(page), [])

    await field(page).fill(`Avisar ${contact} sobre o resultado.`)
    await Promise.all([
      page.waitForEvent('load'),
      page.getByRole('button', { name: 'Salvar', exact: true }).click(),
    ])
    const shown = await field(page).inputValue()
    assert.equal(shown, 'Avisar [dado oculto] sobre o resultado.')
    await copyButton(page).click()
    await page.getByText('Texto copiado.').waitFor()
    assert.deepEqual(await copied(page), [shown])
    await page.close()
  })

  await t.test('a refused text stays on the page and is never copied', async () => {
    const page = await review()
    const refused = `Ver http://localhost/painel e falar com ${contact}`
    await field(page).fill(refused)
    await Promise.all([
      page.waitForEvent('load'),
      page.getByRole('button', { name: 'Salvar', exact: true }).click(),
    ])
    assert.equal(await field(page).inputValue(), refused)
    assert.equal(await copyButton(page).isDisabled(), true)
    assert.equal(await note(page).innerText(), 'Corrija e salve o texto antes de copiar.')
    await copyButton(page).evaluate((button: HTMLButtonElement) => {
      button.disabled = false
      button.click()
    })
    assert.deepEqual(await copied(page), [])
    await page.close()
  })

  await t.test('a text that changed in another tab is not copied', async () => {
    const page = await review()
    const { digest } = delivery(missions, id)
    saveDelivery(missions, id, { text: 'Texto da outra aba.', attachments: [], digest })
    await copyButton(page).click()
    await page.getByText('Nada foi copiado. A entrega mudou.').waitFor()
    assert.deepEqual(await copied(page), [])
    await page.reload()
    await copyButton(page).click()
    await page.getByText('Texto copiado.').waitFor()
    assert.deepEqual(await copied(page), ['Texto da outra aba.'])
    await page.close()
  })
})

test('sending one form never loses the changes of another without a warning', async (t) => {
  const { missions, id, review } = await panelOf(t)
  const create = /^Propor teste permanente/
  const waiting = () => missions.proofs?.keys('deliveries').length

  await t.test('the summary and the marked files are kept when the person stays', async () => {
    const page = await review()
    const warnings = warned(page)
    const before = waiting()
    await field(page).fill('Resumo ainda não salvo.')
    await held(page, warnings, create)
    // A second try warns again, because nothing was saved.
    await held(page, warnings, create)
    assert.equal(await field(page).inputValue(), 'Resumo ainda não salvo.')
    assert.equal(waiting(), before, 'the other form was not sent')
    await sent(page, warnings, 'Salvar')
    assert.equal(await field(page).inputValue(), 'Resumo ainda não salvo.')

    await page.getByRole('button', { name: 'Desmarcar todos' }).click()
    await held(page, warnings, create)
    await page.getByText('0 anexos marcados').waitFor()
    await sent(page, warnings, 'Salvar')
    // Marking nothing new is not a change.
    await page.getByRole('button', { name: 'Desmarcar todos' }).click()
    await sent(page, warnings, create)
    await page.close()
  })

  await t.test('a refused text is still unsaved on the page that explains it', async () => {
    const page = await review()
    const warnings = warned(page)
    await field(page).fill('Ver http://localhost/painel')
    await sent(page, warnings, 'Salvar')
    await held(page, warnings, /^Propor /)
    assert.equal(await field(page).inputValue(), 'Ver http://localhost/painel')
    await page.close()
  })

  await t.test('an edited proposal is not lost by running it', async () => {
    if (!(await hasPending())) propose(missions, id, 'CT-02', 'regression')
    const page = await review()
    const warnings = warned(page)
    const proposal = page.getByRole('textbox', { name: 'Texto da proposta' }).first()
    await proposal.fill('Proposta ainda não salva.')
    const run = 'Executar em laboratório temporário'
    await held(page, warnings, run)
    assert.equal(await proposal.inputValue(), 'Proposta ainda não salva.')
    // The edited summary is another change, so saving the proposal has to warn too.
    await field(page).fill('Resumo também editado.')
    await held(page, warnings, 'Salvar texto')
    // The proposal was not sent, so it is still unsaved for the form of the summary.
    await held(page, warnings, 'Salvar')
    assert.equal(await proposal.inputValue(), 'Proposta ainda não salva.')
    warnings.leave = true
    await Promise.all([
      page.waitForEvent('load'),
      page.getByRole('button', { name: 'Salvar texto' }).first().click(),
    ])
    assert.equal(await proposal.inputValue(), 'Proposta ainda não salva.')
    await sent(page, warnings, run)
    await page.close()
  })

  async function hasPending() {
    const page = await review()
    const found = await page.getByRole('textbox', { name: 'Texto da proposta' }).count()
    await page.close()
    return found > 0
  }
})

test('a repeated difference is only a failure when the case ended as one', async (t) => {
  const baseless = {
    ...single,
    title: 'Dois estornos pedidos',
    checks: [{ check: 'refund-count', sale: 'venda1', expected: 2 } as const],
  }
  const answer = { summary: 'Casos.', cases: [baseless] }

  const visit = async (t: TestContext, script: Script, caseId: string) => {
    const { missions, id, open } = await panelOf(t, script)
    const repeated = missions.proofs
      ?.of(id)
      .find((item) => item.caseId === caseId && item.reproduces)
    assert.ok(repeated)
    const attempt = missions.attempt(id)
    const cases = [...(attempt?.cases ?? []), ...(attempt?.reviewCases ?? [])]
    const status = cases.find((item) => item.spec.id === caseId)?.status
    const page = await open(`mission-proof&id=${id}&case=${caseId}&proof=${repeated.id}`)
    return { page, status, id, open }
  }

  await t.test('a case of the reviewer without a base is only a repetition', async (t) => {
    const script = {
      plan: () => ({ summary: 'Um.', cases: [single] }),
      challenge: () => answer,
    }
    const { page, status } = await visit(t, script, 'RV-01')
    assert.equal(status, 'unknown')
    await page.getByText('Repetição do teste.').waitFor()
    await page.getByText('Isso não confirma uma falha.').waitFor()
    await page.getByText('Caso sem conclusão.').waitFor()
    assert.equal(await page.getByText(/Reprodução|falha apareceu/).count(), 0)
    assert.equal(await page.locator('.v2-readings .v2-off').count(), 0)
  })

  await t.test('a case that the reviewer refused is a repetition in every list', async (t) => {
    const script: Script = {
      judge: ({ data }) => ({
        opinion: 'Não concordo.',
        decisions: (data['observacoes'] as { caseId: string }[]).map(({ caseId }) => ({
          caseId,
          agrees: false,
          reason: 'A leitura não basta.',
        })),
      }),
    }
    const { page, status, id, open } = await visit(t, script, 'CT-02')
    assert.equal(status, 'unknown')
    const rounds = page.getByRole('navigation', { name: 'Execuções deste caso' })
    await rounds.getByRole('link', { name: 'Repetição do teste' }).waitFor()
    await page.locator('#about').getByText('Repetição do teste, rodada 2').waitFor()
    assert.equal(await page.getByText(/Reprodução|falha apareceu/).count(), 0)
    const files = await open(`mission-delivery&id=${id}`)
    await files.locator('#files summary', { hasText: 'Repetição do teste' }).waitFor()
    assert.equal(await files.locator('#files').getByText('Reprodução').count(), 0)
  })

  await t.test('a confirmed failure keeps its reproduction', async (t) => {
    const { page, status } = await visit(t, {}, 'CT-02')
    assert.equal(status, 'failed')
    await page.getByText('Reprodução da falha.').waitFor()
    assert.ok((await page.locator('.v2-readings .v2-off').count()) > 0)
    await page.getByRole('link', { name: 'Reprodução' }).waitFor()
  })
})
