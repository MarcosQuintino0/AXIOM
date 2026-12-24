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
import {
  classic,
  FULL,
  helpers,
  opening,
  row,
  status,
  strong,
  testOf,
} from '../support/web-suite-tests.js'

let app: Awaited<ReturnType<typeof startWebApp>>

before(async () => {
  app = await startWebApp()
})
after(() => app.close())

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
  const result = await proveSuite(suite, { ...FULL, ...options })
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

  it('a test of a failure must notice when the failure does not happen', async (context) => {
    const failure = (title: string, last: string) =>
      testOf(
        title,
        `    await falharChamada(page, 'GET', '/api/items')`,
        `    await page.goto('/')`,
        last,
      )
    const notices = failure(
      'Falha ao carregar não mostra itens [IT-01]',
      `    await expect(aviso(page)).toHaveText('Falha ao carregar')`,
    )
    const blind = failure(
      'Falha ao carregar mantém o título [IT-02]',
      `    await expect(titulo(page)).toBeVisible()`,
    )
    const title = `  const titulo = (page) => page.getByRole('heading', { name: 'Itens' })`
    const spec =
      `import { falharChamada } from '../../src/suporte/respostas.ts'\n` +
      specText(`${helpers}\n${title}\n${notices}\n${blind}`)
    const cases = { cases: [CASE, { ...CASE, id: 'IT-02' }] }
    const { result } = await prove(context, '', cases, spec, { rounds: 1 })
    assert.deepEqual(
      result.motivos.map((item) => typeof item !== 'string' && item.casos),
      [['IT-02']],
    )
    assert.match(result.matriz.join('\n'), /IT-02: 0\/\d.*sobreviveu: falha-nao-acontece/)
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
