import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { after, before, describe, it, type TestContext } from 'node:test'

import { type ProveOptions, proveSuite } from '../../src/modules/automation/web/prove/index.js'
import {
  CASE,
  makeRunnable,
  type PlanParts,
  planText,
  put,
  specText,
  webSuite,
} from '../support/web-suite.js'
import { startWebApp } from '../support/web-suite-app.js'

let app: Awaited<ReturnType<typeof startWebApp>>

before(async () => {
  app = await startWebApp()
})
after(() => app.close())

/** Shared steps live outside the tests: the check refuses a page locator repeated between them. */
const helpers = `  async function salvar(page, caminho, botao, nome, quantidade) {
    await page.goto(caminho)
    await page.getByRole('textbox', { name: 'Nome' }).fill(nome)
    await page.getByRole('spinbutton', { name: 'Quantidade' }).fill(quantidade)
    await page.getByRole('button', { name: botao }).click()
  }
  const linha = (page, nome) => page.getByRole('row', { name: nome })
  const aviso = (page) => page.getByRole('status')`

const named = `    const nome = identidade().letras(12)
    limpeza.registrar('item ' + nome, () => request.delete('/api/items?name=' + nome))`
const opening = `${named}
    await salvar(page, '/', 'Salvar', nome, '7')`
const status = `    await expect(aviso(page)).toHaveText('Item ' + nome + ' salvo')`
const row = `    await expect(linha(page, nome + ' 7 geral')).toBeVisible()`

const testOf = (title: string, ...lines: string[]) =>
  `  test('${title}', async ({ page, request, limpeza }) => {\n${lines.join('\n')}\n  })`

const strong = testOf('Salvar mostra o item informado [IT-01]', opening, status, row)

const classic = testOf(
  'Gravar pelo formulário clássico mostra o item [IT-02]',
  named,
  `    await salvar(page, '/classic', 'Gravar', nome, '3')
    await expect(linha(page, nome + ' 3')).toBeVisible()`,
)

async function prove(
  context: TestContext,
  tests: string,
  plan: PlanParts = {},
  spec = specText(`${helpers}\n${tests}`),
  options: Partial<ProveOptions> = {},
) {
  const { suite } = webSuite(context)
  makeRunnable(suite, app.url)
  put(suite, 'tests/itens/salvar.spec.ts', spec)
  put(suite, 'plano.json', planText(plan))
  const started = Date.now()
  const result = await proveSuite(suite, {
    rounds: 3,
    workers: 4,
    limit: 8,
    phases: new Set(['check', 'rodadas', 'sabotagem']),
    only: undefined,
    ...options,
  })
  context.diagnostic(`${result.veredito} em ${Date.now() - started} ms`)
  assert.ok(!existsSync(join(suite, '.prova-tmp')), 'temporary files remain')
  return { result, suite }
}

const reasons = (result: { motivos: (string | { codigo: string })[] }) =>
  result.motivos.map((item) => (typeof item === 'string' ? item : item.codigo))

// Each proof owns its suite folder and unique item names, so two can share the application.
describe('web suite proof', { concurrency: 2 }, () => {
  it('a suite that reads what it saved is ready, for JSON and classic forms', async (context) => {
    const { result, suite } = await prove(context, `${strong}\n${classic}`, {
      cases: [CASE, { ...CASE, id: 'IT-02' }],
    })
    assert.equal(result.veredito, 'pronto', JSON.stringify(result))
    assert.equal(result.entrega, true)
    assert.match(result.matriz.join('\n'), /IT-01: 3\/3 acusadas/)
    assert.match(result.matriz.join('\n'), /IT-02: 3\/3 acusadas/)
    assert.ok(existsSync(join(suite, 'evidencias/prova.json')))
  })

  it('a suite that trusts the success message is rejected', async (context) => {
    const weak = testOf('Salvar avisa que gravou [IT-01]', opening, status)
    const { result } = await prove(context, weak)
    assert.equal(result.veredito, 'reprovado')
    assert.deepEqual(reasons(result), ['critico-sem-deteccao'])
    assert.match(JSON.stringify(result.motivos), /nao-grava, campo:quantity/)
  })

  const wrong = testOf(
    'Salvar mostra o nome em maiúsculas [IT-01]',
    opening,
    `    await expect(page.getByRole('cell', { name: nome.toUpperCase(), exact: true })).toBeVisible({ timeout: 500 })`,
  )

  it('a failing test without a declared defect rejects the suite', async (context) => {
    const { result } = await prove(context, wrong)
    assert.equal(result.veredito, 'reprovado')
    assert.deepEqual(reasons(result), ['falha-sem-defeito'])
  })

  it('a test that leaves the proof mechanism out is not accepted', async (context) => {
    const outside = `  raw('Abre a lista [IT-01]', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByRole('heading', { name: 'Itens' })).toBeVisible()
  })`
    const spec = `import { test as raw } from '@playwright/test'\n` + specText(outside)
    const { result } = await prove(context, strong, {}, spec)
    assert.equal(result.veredito, 'reprovado')
    assert.deepEqual(reasons(result), ['teste-sem-mecanismo'])
  })

  it('a declared defect that stays red is delivered with the defect', async (context) => {
    const second = strong.replace('[IT-01]', '[IT-02]').replace('mostra o', 'lista o')
    const { result } = await prove(context, `${wrong}\n${second}`, {
      cases: [CASE, { ...CASE, id: 'IT-02' }],
      defects: [{ id: 'D1', casos: ['IT-01'], esperado: 'maiúsculas', observado: 'como digitado' }],
    })
    assert.equal(result.veredito, 'pronto-com-defeitos', JSON.stringify(result))
    assert.match(result.defeitos?.join() ?? '', /^D1 IT-01: Error: expect/)
  })

  it('a result that changes between rounds is unstable', async (context) => {
    const flaky = `  test('Alterna a cada execução [IT-01]', async ({ page }) => {
    const { appendFileSync, readFileSync } = await import('node:fs')
    appendFileSync('vezes.log', 'x')
    await page.goto('/')
    expect(readFileSync('vezes.log', 'utf8').length % 2).toBe(1)
  })`
    const { result } = await prove(context, flaky)
    assert.equal(result.veredito, 'reprovado')
    assert.deepEqual(reasons(result), ['instavel'])
  })

  it('a cleanup that fails once is tried again, and a partial run never says ready', async (context) => {
    const once = `    let vezes = 0
    limpeza.registrar('recusa a primeira', () =>
      vezes++ ? Promise.resolve() : Promise.reject(new Error('412')),
    )`
    const spec = testOf('Salvar mostra o item informado [IT-01]', once, opening, row)
    const { result, suite } = await prove(context, spec, {}, undefined, {
      rounds: 1,
      phases: new Set(['rodadas']),
    })
    assert.equal(result.veredito, 'parcial', JSON.stringify(result))
    assert.equal(result.entrega, false)
    assert.ok(!existsSync(join(suite, 'evidencias/prova.json')))
  })
})
