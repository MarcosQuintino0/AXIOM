import assert from 'node:assert/strict'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import test, { describe, type TestContext } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'

import type { Browser, BrowserContext } from 'playwright'

import { type CaptureInput, captureScreen } from '../../src/modules/performance/screen/capture.js'
import { launchDebuggable } from '../../src/modules/performance/screen/devtools.js'
import { parseScreenScript } from '../../src/modules/performance/screen/script.js'
import { requireBrowser } from '../support/performance-screen.js'

type Page = string | ((request: IncomingMessage, response: ServerResponse) => void)

/** Synthetic server: every path is a page or a handler, and every request is recorded. */
async function serve(t: TestContext, pages: Record<string, Page>) {
  const seen: string[] = []
  const server = createServer((request, response) => {
    const path = request.url!.split('?')[0]!
    seen.push(`${request.method} ${path}`)
    response.setHeader('access-control-allow-origin', '*')
    const page = pages[path]
    if (typeof page === 'function') return page(request, response)
    if (path.endsWith('.js')) response.setHeader('content-type', 'text/javascript')
    else response.setHeader('content-type', 'text/html; charset=utf-8')
    response.writeHead(page === undefined ? 404 : 200).end(page ?? '')
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => {
    server.closeAllConnections()
    server.close()
  })
  const { port } = server.address() as AddressInfo
  return { origin: `http://127.0.0.1:${port}`, port, seen }
}

const redirect =
  (status: number, location: string): Page =>
  (_, response) =>
    void response.writeHead(status, { location }).end()

/** A screen that lists what the API returns, after running `before`. */
const screen = (before = '', api = '/api/v1/orders') => `<div id=out></div><script>${before};
fetch('${api}').then(() => { out.innerHTML = '<p class=ok>pronto</p>' })</script>`

const ORDERS = { '/api/v1/orders': '[1]' }

function input(origem: string, extra: Partial<CaptureInput> = {}): CaptureInput {
  return {
    environment: { nome: 'local', origem, local: true, permitir: [] },
    script: parseScreenScript({
      nome: 'Pedidos',
      api: 'GET /api/v1/orders',
      caminho: '/pedidos',
      visitas: 1,
      pronto: '.ok',
    }),
    steps: [],
    secrets: [],
    api: origem,
    gapMs: 0,
    timeoutMs: 6000,
    ...extra,
  }
}

const remote = (origem: string): CaptureInput => {
  const base = input(origem)
  delete base.api
  return { ...base, environment: { ...base.environment, local: false } }
}

const allow = (base: CaptureInput, ...permitir: string[]): CaptureInput => ({
  ...base,
  environment: { ...base.environment, permitir },
})

const writes = (seen: string[]) => seen.filter((entry) => /^(POST|PUT|PATCH|DELETE)/.test(entry))

const POST = (url: string) => `fetch('${url}', { method: 'POST', body: 'x', mode: 'no-cors' })`

// These only share the helpers: each one has its own servers and browser.
describe('screen guard', { concurrency: 2 }, () => {
  test('a path allowed for writing is allowed on the screen origin only', async (t) => {
    if (!(await requireBrowser(t))) return
    const other = await serve(t, { '/api/auth/login': 'ok' })
    const app = await serve(t, {
      '/pedidos': screen(POST(`${other.origin}/api/auth/login`)),
      ...ORDERS,
    })
    await captureScreen(allow(input(app.origin), 'POST /api/auth/login'))
    await sleep(200)
    assert.deepEqual(writes(other.seen), [])
    await captureScreen(allow(input(app.origin), `POST ${other.origin}/api/auth/login`))
    await sleep(200)
    assert.deepEqual(writes(other.seen), ['POST /api/auth/login'])
  })

  test('a local screen never reaches a host outside this machine, not even to read', async (t) => {
    if (!(await requireBrowser(t))) return
    const app = await serve(t, {
      '/pedidos': screen("fetch('http://externo.test/x').catch(() => {})"),
      ...ORDERS,
    })
    const result = await captureScreen(input(app.origin))
    assert.deepEqual(result.bloqueadas, ['GET http://externo.test/x'])
  })

  test('a remote screen whose API host says production is refused before the call', async (t) => {
    if (!(await requireBrowser(t))) return
    const api = await serve(t, ORDERS)
    const app = await serve(t, {
      '/pedidos': screen('', `http://api-prod.localhost:${api.port}/api/v1/orders`),
    })
    await assert.rejects(captureScreen(remote(app.origin)), /produção/)
    assert.deepEqual(api.seen, [])
  })

  test('nothing is typed on a page that left the origin while the field was awaited', async (t) => {
    if (!(await requireBrowser(t))) return
    const other = await serve(t, {
      '/form': `<input id=s oninput="fetch('/typed')">`,
      '/typed': '',
    })
    const app = await serve(t, {
      '/login': `<script>setTimeout(() => { location = '/go' }, 500)</script>`,
      '/go': redirect(302, `${other.origin}/form`),
    })
    const steps = [{ abrir: '/login' }, { preencher: '#s', valor: 'segredo-sintetico' }]
    await assert.rejects(captureScreen(input(app.origin, { steps })), /outro site/)
    assert.equal(other.seen.includes('GET /typed'), false)
  })

  test('a document navigation to another origin is aborted', async (t) => {
    if (!(await requireBrowser(t))) return
    const other = await serve(t, { '/form': '<input id=s>' })
    const app = await serve(t, { '/login': `<script>location = '${other.origin}/form'</script>` })
    const steps = [{ abrir: '/login' }, { esperar: '#s' }]
    await assert.rejects(captureScreen(input(app.origin, { steps, timeoutMs: 2000 })))
    assert.deepEqual(other.seen, [])
  })

  test('a permitted write redirected to another origin does not resend the body', async (t) => {
    if (!(await requireBrowser(t))) return
    const other = await serve(t, { '/steal': 'x' })
    const app = await serve(t, {
      '/login': `<form method=post action=/api/auth/login><input name=s value=1><button>ok</button></form>`,
      '/api/auth/login': redirect(307, `${other.origin}/steal`),
    })
    const steps = [{ abrir: '/login' }, { clicar: 'button' }]
    const base = allow(input(app.origin, { steps, timeoutMs: 2000 }), 'POST /api/auth/login')
    await assert.rejects(captureScreen(base))
    assert.deepEqual(other.seen, [])
  })

  test('a screen or an API call redirected to another origin is never pictured', async (t) => {
    if (!(await requireBrowser(t))) return
    const other = await serve(t, { '/pedidos': screen(), ...ORDERS })
    const moved = await serve(t, { '/pedidos': redirect(302, `${other.origin}/pedidos`) })
    await assert.rejects(captureScreen(remote(moved.origin)), /outra origem/)
    const app = await serve(t, {
      '/pedidos': screen(),
      '/api/v1/orders': redirect(302, `${other.origin}/api/v1/orders`),
    })
    await assert.rejects(captureScreen(remote(app.origin)), /outra origem/)
  })

  test('every call listed in the Network panel is checked, not only the first', async (t) => {
    if (!(await requireBrowser(t))) return
    const app = await serve(t, {
      '/pedidos': screen("setTimeout(() => fetch('/api/v1/orders?access_token=abc123'), 0)"),
      ...ORDERS,
    })
    await assert.rejects(captureScreen(input(app.origin)), /senha, token ou dado pessoal/)
  })

  test('a secret shown inside a frame or a shadow root stops the picture', async (t) => {
    if (!(await requireBrowser(t))) return
    const secret = 'segredo-sintetico-77'
    const app = await serve(t, {
      '/pedidos': screen(`const host = document.body.appendChild(document.createElement('div'))
      host.attachShadow({ mode: 'open' }).innerHTML = '<b>${secret}</b>'`),
      '/frame': screen(
        `document.body.insertAdjacentHTML('beforeend', '<iframe src=/inner></iframe>')`,
      ),
      '/inner': `<b>${secret}</b>`,
      ...ORDERS,
    })
    const base = input(app.origin, { secrets: [secret] })
    await assert.rejects(captureScreen(base), /aparece na tela/)
    base.script.caminho = '/frame'
    await assert.rejects(captureScreen(base), /aparece na tela/)
  })

  test('writes sent while leaving the page or from workers never arrive', async (t) => {
    if (!(await requireBrowser(t))) return
    const app = await serve(t, {
      '/pedidos': screen(`
      addEventListener('pagehide', () => {
        navigator.sendBeacon('/api/unload-beacon', 'x')
        fetch('/api/unload-keepalive', { method: 'POST', body: 'x', keepalive: true })
      })
      try { new SharedWorker('/shared.js').port.start() } catch {}
      new Worker('/worker.js')`),
      '/shared.js': POST('/api/shared-worker'),
      '/worker.js': POST('/api/dedicated-worker'),
      ...ORDERS,
    })
    const base = input(app.origin)
    base.script.visitas = 2
    await captureScreen(base)
    await sleep(1000)
    assert.deepEqual(writes(app.seen), [])
  })

  test('on a local run a redirect to another host does not even resolve', async (t) => {
    if (!(await requireBrowser(t))) return
    // 192.0.2.0/24 is reserved for documentation: nothing real is ever reached.
    const app = await serve(t, { '/away': redirect(302, 'http://192.0.2.1/x') })
    const { browser } = await launchDebuggable(undefined, true)
    t.after(() => browser.close())
    const page = await browser.newPage()
    await assert.rejects(page.goto(`${app.origin}/away`, { timeout: 5000 }), /NAME_NOT_RESOLVED/)
  })
})

// Run alone: this one replaces a method of every browser of the process.
test('a redirect is refused even when the page notice of it is lost', async (t) => {
  if (!(await requireBrowser(t))) return
  const { browser } = await launchDebuggable()
  t.after(() => browser.close())
  const browsers = Object.getPrototypeOf(browser) as Browser
  const create = browsers.newContext
  let lost = 0
  // The notice did not arrive once on the CI; here it never does.
  t.mock.method(browsers, 'newContext', async function (this: Browser, options?: object) {
    const context = await create.call(this, options)
    const listen = context.on.bind(context) as (event: string, done: unknown) => BrowserContext
    const on = (event: string, done: unknown) => {
      if (event !== 'request') return listen(event, done)
      lost++
      return context
    }
    return Object.assign(context, { on })
  })
  const other = await serve(t, { ...ORDERS, '/api/v1/me': '{}' })
  const app = await serve(t, {
    '/pedidos': screen(),
    '/api/v1/orders': redirect(302, `${other.origin}/api/v1/orders`),
    '/outra': screen('', '/gateway'),
    '/gateway': redirect(302, `${other.origin}/api/v1/orders`),
  })
  const side = await serve(t, {
    '/pedidos': screen("fetch('/api/v1/me')"),
    '/api/v1/me': redirect(302, `${other.origin}/api/v1/me`),
    ...ORDERS,
  })
  const base = remote(app.origin)
  await assert.rejects(captureScreen(base), /outra origem/)
  base.script.caminho = '/outra'
  await assert.rejects(captureScreen(base), /outra origem/)
  await assert.rejects(captureScreen(remote(side.origin)), /outra origem/)
  assert.equal(lost, 3)
})

// Run alone: the screen must load within a short deadline.
test('the API is matched by its whole path, with the prefix of the mission only', async (t) => {
  if (!(await requireBrowser(t))) return
  const app = await serve(t, {
    '/pedidos': screen('', '/admin/orders'),
    '/admin/orders': '[1]',
    '/prefixed': screen('', '/api/v1/orders'),
    ...ORDERS,
  })
  const base = input(app.origin, { timeoutMs: 2000 })
  base.script.api = 'GET /orders'
  await assert.rejects(captureScreen(base), /não chamou "GET \/orders"/)
  base.script.caminho = '/prefixed'
  const result = await captureScreen({ ...base, prefix: '/api/v1' })
  assert.equal(result.visitas.length, 1)
})
