/* Pictures of the screens at their edges: redirects that leave the product and maps that change. */
import assert from 'node:assert/strict'
import { existsSync, readdirSync } from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { join } from 'node:path'
import { after, before, test, type TestContext } from 'node:test'
import { gzipSync } from 'node:zlib'

import { type Browser, type BrowserContext, chromium, type Page, type Route } from 'playwright'

import type { CoverageOptions } from '../../src/modules/axiom/coverage/engine.js'
import { PhotoFailure, photograph } from '../../src/modules/axiom/coverage/photo.js'
import { fenceRequests } from '../../src/modules/axiom/coverage/photo-requests.js'
import { openShop, sandbox } from '../support/coverage-product.js'

let browser: Browser
before(async () => {
  browser = await chromium.launch()
})
after(() => browser.close())

type Answer = (request: IncomingMessage, response: ServerResponse) => unknown

async function listen(t: TestContext, answer: Answer) {
  const seen: string[] = []
  const server = createServer((request, response) => {
    seen.push(`${request.method} ${request.url}`)
    answer(request, response)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => {
    server.closeAllConnections()
    server.close()
  })
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  return { base: `http://127.0.0.1:${address.port}`, seen }
}

const html = (response: ServerResponse, body: string) =>
  response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(body)
const move = (response: ServerResponse, location: string, status = 302) =>
  response.writeHead(status, { location }).end()
const button = (name: string) => `<button>${name}</button>`

/** A product with fixed pages, beside another local server that must never be asked anything. */
async function site(t: TestContext, pages: (outside: string) => Record<string, Answer>) {
  const outside = await listen(t, (_, response) => html(response, button('Fora')))
  const routes = pages(outside.base)
  const product = await listen(t, (request, response) => {
    const page = routes[request.url ?? '']
    return page ? page(request, response) : response.writeHead(404).end()
  })
  return { ...product, outside: outside.seen }
}
const labels = ({ boxes }: { boxes: { label: string }[] }) => boxes.map((box) => box.label)
const refusal = (pattern: RegExp) => (error: unknown) =>
  error instanceof PhotoFailure && pattern.test(error.message)

test('a screen that redirects to another origin gives no picture and never reaches it', async (t) => {
  const { base, outside } = await site(t, (other) => ({
    '/direto': (_, response) => move(response, `${other}/x`),
    '/salto': (_, response) => move(response, '/direto', 307),
    '/invalido': (_, response) => move(response, 'http://['),
    '/script': (_, response) => html(response, '<script>location.href = "/direto"</script>'),
  }))
  for (const path of ['/direto', '/salto', '/invalido', '/script'])
    await assert.rejects(photograph(browser, base, path), refusal(/fora do endereço/), path)
  assert.deepEqual(outside, [])
})

test('files of the screen that redirect to another origin are blocked, at any hop', async (t) => {
  const { base, seen, outside } = await site(t, (other) => ({
    '/tela': (_, response) =>
      html(
        response,
        `<link rel="stylesheet" href="/estilo.css"><img src="/imagem.png"><script src="/a.js"></script>
        <iframe src="/quadro"></iframe>${button('Salvar')}
        <script>fetch('/dados', { mode: 'no-cors' }).catch(() => {})</script>`,
      ),
    ...Object.fromEntries(
      ['/estilo.css', '/imagem.png', '/quadro', '/dados', '/b.js'].map((path, index) => [
        path,
        (_: IncomingMessage, response: ServerResponse) =>
          move(response, `${other}${path}`, [301, 302, 303, 307, 308][index]),
      ]),
    ),
    '/a.js': (_, response) => move(response, '/b.js'),
  }))
  assert.deepEqual(labels(await photograph(browser, base, '/tela')), ['Salvar'])
  for (const path of ['/estilo.css', '/imagem.png', '/quadro', '/dados', '/b.js'])
    assert.ok(seen.includes(`GET ${path}`), `${path} was tried`)
  assert.deepEqual(outside, [])
})

test('redirects inside the product still work, with cookies and compressed files', async (t) => {
  const { base } = await site(t, () => ({
    '/tela': (_, response) =>
      response.writeHead(302, { location: '/tela/', 'set-cookie': 'visita=1; Path=/' }).end(),
    // The relative address only works when the browser knows the final address of the screen.
    '/tela/': (request, response) =>
      html(response, `${button(request.headers.cookie ?? 'none')}<script src="app.js"></script>`),
    '/tela/app.js': (_, response) => move(response, '/final.js'),
    '/final.js': (_, response) =>
      response
        .writeHead(200, { 'content-type': 'text/javascript', 'content-encoding': 'gzip' })
        .end(gzipSync(`document.body.insertAdjacentHTML('beforeend', '${button('Pronto')}')`)),
  }))
  assert.deepEqual(labels(await photograph(browser, base, '/tela')), ['visita=1', 'Pronto'])
})

test('a script that opens a redirect inside the product is followed without waiting', async (t) => {
  let visits = 0
  const { base } = await site(t, () => ({
    '/tela': (_, response) =>
      html(response, visits++ ? button('Pronto') : '<script>location.href = "/renova"</script>'),
    '/renova': (_, response) => move(response, '/tela'),
  }))
  const started = Date.now()
  assert.deepEqual(labels(await photograph(browser, base, '/tela')), ['Pronto'])
  assert.ok(Date.now() - started < 10_000, 'the time limit of the page was not spent')
})

test('an abort that finishes late cannot interrupt the next navigation', async () => {
  const origin = 'http://127.0.0.1'
  let visit!: (route: Route) => Promise<void>
  const context = {
    route: (_pattern: string, handler: typeof visit) => {
      visit = handler
    },
    routeWebSocket: () => {},
  } as unknown as BrowserContext
  const frame = {}
  const page = { mainFrame: () => frame } as unknown as Page
  const detour = await fenceRequests(context, page, { origin, timeout: 2000 })
  const turns: number[] = []
  detour.turn = () => turns.push(1)
  await visit({
    request: () => ({
      url: () => origin,
      method: () => 'GET',
      isNavigationRequest: () => true,
      frame: () => frame,
    }),
    fetch: async () => ({ status: () => 302, headers: () => ({ location: '/volta' }) }),
    abort: async () => {
      // Chromium can reject goto before Playwright acknowledges abort.
      detour.turn = () => turns.push(2)
    },
  } as unknown as Route)
  assert.equal(detour.next, origin + '/volta')
  assert.deepEqual(turns, [1])
})

test('a login, an error, a loop and a stopped product keep their own explanation', async (t) => {
  const { base, seen } = await site(t, () => ({
    '/tela': (_, response) => move(response, '/entrar'),
    '/entrar': (_, response) => html(response, button('Entrar')),
    '/volta': (_, response) => move(response, '/volta'),
    '/caiu': (request) => request.socket.destroy(),
  }))
  await assert.rejects(photograph(browser, base, '/tela'), refusal(/outra tela/))
  await assert.rejects(photograph(browser, base, '/falta'), refusal(/código 404/))
  await assert.rejects(photograph(browser, base, '/caiu'), refusal(/não respondeu/))
  await assert.rejects(photograph(browser, base, '/volta'), refusal(/vezes demais/))
  assert.equal(seen.filter((item) => item === 'GET /volta').length, 6, 'the chain has an end')
})

test('endless files of the product do not hold the picture, and changes stay blocked', async (t) => {
  const { base, seen, outside } = await site(t, (other) => ({
    '/tela': (_, response) =>
      html(
        response,
        `${button('Salvar')}<script>
        fetch('/grava', { method: 'POST' }).catch(() => {})
        fetch('${other}/direto', { mode: 'no-cors' }).catch(() => {})
        fetch('/eterno').catch(() => {})
        for (let i = 0; i < 1; i++) fetch('/ciclo').catch(() => {})</script>`,
      ),
    '/eterno': (_, response) => response.writeHead(200).write('...'),
    '/ciclo': (_, response) => move(response, '/ciclo'),
  }))
  assert.deepEqual(labels(await photograph(browser, base, '/tela')), ['Salvar'])
  assert.ok(seen.includes('GET /eterno'))
  assert.equal(seen.filter((item) => item === 'GET /ciclo').length, 6)
  assert.ok(!seen.some((item) => item.startsWith('POST')))
  assert.deepEqual(outside, [])
})

/** The real map over a product whose screens wait for permission to answer. */
async function mapped(t: TestContext, options: CoverageOptions = {}) {
  let arrived: () => void = () => undefined
  let release: () => void = () => undefined
  let gate: Promise<void> | undefined
  let status = 200
  const { base, seen } = await listen(t, async (_, response) => {
    arrived()
    await gate
    if (status === 200) html(response, button('Salvar'))
    else response.writeHead(status).end()
  })
  const box = sandbox()
  const space = openShop(box, { base, ...options })
  const { coverage } = space
  assert.ok(coverage)
  t.after(async () => {
    release()
    await space.close()
    box.dispose()
  })
  const start = (version: string) => coverage.start({ version, picked: ['frontend'] })
  await start('1.0')
  const area = coverage.need().areas.find((item) => item.path === '/pedidos')
  assert.ok(area)
  const settled = async () => {
    while (coverage.photos.running) await new Promise((done) => setTimeout(done, 20))
  }
  return {
    ...{ coverage, area, seen, start, settled },
    fail: (code: number) => void (status = code),
    photo: () => coverage.need().photos[area.id],
    files: () => {
      const folder = join(box.folder, 'home', 'coverage', 'loja-teste')
      return existsSync(folder) ? readdirSync(folder) : []
    },
    shoot: async () => {
      assert.ok(coverage.photos.startOne(area.id, ''))
      await settled()
    },
    /** Start a picture and return, while the product holds the screen, how to let it go. */
    hold: async (begin: () => void = () => void coverage.photos.startOne(area.id, '')) => {
      const reached = new Promise<void>((resolve) => (arrived = resolve))
      gate = new Promise<void>((resolve) => (release = resolve))
      begin()
      await reached
      return async () => {
        release()
        await settled()
      }
    },
  }
}

test('turning off screens while a picture is pending discards it and prevents more visits', async (t) => {
  const { coverage, area, files, hold, seen } = await mapped(t)
  const finish = await hold(() => coverage.photos.startAll())
  const map = coverage.need()
  map.picked = ['contract']
  const visits = seen.length
  await finish()
  assert.equal(seen.length, visits)
  assert.deepEqual(files(), [])
  assert.equal(coverage.photos.startOne(area.id, ''), false)
  assert.throws(() => coverage.photos.startAll())
  map.picked = ['frontend']
  area.gone = true
  assert.equal(coverage.photos.addressOf(area), undefined)
  assert.equal(coverage.photos.startOne(area.id, ''), false)
})

test('a new picture replaces the previous one of the same version', async (t) => {
  const { coverage, photo, files, shoot } = await mapped(t)
  await shoot()
  const first = photo()
  assert.ok(first && coverage.photos.read(first.id))
  await shoot()
  const second = photo()
  assert.ok(second && second.id !== first.id)
  assert.deepEqual(files(), [`${second.id}.png`])
  assert.equal(coverage.photos.read(first.id), undefined)
  assert.deepEqual(coverage.photos.progress, { done: 1, total: 1, problems: {} })
})

test('a picture that ends after another version opens changes neither map', async (t) => {
  const { coverage, photo, files, shoot, hold, start, seen } = await mapped(t)
  await shoot()
  const old = photo()
  await start('2.0')
  await shoot()
  const other = photo()
  assert.ok(old && other)
  const kept = files().toSorted()
  assert.equal(kept.length, 2)

  const asked = seen.filter((item) => item === 'GET /pedidos').length
  const finish = await hold(() => coverage.photos.startAll())
  coverage.open('1.0')
  assert.deepEqual(coverage.photos.progress, { done: 0, total: 0, problems: {} })
  await finish()
  assert.deepEqual(photo(), old)
  assert.deepEqual(files().toSorted(), kept, 'no file was written or removed')
  assert.ok(coverage.photos.read(old.id))
  assert.ok(seen.filter((item) => item === 'GET /pedidos').length <= asked + 1)
  coverage.open('2.0')
  assert.deepEqual(photo(), other)
  assert.equal(coverage.photos.progress.done, 0, 'a discarded picture is not counted')
})

test('a problem of one version is not shown in another', async (t) => {
  const { coverage, area, start, shoot, hold, fail } = await mapped(t)
  await start('2.0')
  fail(500)
  const finish = await hold()
  coverage.open('1.0')
  await finish()
  assert.deepEqual(coverage.photos.progress.problems, {})
  coverage.open('2.0')
  await shoot()
  assert.match(coverage.photos.progress.problems[area.id] ?? '', /código 500/)
  coverage.open('1.0')
  assert.deepEqual(coverage.photos.progress.problems, {})
})

test('a picture that ends after the job stops is not kept', async (t) => {
  const { coverage, photo, files, hold } = await mapped(t)
  const finish = await hold()
  const stopped = coverage.photos.stop()
  await finish()
  await stopped
  assert.equal(photo(), undefined)
  assert.deepEqual(files(), [])
})

test('a screen removed or with another address during the picture is not kept', async (t) => {
  const { coverage, area, photo, files, hold } = await mapped(t)
  let finish = await hold()
  coverage.need().paths[area.id] = '/estoque'
  await finish()
  assert.equal(photo(), undefined)
  assert.match(coverage.photos.progress.problems[area.id] ?? '', /mudou no mapa/)

  delete coverage.need().paths[area.id]
  finish = await hold()
  const map = structuredClone(coverage.need())
  map.areas = map.areas.filter((item) => item.id !== area.id)
  coverage.replace(map)
  await finish()
  assert.equal(photo(), undefined)
  assert.deepEqual(files(), [])
})

test('a map read again during the picture receives it when the screen is the same', async (t) => {
  const { coverage, photo, files, hold } = await mapped(t)
  const finish = await hold()
  await coverage.refresh()
  await finish()
  const kept = photo()
  assert.ok(kept)
  assert.deepEqual(files(), [`${kept.id}.png`])
})

test('a computer without a browser explains each screen', async (t) => {
  const problem = 'Nenhum navegador abriu neste computador.'
  const { coverage, area, shoot } = await mapped(t, {
    browser: () => Promise.reject(new Error(problem)),
  })
  await shoot()
  assert.equal(coverage.photos.progress.problems[area.id], problem)
})
