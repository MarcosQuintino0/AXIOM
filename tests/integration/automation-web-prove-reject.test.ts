import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { CASE, specText } from '../support/web-suite.js'
import { proofs, reasons } from '../support/web-suite-prove.js'
import { helpers, opening, status, strong, testOf } from '../support/web-suite-tests.js'

const prove = proofs()

// Each proof owns its suite folder and unique item names, so two can share the application.
describe('web suite proof refusals', { concurrency: 2 }, () => {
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
    const outside = `  raw('deve abrir a lista', { tag: '@IT-01' }, async ({ page }) => {
    // Preparação
    // Ação
    await page.goto('/')
    // Validação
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
      `import { falharChamada } from '../../suporte/respostas.ts'\n` +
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
    const second = strong.replace('@IT-01', '@IT-02').replace('mostrar', 'listar')
    const { result } = await prove(context, `${wrong}\n${second}`, {
      cases: [CASE, { ...CASE, id: 'IT-02' }],
      defects: [{ id: 'D1', casos: ['IT-01'], esperado: 'maiúsculas', observado: 'como digitado' }],
    })
    assert.equal(result.veredito, 'pronto-com-defeitos', JSON.stringify(result))
    assert.match(result.defeitos?.join() ?? '', /^D1 IT-01: Error: expect/)
  })

  it('a result that changes between rounds is unstable', async (context) => {
    const flaky = `  test('deve alternar a cada execução', { tag: '@IT-01' }, async ({ page }) => {
    // Preparação
    const { appendFileSync, readFileSync } = await import('node:fs')
    appendFileSync('vezes.log', 'x')
    // Ação
    await page.goto('/')
    // Validação
    expect(readFileSync('vezes.log', 'utf8').length % 2).toBe(1)
  })`
    const { result } = await prove(context, flaky)
    assert.equal(result.veredito, 'reprovado')
    assert.deepEqual(reasons(result), ['instavel'])
  })
})
