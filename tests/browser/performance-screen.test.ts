import assert from 'node:assert/strict'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import test, { type TestContext } from 'node:test'

import { type CaptureInput, captureScreen } from '../../src/modules/performance/screen/capture.js'
import { launchDebuggable } from '../../src/modules/performance/screen/devtools.js'
import { parseScreenScript } from '../../src/modules/performance/screen/script.js'
import { requireBrowser } from '../support/performance-screen.js'

const PASSWORD = 'senha-sintetica-93'
const DELAYS = [260, 90, 170]

const LOGIN = `<form method="post" action="/api/auth/login"><input id="u" name="u">
<input id="s" name="s" type="password"><button type="submit">Entrar</button></form>`

const STATEMENT = `<table></table><script>
fetch('/api/v1/customers/7f3c-42/statement').then((r) => r.json()).then((list) => {
  document.querySelector('table').innerHTML = list.map((n) => '<tr><td>Pedido ' + n).join('')
})</script>`

const ORDERS = `<h1>Pedidos</h1><p class="email">ana@example.test</p><table></table><script>
fetch('/api/track', { method: 'POST', body: 'x' }).catch(() => {})
navigator.sendBeacon('/api/beacon', 'x')
fetch('/api/v1/orders?size=100').then((r) => r.json()).then((list) => {
  document.querySelector('table').innerHTML = list.map((n) => '<tr><td>Pedido ' + n).join('')
})</script>`

async function site(t: TestContext) {
  const seen: string[] = []
  let visit = 0
  const answer = (request: IncomingMessage, response: ServerResponse) => {
    const path = request.url!.split('?')[0]
    seen.push(`${request.method} ${path}`)
    if (path === '/api/v1/orders' || path === '/api/v1/customers/7f3c-42/statement')
      return void setTimeout(() => response.end('[1,2,3]'), DELAYS[visit++ % DELAYS.length])
    if (path === '/api/auth/login')
      return void response
        .writeHead(303, { location: '/inicio', 'set-cookie': 's=1; Path=/' })
        .end()
    response.setHeader('content-type', 'text/html; charset=utf-8')
    if (path === '/login') return void response.end(LOGIN)
    if (path === '/extrato') return void response.end(STATEMENT)
    if (path === '/preenchido') return void response.end(LOGIN.replace('name="s"', 'value="x"'))
    if (path === '/pedidos' && request.headers.cookie === 's=1') return void response.end(ORDERS)
    response.writeHead(path === '/inicio' ? 200 : 404).end('<p>fim</p>')
  }
  const server = createServer(answer)
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  return { origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, seen }
}

function input(origin: string, extra: Record<string, unknown> = {}): CaptureInput {
  const script = parseScreenScript({
    nome: 'Pedidos > Lista',
    api: 'GET /api/v1/orders',
    caminho: '/pedidos',
    visitas: 3,
    pronto: 'table tr',
    esconder: ['.email'],
    ...extra,
  })
  return {
    environment: {
      nome: 'local',
      origem: origin,
      local: true,
      permitir: ['POST /api/auth/login'],
    },
    script,
    steps: [
      { abrir: '/login' },
      { preencher: '#u', valor: 'alpha.viewer' },
      { preencher: '#s', valor: PASSWORD },
      { clicar: 'button[type=submit]' },
      { esperar: 'p' },
    ],
    secrets: [PASSWORD],
    api: origin,
    gapMs: 0,
    timeoutMs: 10_000,
  }
}

test('the screen and the DevTools list of the median visit become evidence', async (t) => {
  if (!(await requireBrowser(t))) return
  const { origin, seen } = await site(t)
  const result = await captureScreen(input(origin))
  const times = result.visitas.map((visit) => visit.tempo_ms)
  assert.equal(times.length, 3)
  for (const [index, delay] of DELAYS.entries())
    assert.ok(times[index]! >= delay - 5 && times[index]! < delay + 80, `${times[index]}`)
  assert.equal(result.visita_da_imagem, 2)
  assert.equal(result.mediana_ms, times[2])
  assert.ok(result.tela.length > 1000 && result.rede.length > 5000)
  assert.deepEqual(result.bloqueadas.sort(), ['POST /api/beacon', 'POST /api/track'])
  assert.equal(seen.filter((entry) => entry === 'POST /api/auth/login').length, 1)
  assert.equal(seen.filter((entry) => /POST \/api\/(track|beacon)/.test(entry)).length, 0)
  assert.equal(JSON.stringify({ ...result, tela: 0, rede: 0 }).includes(PASSWORD), false)
})

test('a filled password field on screen stops the picture', async (t) => {
  if (!(await requireBrowser(t))) return
  const { origin } = await site(t)
  const filled = input(origin, { caminho: '/preenchido', pronto: 'form', esconder: [] })
  filled.steps = []
  filled.script.api = 'GET /preenchido'
  await assert.rejects(captureScreen(filled), /campo de senha preenchido/)
})

test('a screen that is down or never calls the API is explained', async (t) => {
  if (!(await requireBrowser(t))) return
  const { origin } = await site(t)
  await assert.rejects(captureScreen(input(origin, { caminho: '/nao-existe' })), /não respondeu/)
  const silent = input(origin, { api: 'GET /api/v1/nothing' })
  silent.timeoutMs = 2000
  await assert.rejects(captureScreen(silent), /não chamou "GET \/api\/v1\/nothing"/)
})

test('a machine without Chrome or Edge gets a clear refusal', async () => {
  await assert.rejects(launchDebuggable(['chrome-canary-ausente']), /nada é baixado/)
})

test('on CI a missing browser fails the test instead of skipping it', async (t) => {
  const channels = ['chrome-canary-ausente']
  await assert.rejects(requireBrowser(t, channels, { CI: 'true' }), /nada é baixado/)
})

test('an API with a parameter in its path is found in the DevTools list', async (t) => {
  if (!(await requireBrowser(t))) return
  const { origin } = await site(t)
  const screen = { api: 'GET /api/v1/customers/{id}/statement', caminho: '/extrato', esconder: [] }
  const result = await captureScreen(input(origin, screen))
  assert.equal(result.visitas.length, 3)
  assert.match(result.visitas[0]!.endereco, /customers\/7f3c-42\/statement$/)
  assert.ok(result.marca, 'the time of the call is marked')
})
