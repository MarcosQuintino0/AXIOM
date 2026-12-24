import assert from 'node:assert/strict'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { pathToFileURL } from 'node:url'

import {
  pilotCases,
  pilotReasons,
  rememberCases,
} from '../../src/modules/automation/web/prove/pilot.js'
import { put, specText, webSuite } from '../support/web-suite.js'

const IDS = ['IT-01', 'IT-02', 'IT-03', 'IT-04']
const reason = (codigo: string, casos: string[]) => ({ codigo, casos, correcao: '' })

function writeSpec(suite: string, id: string, action = 'reload') {
  const body = `  test('Abre [${id}]', async ({ page }) => {\n    await page.${action}()\n  })`
  put(suite, `tests/itens/${id.toLowerCase()}.spec.ts`, specText(body))
}

function fourSpecs(context: TestContext) {
  const { suite } = webSuite(context)
  for (const id of IDS) writeSpec(suite, id)
  return suite
}

test('the pilot holds what failed or changed, and nothing on the first run', (context) => {
  const suite = fourSpecs(context)
  assert.deepEqual(pilotCases(suite, IDS), [])
  rememberCases(suite, IDS, [reason('teste-nao-acusa', ['IT-02'])])
  assert.deepEqual(pilotCases(suite, IDS), ['IT-02'])
  writeSpec(suite, 'IT-03', 'goBack')
  assert.deepEqual(pilotCases(suite, IDS), ['IT-02', 'IT-03'])
  rememberCases(suite, ['IT-02', 'IT-03'], [])
  assert.deepEqual(pilotCases(suite, IDS), [])
})

test('a pilot of most of the suite is not worth running first', (context) => {
  const suite = fourSpecs(context)
  rememberCases(suite, IDS, [reason('falha-sem-defeito', ['IT-01', 'IT-02', 'IT-03'])])
  assert.deepEqual(pilotCases(suite, IDS), [])
})

test('a run that broke as a whole does not mark any case as healthy', (context) => {
  const suite = fourSpecs(context)
  rememberCases(suite, IDS, [reason('teste-nao-acusa', ['IT-02'])])
  rememberCases(suite, IDS, [reason('execucao-falhou', [])])
  assert.deepEqual(pilotCases(suite, IDS), ['IT-02'])
})

test('what depends on the other tests is left to the full proof', () => {
  const own = reason('teste-nao-acusa', ['IT-01'])
  assert.deepEqual(pilotReasons([reason('critico-sem-deteccao', ['IT-01']), own]), [own])
})

interface Cleaning {
  limparNoFim: (
    fixtures: { page: null },
    use: (limpeza: {
      registrar: (nome: string, desfazer: () => Promise<unknown>) => void
    }) => Promise<void>,
  ) => Promise<void>
}

test('cleanup undoes neighbors of one kind together and keeps the order between kinds', async (context) => {
  const { suite } = webSuite(context)
  const url = pathToFileURL(join(suite, 'src/suporte/limpeza.ts')).href
  const { limparNoFim } = (await import(url)) as Cleaning
  const ended: string[] = []
  let running = 0
  let most = 0
  const undo = (name: string) => async () => {
    most = Math.max(most, ++running)
    await new Promise((done) => setTimeout(done, 5))
    running--
    ended.push(name)
  }
  await limparNoFim({ page: null }, (limpeza) => {
    limpeza.registrar('cliente 1', undo('cliente 1'))
    for (let index = 0; index < 12; index++)
      limpeza.registrar(`produto ${index}`, undo(`produto ${index}`))
    limpeza.registrar('pedido 1', undo('pedido 1'))
    return Promise.resolve()
  })
  assert.equal(most, 5)
  assert.equal(ended.length, 14)
  assert.equal(ended[0], 'pedido 1')
  assert.equal(ended.at(-1), 'cliente 1')
  const broken = limparNoFim({ page: null }, (limpeza) => {
    limpeza.registrar('produto 1', () => Promise.reject(new Error('409')))
    return Promise.resolve()
  })
  await assert.rejects(broken, /Falha na limpeza.*produto 1: 409/)
})
