import assert from 'node:assert/strict'
import { test } from 'node:test'

import { inspectContracts } from '../../src/modules/automation/api/contract.js'

test('contract hints isolate bounds without using examples, responses or external documents as rules', () => {
  const operation = {
    parameters: [
      {
        name: 'limit',
        in: 'query',
        schema: { type: 'integer', minimum: 1, maximum: 20, default: 10 },
      },
    ],
    requestBody: {
      required: true,
      content: {
        'application/json': {
          schema: {
            type: 'object',
            required: ['seat'],
            properties: {
              seat: { type: 'string', enum: ['a', 'b'], example: 'unverified' },
              more: { $ref: 'other.json' },
            },
          },
        },
      },
    },
    responses: { '201': {}, '422': {}, default: {}, 'x-data': {} },
  }
  const hints = inspectContracts([
    {
      id: 'A',
      kind: 'openapi',
      content: JSON.stringify({ paths: { '/slots': { post: operation } } }),
    },
  ])
  const view = hints('A', '/slots', 'POST')
  assert.deepEqual(view?.responseCodes, ['201', '422', 'default'])
  assert.equal(view?.body?.fields[0]?.enumSize, 2)
  assert.equal(view?.body?.fields[0]?.required, true)
  assert.equal(view?.body?.fields[1]?.review, true)
  const limit = view?.operationParameters[0]
  assert.ok(limit && 'limits' in limit)
  assert.deepEqual(limit.limits, { minimum: 1, maximum: 20 })
  assert.doesNotMatch(JSON.stringify(view), /unverified|other.json|10/u)
  assert.equal(hints('A', '/slots', 'GET'), null)
  assert.equal(hints('B', '/slots', 'POST'), null)
})

test('duplicate OpenAPI keys cannot silently replace an operation', () => {
  assert.throws(
    () =>
      inspectContracts([{ id: 'contract', kind: 'openapi', content: '{"paths":{},"paths":{}}' }]),
    /Ambiguous/,
  )
  assert.equal(
    inspectContracts([{ id: 'unsupported', kind: 'openapi', content: 'yaml' }])(
      'unsupported',
      '/',
      'GET',
    ),
    null,
  )
})

test('local JSON references retain required fields and leave cycles, siblings and external inputs unresolved', () => {
  const ref = ($ref: string) => ({ $ref })
  const schema = {
    type: 'object',
    required: ['price'],
    properties: {
      price: ref('#/definitions/price~1unit'),
      external: ref('foreign.json#/definitions/price'),
      chain: ref('#/definitions/a'),
      sibling: { ...ref('#/definitions/price~1unit'), maximum: 30 },
      unknown: ref('#/definitions/missing'),
    },
  }
  const definitions = {
    'price/unit': { type: 'integer', minimum: 1, example: 777 },
    a: ref('#/definitions/b'),
    b: ref('#/definitions/a'),
    offer: schema,
    body: {
      required: true,
      content: { 'application/json': { schema: ref('#/definitions/offer') } },
    },
    sort: { in: 'query', name: 'sort', schema: { type: 'string', enum: ['asc', 'desc'] } },
  }
  const post = { requestBody: ref('#/definitions/body'), parameters: [ref('#/definitions/sort')] }
  const input = { paths: { '/offers': { post } }, definitions }
  const inspect = inspectContracts([
    { kind: 'openapi', id: 'offers', content: JSON.stringify(input) },
  ])
  const hints = inspect('offers', '/offers', 'POST')
  assert.equal(hints?.body?.required, true)
  const [price, ...pending] = hints?.body?.fields ?? []
  assert.equal(price?.required, true)
  assert.deepEqual(price?.limits, { minimum: 1 })
  assert.equal(pending.length, 4)
  assert.ok(pending.every((field) => field.review))
  const sort = hints?.operationParameters[0]
  assert.ok(sort && 'enumSize' in sort)
  assert.equal(sort.enumSize, 2)
  assert.doesNotMatch(JSON.stringify(hints), /777|foreign|maximum/u)
})
