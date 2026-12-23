import assert from 'node:assert/strict'
import { createServer, type RequestListener, type ServerResponse } from 'node:http'
import { it, type TestContext } from 'node:test'

import { type Probe, verify } from '../../src/modules/axiom/probes.js'

const probe: Probe = { name: 'Total do pedido', path: '/api/order', field: 'total', expected: '10' }
const offline = 'http://127.0.0.1:4000'
const live = (): AbortSignal => new AbortController().signal

interface Lab {
  base: string
  requests: string[]
}

async function lab(t: TestContext, handler: RequestListener): Promise<Lab> {
  const requests: string[] = []
  const server = createServer((request, response) => {
    requests.push(`${request.method} ${request.url}`)
    handler(request, response)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(async () => {
    server.closeAllConnections()
    await new Promise((resolve) => server.close(resolve))
  })
  const address = server.address()
  assert.ok(address !== null && typeof address === 'object')
  return { base: `http://127.0.0.1:${address.port}`, requests }
}

function send(response: ServerResponse, body: string, status = 200): void {
  response.writeHead(status, { 'content-type': 'application/json' })
  response.end(body)
}

async function single(t: TestContext, handler: RequestListener, item: Probe = probe) {
  const server = await lab(t, handler)
  const [observation] = await verify(server.base, [item], live())
  assert.ok(observation)
  return { observation, requests: server.requests }
}

it('passes after exactly two matching GETs without credentials', async (t) => {
  const credentials: (string | undefined)[] = []
  const { observation, requests } = await single(t, (request, response) => {
    credentials.push(request.headers.authorization, request.headers.cookie)
    send(response, '{"total":10}')
  })
  assert.equal(observation.status, 'passed')
  assert.deepEqual([observation.actual, observation.repeat], ['10', '10'])
  assert.deepEqual(requests, ['GET /api/order', 'GET /api/order'])
  assert.deepEqual(credentials, [undefined, undefined, undefined, undefined])
  assert.equal(observation.steps.length, 3)
  assert.match(observation.steps[0] ?? '', /1ª leitura \(GET http:\/\/127\.0\.0\.1:\d+\/api/)
  assert.match(observation.steps[2] ?? '', /valor esperado/)
})

it('fails only when both reads give the same wrong value', async (t) => {
  const { observation } = await single(t, (_request, response) => send(response, '{"total":9}'))
  assert.equal(observation.status, 'failed')
  assert.deepEqual([observation.expected, observation.actual, observation.repeat], ['10', '9', '9'])
  assert.match(observation.steps[2] ?? '', /mesmo valor divergente/)
})

it('reports unstable values as unknown', async (t) => {
  let count = 9
  const { observation } = await single(t, (_request, response) => {
    count += 1
    send(response, `{"total":${count}}`)
  })
  assert.equal(observation.status, 'unknown')
  assert.deepEqual([observation.actual, observation.repeat], ['10', '11'])
})

it('compares string, boolean and null scalars', async (t) => {
  const server = await lab(t, (_request, response) =>
    send(response, '{"text":"ok","flag":false,"empty":null}'),
  )
  const items = [
    { ...probe, field: 'text', expected: 'ok' },
    { ...probe, field: 'flag', expected: 'false' },
    { ...probe, field: 'empty', expected: 'null' },
  ]
  const result = await verify(server.base, items, live())
  assert.deepEqual(
    result.map((item) => item.status),
    ['passed', 'passed', 'passed'],
  )
  assert.equal(server.requests.length, 6)
})

const unreadable: [string, string, string, number, RegExp][] = [
  ['a missing field', '{"other":10}', 'total', 200, /não está na resposta/],
  ['an inherited property', '{}', 'toString', 200, /não está na resposta/],
  ['an object field', '{"total":{"value":10}}', 'total', 200, /valor escalar/],
  ['an array field', '{"total":[10]}', 'total', 200, /valor escalar/],
  ['an unsafe integer', '{"total":9007199254740993}', 'total', 200, /inteiro fora da faixa segura/],
  ['an empty field', '{"total":""}', 'total', 200, /valor vazio/],
  ['a non-finite number', '{"total":1e999}', 'total', 200, /valor escalar/],
  ['a top-level array', '[10]', 'total', 200, /não é um objeto JSON/],
  ['a non-JSON body', 'segredo interno', 'total', 200, /não é um JSON válido/],
  ['an HTTP error', '{"total":10}', 'total', 500, /status HTTP 500/],
  ['an oversized body', `{"total":10,"x":"${'a'.repeat(70_000)}"}`, 'total', 200, /limite de/],
]
for (const [label, body, field, status, reason] of unreadable) {
  it(`reports ${label} as unknown`, async (t) => {
    const { observation, requests } = await single(
      t,
      (_request, response) => send(response, body, status),
      { ...probe, field },
    )
    assert.equal(observation.status, 'unknown')
    assert.deepEqual([observation.actual, observation.repeat], ['', ''])
    assert.match(observation.steps[0] ?? '', reason)
    assert.doesNotMatch(observation.steps.join(' '), /segredo|aaaa/)
    assert.equal(requests.length, 2)
  })
}

it('does not follow redirects', async (t) => {
  const { observation, requests } = await single(t, (_request, response) => {
    response.writeHead(302, { location: '/elsewhere' })
    response.end()
  })
  assert.equal(observation.status, 'unknown')
  assert.deepEqual(requests, ['GET /api/order', 'GET /api/order'])
})

it('stays unknown when only one read succeeds, without leaking the error', async (t) => {
  let calls = 0
  t.mock.method(globalThis, 'fetch', async () => {
    calls += 1
    if (calls === 1) throw new Error('segredo interno')
    return new Response('{"total":10}')
  })
  const [observation] = await verify('http://127.0.0.1:80', [probe], live())
  assert.ok(observation)
  assert.equal(observation.status, 'unknown')
  assert.deepEqual([observation.actual, observation.repeat], ['', '10'])
  assert.doesNotMatch(observation.steps.join(' '), /segredo/)
})

it('treats an empty response as invalid JSON and requests safe fetch options', async (t) => {
  const fetched = t.mock.method(globalThis, 'fetch', async () => new Response(null))
  const [observation] = await verify(offline, [probe], live())
  assert.equal(observation?.status, 'unknown')
  const options: RequestInit | undefined = fetched.mock.calls[0]?.arguments[1]
  assert.ok(options)
  assert.equal(options.method, 'GET')
  assert.equal(options.redirect, 'error')
  assert.equal(options.credentials, 'omit')
  assert.equal(options.headers, undefined)
})

it('reports a timeout as unknown', async (t) => {
  const original = AbortSignal.timeout.bind(AbortSignal)
  t.mock.method(AbortSignal, 'timeout', () => original(30))
  const { observation } = await single(t, () => {})
  assert.equal(observation.status, 'unknown')
  assert.match(observation.steps[0] ?? '', /tempo limite/)
})

it('stops requesting once the caller aborts during a read', async (t) => {
  const controller = new AbortController()
  const server = await lab(t, () => controller.abort())
  const [observation] = await verify(server.base, [probe], controller.signal)
  assert.ok(observation)
  assert.equal(observation.status, 'unknown')
  assert.match(observation.steps[0] ?? '', /foi cancelada/)
  assert.match(observation.steps[1] ?? '', /não iniciada/)
  assert.equal(server.requests.length, 1)
})

it('sends nothing when already aborted', async (t) => {
  const fetched = t.mock.method(globalThis, 'fetch', async () => new Response('{}'))
  const result = await verify(offline, [probe], AbortSignal.abort())
  assert.equal(result[0]?.status, 'unknown')
  assert.equal(fetched.mock.callCount(), 0)
})

const bases = [
  '',
  'http://localhost:4000',
  'http://127.0.0.2:4000',
  'http://[::1]:4000',
  'https://127.0.0.1:4000',
  'http://127.0.0.1',
  'http://127.0.0.1:0',
  'http://127.0.0.1:70000',
  'http://127.0.0.1:4000/',
  'http://127.0.0.1:4000/api',
  'http://127.0.0.1:4000?a=1',
  'http://127.0.0.1:4000#a',
  'http://user@127.0.0.1:4000',
  'http://127.0.0.1:4000@example.test',
  'http://127.0.0.1:4000\n',
]
it('rejects invalid bases before any request', async (t) => {
  const fetched = t.mock.method(globalThis, 'fetch', async () => new Response('{}'))
  for (const base of bases) {
    await assert.rejects(verify(base, [probe], live()), /Base do laboratório inválida/, base)
  }
  assert.equal(fetched.mock.callCount(), 0)
})

const paths = [
  '',
  'api',
  '//example.test/api',
  '/api//order',
  '/../admin',
  '/api/./order',
  '/api/..',
  '/%2e%2e/admin',
  '/api%2Forder',
  '/api\\order',
  '/api?a=1',
  '/api#a',
  '/api order',
  `/${'a'.repeat(512)}`,
]
it('rejects unsafe paths and malformed probes before any request', async (t) => {
  const fetched = t.mock.method(globalThis, 'fetch', async () => new Response('{}'))
  const invalid = [
    ...paths.map((path) => ({ ...probe, path })),
    { ...probe, name: '' },
    { ...probe, field: '' },
  ]
  for (const item of invalid) {
    const run = verify(offline, [probe, item], live())
    await assert.rejects(run, /Configuração de verificação inválida/, JSON.stringify(item))
  }
  assert.equal(fetched.mock.callCount(), 0)
})

it('accepts twelve probes and rejects thirteen', async (t) => {
  const fetched = t.mock.method(globalThis, 'fetch', async () => new Response('{"total":10}'))
  const many = Array.from({ length: 13 }, () => probe)
  await assert.rejects(verify(offline, many, live()), /no máximo 12/)
  assert.equal(fetched.mock.callCount(), 0)
  const result = await verify(offline, many.slice(1), live())
  assert.equal(result.length, 12)
  assert.equal(fetched.mock.callCount(), 24)
})

it('returns nothing for an empty probe list', async () => {
  assert.deepEqual(await verify(offline, [], live()), [])
})
