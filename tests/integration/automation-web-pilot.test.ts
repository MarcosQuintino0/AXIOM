import assert from 'node:assert/strict'
import { test } from 'node:test'

import { proveSuite } from '../../src/modules/automation/web/prove/index.js'
import { CASE, makeRunnable, planText, put, specText, webSuite } from '../support/web-suite.js'
import { startWebApp } from '../support/web-suite-app.js'
import { classic, FULL, helpers, opening, strong, testOf } from '../support/web-suite-tests.js'

test('a repeated proof stops at the case that is still wrong and never delivers it', async (context) => {
  const app = await startWebApp()
  context.after(() => app.close())
  const { suite } = webSuite(context)
  makeRunnable(suite, app.url)
  const write = (name: string, body: string) =>
    put(suite, `tests/itens/${name}.spec.ts`, specText(`${helpers}\n${body}`))
  put(suite, 'plano.json', planText({ cases: [CASE, { ...CASE, id: 'IT-02' }] }))
  write('classico', classic)
  write('salvar', strong)
  await proveSuite(suite, { ...FULL, rounds: 1, phases: new Set(['rodadas']) })

  write('salvar', testOf('Salvar aceita o item [IT-01]', opening))
  const stopped = await proveSuite(suite, FULL)
  assert.equal(stopped.veredito, 'reprovado', JSON.stringify(stopped))
  assert.equal(stopped.entrega, false)
  assert.match(JSON.stringify(stopped.alertas), /prova-interrompida.*IT-01/)
  assert.doesNotMatch(stopped.matriz.join(), /IT-02/)

  write('salvar', strong)
  const ready = await proveSuite(suite, FULL)
  assert.equal(ready.veredito, 'pronto', JSON.stringify(ready))
  assert.equal(ready.entrega, true)
  assert.match(ready.matriz.join('\n'), /IT-01[^]*IT-02/)
})
