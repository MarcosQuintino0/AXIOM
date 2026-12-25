import assert from 'node:assert/strict'
import { join } from 'node:path'
import { test } from 'node:test'
import { pathToFileURL } from 'node:url'

import { webSuite } from '../support/web-suite.js'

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
  const url = pathToFileURL(join(suite, 'tools/limpeza.ts')).href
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
