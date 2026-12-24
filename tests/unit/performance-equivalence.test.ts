import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import test from 'node:test'

import {
  collectResponses,
  compareResponses,
  targetUrl,
} from '../../src/modules/performance/api/equivalence.js'
import { matchesApi, parseProbeFile } from '../../src/modules/performance/api/requests.js'
import { expandVariables } from '../../src/modules/performance/shared/variables.js'

const response = (body: unknown, status = 200) => ({
  status,
  body: JSON.stringify(body),
  contentType: 'application/json',
})

const one = (body: unknown, status?: number) => [
  { requisicao: 'GET /x', resposta: response(body, status) },
]

test('order, values and status are compared field by field', () => {
  const base = {
    content: [
      { id: 1, at: 'a' },
      { id: 2, at: 'b' },
    ],
  }
  const swapped = { content: [base.content[1], base.content[0]] }
  assert.equal(compareResponses(one(base), one(base), []).iguais, 1)
  const order = compareResponses(one(base), one(swapped), [])
  assert.equal(order.iguais, 0)
  assert.equal(order.diferencas[0]!.caminho, 'content[0].id')
  const volatile = {
    content: [
      { id: 1, at: 'z' },
      { id: 2, at: 'b' },
    ],
  }
  assert.equal(compareResponses(one(base), one(volatile), ['content[].at']).iguais, 1)
  assert.equal(compareResponses(one(base), one(base, 500), []).diferencas[0]!.caminho, 'status')
  assert.equal(compareResponses(one({ a: 1 }), one({}), []).diferencas[0]!.alterada, 'ausente')
})

test('rejects unsafe paths and unknown users', () => {
  assert.throws(() => parseProbeFile({ requisicoes: [{ caminho: 'http://x' }] }), /começar com/)
  assert.throws(
    () => parseProbeFile({ requisicoes: [{ caminho: '/a', usuario: 'ninguem' }] }),
    /não declarado/,
  )
  assert.throws(() => targetUrl('http://127.0.0.1:1', '@evil.example/'), /fora do backend/)
  assert.throws(() => expandVariables({ p: '${NAO_EXISTE}' }, {}), /NAO_EXISTE/)
  const request = { metodo: 'GET', caminho: '/api/v1/orders/abc?page=1' }
  assert.equal(matchesApi(request, 'GET /orders/{id}'), true)
  assert.equal(matchesApi(request, 'GET /orders'), false)
  assert.equal(matchesApi(request, 'POST /orders/{id}'), false)
})

test('logs in with variables and sends the token only as a header', async (t) => {
  const server = createServer((request, reply) => {
    reply.setHeader('content-type', 'application/json')
    const login = request.url === '/login'
    const authorized = request.headers.authorization === 'Bearer T'
    reply.end(JSON.stringify(login ? { data: { token: 'T' } } : { auth: authorized }))
  })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  t.after(() => server.close())
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  const file = parseProbeFile({
    usuarios: {
      a: { caminho: '/login', corpo: { password: '${SENHA}' }, campo_token: 'data.token' },
    },
    requisicoes: [
      { caminho: '/x', usuario: 'a' },
      { metodo: 'POST', caminho: '/y' },
    ],
  })
  const collected = await collectResponses(file, `http://127.0.0.1:${address.port}`, {
    SENHA: 's',
  })
  assert.equal(collected.length, 1)
  assert.equal(collected[0]!.resposta.body, '{"auth":true}')
  assert.ok(!collected[0]!.requisicao.includes('Bearer'))
})
