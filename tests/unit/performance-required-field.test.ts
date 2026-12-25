import assert from 'node:assert/strict'
import test from 'node:test'

import { compareResponses } from '../../src/modules/performance/api/equivalence.js'
import { parseProbeFile } from '../../src/modules/performance/api/requests.js'
import {
  callsLiteralRead,
  checkRequiredField,
} from '../../src/modules/performance/api/required-field.js'

const file = (ignorar: string[], ...requests: object[]) =>
  parseProbeFile({ requisicoes: requests.length ? requests : [{ caminho: '/orders' }], ignorar })

const answer = (body: unknown) => [
  {
    requisicao: 'GET /orders',
    resposta: { status: 200, body: JSON.stringify(body), contentType: 'application/json' },
  },
]

/** Each family changes only the protected field, so hiding it makes the versions look equal. */
const families = [
  {
    field: 'total',
    before: { total: 3, at: 'a' },
    after: { total: 4, at: 'a' },
    hidden: ['', 'total'],
    visible: ['totals', 'at', 'Total', 'data.total', 'total[]'],
  },
  {
    field: 'items[].total',
    before: { items: [{ total: 3, tax: 1 }] },
    after: { items: [{ total: 4, tax: 1 }] },
    hidden: ['', 'items', 'items[]', 'items[].total'],
    visible: ['items[0].total', 'items[0]', 'items.total', 'items[].tax', 'items[].totals', 'item'],
  },
  {
    field: 'items[].prices[].value',
    before: { items: [{ prices: [{ value: 3 }] }] },
    after: { items: [{ prices: [{ value: 4 }] }] },
    hidden: [
      '',
      'items',
      'items[]',
      'items[].prices',
      'items[].prices[]',
      'items[].prices[].value',
    ],
    visible: ['items[].price', 'prices', 'items[].prices[0].value', 'items[].prices[].currency'],
  },
  {
    field: '[].total',
    before: [{ total: 3 }],
    after: [{ total: 4 }],
    hidden: ['', '[]', '[].total'],
    visible: ['total', '[0]', '[][]'],
  },
  {
    field: 'grid[][].value',
    before: { grid: [[{ value: 3 }]] },
    after: { grid: [[{ value: 4 }]] },
    hidden: ['', 'grid', 'grid[]', 'grid[][]', 'grid[][].value'],
    visible: ['grid[].value', 'grid[][].other', 'grid[0][0].value'],
  },
]

test('the check agrees with what the real comparison hides', () => {
  for (const { field, before, after, hidden, visible } of families) {
    for (const path of hidden) {
      assert.equal(compareResponses(answer(before), answer(after), [path]).iguais, 1, path)
      assert.equal(checkRequiredField(file(['at', path]), field), 'hidden', `${field} by ${path}`)
    }
    for (const path of visible) {
      assert.equal(compareResponses(answer(before), answer(after), [path]).iguais, 0, path)
      assert.equal(checkRequiredField(file([path]), field), 'compared', `${field} by ${path}`)
    }
    assert.equal(checkRequiredField(file([]), field), 'compared')
  }
})

test('a path that cannot be checked is never reported as compared', () => {
  const unsupported = ['', '.total', 'items[0].total', 'items.0.total', 'items[]total', 'a..b']
  for (const field of [...unsupported, 'items[', 'items[].', 'a b', 'a#b', '0'])
    assert.equal(checkRequiredField(file([]), field), 'unsupported', field)
})

test('only a GET of the very same fixed path belongs to the operation', () => {
  const calls = (request: object, api = 'GET /orders') => callsLiteralRead(file([], request), api)
  assert.equal(calls({ caminho: '/orders' }), true)
  for (const other of ['/admin/orders', '/orders/']) {
    const exact = { caminho: '/orders' }
    const alias = { caminho: other }
    assert.equal(callsLiteralRead(file([], alias, exact), 'GET /orders'), false)
    assert.equal(callsLiteralRead(file([], exact, alias), 'GET /orders'), false)
  }
  assert.equal(calls({ metodo: 'get', caminho: '/orders?page=1&sort=a' }), true)
  for (const caminho of ['/admin/orders', '/orders/', '/orders/1', '/Orders', '/orders#x'])
    assert.equal(calls({ caminho }), false, caminho)
  assert.equal(calls({ metodo: 'POST', caminho: '/orders', leitura: true }), false)
  for (const api of ['POST /orders', 'get /orders', ' GET /orders', 'GET  /orders', '/orders'])
    assert.equal(calls({ caminho: '/orders' }, api), false, api)
  for (const path of ['/orders/{id}', '/orders/:id', '/orders?x=1', '/a/../orders', '/', '/a%2Fb'])
    assert.equal(calls({ caminho: path }, 'GET ' + path), false, path)
})
