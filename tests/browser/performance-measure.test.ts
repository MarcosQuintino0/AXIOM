import assert from 'node:assert/strict'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import test, { type TestContext } from 'node:test'

import {
  measureRound,
  type RoundInput,
} from '../../src/modules/performance/screen/measure/round.js'
import { requireBrowser } from '../support/performance-screen.js'

const LOGIN = `<form method="post" action="/login"><input name="u"><button>Entrar</button></form>`

/** Data arrives by fetch and only an attribute flips when it is on screen; writes are attempted. */
const SCREEN = `<div id="tela" data-estado="carregando"></div><script src="/app.js"></script>`

const APP = `fetch('/api/dados').then((r) => r.json()).then(async (lista) => {
  tela.textContent = lista.join(', ')
  tela.dataset.estado = 'pronto'
  await fetch('/api/escrita', { method: 'POST' }).catch(() => {})
  await fetch('/api/reenvio', { method: 'POST', body: 'x' }).catch(() => {})
  navigator.sendBeacon('/api/escrita', 'x')
})`

interface Seen {
  requests: string[]
}

const signedIn = (request: IncomingMessage) => request.headers.cookie?.includes('s=1') ?? false

function answer(request: IncomingMessage, response: ServerResponse): void {
  const path = request.url!.split('?')[0]!
  const send = (status: number, headers: Record<string, string>, body = '') =>
    void response.writeHead(status, headers).end(body)
  const html = { 'content-type': 'text/html; charset=utf-8' }
  if (path === '/entrar') return send(200, html, LOGIN)
  if (path === '/login') return send(303, { 'set-cookie': 's=1; Path=/', location: '/tela' })
  if (path === '/api/reenvio') return send(307, { location: '/api/escrita' })
  if (path === '/app.js')
    return send(200, { 'content-type': 'text/javascript', 'cache-control': 'max-age=3600' }, APP)
  if (!signedIn(request)) return send(302, { location: '/entrar' })
  if (path === '/tela') return send(200, html, SCREEN)
  return send(200, { 'content-type': 'application/json' }, '["um","dois"]')
}

async function serve(t: TestContext) {
  const seen: Seen = { requests: [] }
  const server = createServer((request, response) => {
    seen.requests.push(`${request.method} ${request.url}`)
    answer(request, response)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => {
    server.closeAllConnections()
    server.close()
  })
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  return { origin, seen }
}

const STEPS = [
  { abrir: '/entrar' },
  { preencher: 'input[name=u]', valor: 'sintetico' },
  { clicar: 'button' },
  { esperar: '#tela' },
]

const input = (origem: string, steps: RoundInput['steps']): RoundInput => ({
  environment: {
    nome: 'local',
    origem,
    local: true,
    permitir: ['POST /login', 'POST /api/reenvio'],
  },
  steps,
  ready: '#tela[data-estado="pronto"]',
  timeoutMs: 20_000,
  path: '/tela',
  profile: 'computador',
  visits: 1,
})

test('a measured visit keeps the login, blocks writes and reuses the cache', async (t) => {
  if (!(await requireBrowser(t))) return
  const app = await serve(t)
  const round = await measureRound(input(app.origin, STEPS))
  const [first, second] = round.visits.map((item) => item.visit)

  const writes = app.seen.requests.filter((entry) => entry.startsWith('POST /api/escrita'))
  assert.deepEqual(writes, [], 'no write reaches the server, not even through a 307')
  assert.equal(app.seen.requests.filter((entry) => entry === 'POST /login').length, 1)
  assert.ok(round.blocked.includes('POST /api/escrita'), round.blocked.join())

  assert.equal(first!.tipo, 'primeira')
  assert.equal(second!.tipo, 'retorno')
  for (const visit of [first!, second!]) {
    assert.equal(new URL(visit.url).pathname, '/tela')
    assert.ok(visit.medidas.dados_prontos_ms! > 0)
    assert.equal(
      visit.divisao!.total_ms,
      visit.divisao!.esperando_servidor_ms +
        visit.divisao!.executando_e_desenhando_ms +
        visit.divisao!.baixando_arquivos_ms +
        visit.divisao!.outro_ms,
    )
    assert.ok(visit.chamadas.some((call) => call.caminho === '/api/dados'))
  }
  assert.equal(
    app.seen.requests.filter((entry) => entry === 'GET /app.js').length,
    2,
    'once after signing in and once on the first visit: the return visit uses the cache',
  )
  assert.ok(second!.medidas.bytes.script < first!.medidas.bytes.script)
})

test('a screen that falls back to the login page gives no number', async (t) => {
  if (!(await requireBrowser(t))) return
  const app = await serve(t)
  await assert.rejects(measureRound(input(app.origin, [])), /login|pronto/)
})
