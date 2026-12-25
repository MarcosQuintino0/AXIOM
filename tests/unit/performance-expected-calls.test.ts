import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  type Collected,
  refusalDetails,
  skippedWrites,
} from '../../src/modules/performance/api/equivalence.js'
import { compareCalls } from '../../src/modules/performance/screen/behavior/calls.js'

const shape = (chamadas: string[]) => ({ chamadas, simultaneas: 1 })
const rows = Array.from({ length: 100 }, (_, index) => `GET /api/items/${index + 1}/price`)
const batch = ['GET /api/prices?ids=1,2,3']

const compare = (changed: string[], declared: Parameters<typeof compareCalls>[3], before = rows) =>
  compareCalls(shape(before), shape(before), shape(changed), declared)

test('accepts {id} in a declared call and ignores a query that was not written', () => {
  const found = compare(batch, [
    { chamada: 'GET /api/items/{id}/price', de: 100, para: 0 },
    { chamada: 'GET /api/prices', de: 0, para: 1 },
  ])
  assert.equal(found.refused, undefined)
  assert.equal(found.matched.length, 2)
  const other = compare(batch, [{ chamada: 'GET /api/prices?ids=9', de: 0, para: 1 }])
  assert.equal(other.matched.length, 0)
})

test('shows the lines ready to copy, with the whole addresses', () => {
  const long = `GET /api/${'very-long-name-'.repeat(10)}`
  const { refused } = compare([long], [])
  assert.ok(refused!.alterada.includes(long))
  assert.match(
    refused!.alterada,
    /\{ "chamada": "GET \/api\/items\/\{id\}\/price", "de": 100, "para": 0 \}/,
  )
  assert.match(refused!.original, /e mais 9\d endereço\(s\)/)
})

test('tells the line when everything that is left of a route was removed', () => {
  const { refused } = compare([], [])
  assert.match(refused!.alterada, /0 vez\(es\)[^]*Se for proposital[^]*"de": 100, "para": 0/)
})

const answer = (metodo: string, caminho: string, status: number): Collected => ({
  item: { metodo, caminho },
  requisicao: `${metodo} ${caminho}`,
  resposta: { status, body: '', contentType: '' },
})

test('tells the status each version answered and that writes are not sent', () => {
  const refused = [answer('GET', '/api/items', 403)]
  const text = refusalDetails(refused, refused, 'GET /api/items')
  assert.match(text, /respondeu 403 na original e 403 na alterada/)
  assert.match(text, /passo anterior/)
  assert.equal(refusalDetails(refused, refused, 'GET /other'), '')
  const file = {
    usuarios: {},
    ignorar: [],
    requisicoes: [refused[0]!.item, { metodo: 'POST', caminho: '/api/items' }],
  }
  assert.equal(skippedWrites(file), 1)
})
