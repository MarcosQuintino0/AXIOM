import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it } from 'node:test'

import { proveSuite } from '../../src/modules/automation/web/prove/index.js'
import { CASE, planText, put, specText } from '../support/web-suite.js'
import { proofs, reasons } from '../support/web-suite-prove.js'
import { classic, FULL, helpers, opening, row, strong, testOf } from '../support/web-suite-tests.js'

const prove = proofs()

// Each proof owns its suite folder and unique item names, so two can share the application.
describe('web suite proof', { concurrency: 2 }, () => {
  // One first proof serves both claims: proving the same two cases twice showed nothing new.
  it('a suite that reads what it saved is ready, and a second proof runs only what changed', async (context) => {
    const cases = [CASE, { ...CASE, id: 'IT-02' }]
    const { result, suite } = await prove(context, `${strong}\n${classic}`, { cases })
    assert.equal(result.veredito, 'pronto', JSON.stringify(result))
    assert.equal(result.entrega, true)
    assert.match(result.matriz.join('\n'), /IT-01: 3\/3 acusadas/)
    assert.match(result.matriz.join('\n'), /IT-02: 3\/3 acusadas/)
    assert.ok(existsSync(join(suite, 'tools/resultados/prova.json')))
    assert.equal(result.provadosAgora, 2)
    const accepted = [{ casos: ['IT-01'], sabotagens: ['campo:x'], motivo: 'anotação' }]
    put(suite, 'tools/plano.json', planText({ cases, accepted }))
    const noted = await proveSuite(suite, FULL)
    assert.equal(noted.veredito, 'pronto', JSON.stringify(noted))
    assert.deepEqual([noted.provadosAgora, noted.provaMantida], [0, 2])
    const weak = classic.replace(
      /\/\/ Validação\n.*/,
      `// Validação\n    await expect(page.getByRole('textbox', { name: 'Nome' })).toHaveValue('')`,
    )
    put(suite, 'tests/itens/salvar.spec.ts', specText(`${helpers}\n${strong}\n${weak}`))
    const worse = await proveSuite(suite, FULL)
    assert.equal(worse.veredito, 'reprovado')
    assert.equal(worse.provadosAgora, 1, JSON.stringify(worse))
    assert.deepEqual(reasons(worse), ['critico-sem-deteccao'])
    assert.match(readFileSync(join(suite, 'docs/regras.md'), 'utf8'), /`IT-01` deve mostrar/)
  })

  it('a kept proof is judged again when the plan stops accepting its gaps', async (context) => {
    const cases = [CASE, { ...CASE, id: 'IT-02', risco: 'comum' }]
    const nothing = testOf(
      'mostrar o título [IT-02]',
      `    const titulo = 'Itens'`,
      opening.split('\n').at(-1) ?? '',
      `    await expect(page.getByRole('heading', { name: titulo })).toBeVisible()`,
    ).replace(
      `const titulo = 'Itens'`,
      `const titulo = 'Itens'\n${opening.split('\n').slice(0, -1).join('\n')}`,
    )
    const names = [
      'nao-grava',
      'campo:name',
      'campo:quantity',
      'campo:category',
      'sucesso-vira-erro',
    ]
    const accepted = [{ casos: ['IT-02'], sabotagens: names, motivo: 'só o título' }]
    const first = await prove(context, `${strong}\n${nothing}`, { cases, accepted })
    assert.equal(first.result.veredito, 'pronto', JSON.stringify(first.result))
    put(first.suite, 'tools/plano.json', planText({ cases }))
    const again = await proveSuite(first.suite, FULL)
    assert.equal(again.provadosAgora, 0)
    assert.deepEqual(reasons(again), ['teste-nao-acusa'], JSON.stringify(again))
  })

  it('a suite still being written can prove the case that is ready', async (context) => {
    const cases = [CASE, { ...CASE, id: 'IT-02' }]
    const only = { only: ['IT-01'], rounds: 1 }
    const { result, suite } = await prove(context, strong, { cases }, undefined, only)
    assert.equal(result.veredito, 'parcial', JSON.stringify(result))
    const missing = await proveSuite(suite, { ...FULL, only: ['IT-02'] })
    assert.deepEqual(reasons(missing), ['caso-sem-teste'])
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
    assert.ok(!existsSync(join(suite, 'tools/resultados/prova.json')))
  })
})
