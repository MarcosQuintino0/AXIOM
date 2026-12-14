import assert from 'node:assert/strict'
import { mkdtemp, rm, stat } from 'node:fs/promises'
import { createServer, type IncomingMessage, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { once } from 'node:events'
import { after, before, test } from 'node:test'
import { runExperiment } from '../../src/tools/browser.js'
import { field, port, present } from '../support/fixtures.js'
import type { ExperimentStep } from '../../src/modules/planning-types.js'

const fixture = `<!doctype html><title>Advanced experiment fixture</title>
<style>
  #clipping {width: 240px; height: 40px; overflow: hidden}
  #wide {width: 360px; height: 40px}
</style>
<div id="clipping"><div id="wide">Wide content</div></div>
<input id="name"><button id="store">Store</button>
<p id="date"></p><p id="result">start</p><p id="history">History: </p><p id="elapsed"></p>
<button id="old">Load old</button><button id="new">Load new</button><button id="cookie">Load cookie</button><button id="redirect">Redirect</button>
<script>
  const byId = (id) => document.getElementById(id);
  byId('name').value = localStorage.getItem('name') || '';
  byId('store').onclick = () => localStorage.setItem('name', byId('name').value);
  const date = new Date();
  byId('date').textContent = [date.getDate(), Intl.DateTimeFormat().resolvedOptions().timeZone, date.toISOString()].join('|');
  async function load(url) {
    const start = performance.now();
    try {
      const response = await fetch(url);
      const data = await response.json();
      byId('result').textContent = data.value;
      byId('history').textContent += data.value + ' ';
      byId('elapsed').textContent = performance.now() - start >= 140 ? 'delayed' : 'fast';
    } catch {
      byId('result').textContent = 'network error';
    }
  }
  byId('old').onclick = () => load('/values?version=old');
  byId('new').onclick = () => load('/values?version=new');
  byId('cookie').onclick = () => load('/values?version=cookie');
  byId('redirect').onclick = () => load('/go');
</script>`

let server: Server
let otherServer: Server
let folder: string
let origin: string
let otherOrigin: string
let otherRequests = 0
const itemId = 'work /?%#=☃'

async function listen(server: Server) {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  return `http://127.0.0.1:${port(server)}`
}

async function jsonBody(request: IncomingMessage): Promise<unknown> {
  let body = ''
  for await (const chunk of request) body += chunk
  return body ? JSON.parse(body) : null
}

before(async () => {
  folder = await mkdtemp(join(tmpdir(), 'qa-intelligence-advanced-'))
  otherServer = createServer((_request, response) => {
    otherRequests++
    response.end('outside')
  })
  otherOrigin = await listen(otherServer)
  server = createServer(async (request, response) => {
    const url = new URL(present(request.url), 'http://localhost')
    if (url.pathname === '/go') {
      response.writeHead(302, { Location: `${otherOrigin}/resource` }).end()
      return
    }
    if (url.pathname === '/') {
      response.writeHead(200, { 'Content-Type': 'text/html' }).end(fixture)
      return
    }
    response.setHeader('Content-Type', 'application/json')
    if (url.pathname === '/values') {
      const value =
        url.searchParams.get('version') === 'cookie'
          ? request.headers.cookie
          : url.searchParams.get('version')
      if (url.searchParams.get('version') === 'cookie')
        response.setHeader('Set-Cookie', 'name=controlled; HttpOnly; Path=/')
      response.end(JSON.stringify({ value }))
    } else if (url.pathname === '/session') {
      if (request.method === 'POST') {
        const input = await jsonBody(request)
        assert.ok(
          input && typeof input === 'object' && 'name' in input && typeof input.name === 'string',
        )
        const { name } = input
        response.setHeader('Set-Cookie', `name=${name}; HttpOnly; Path=/`)
      }
      response.end(JSON.stringify({ name: request.headers.cookie ?? null }))
    } else if (url.pathname === '/items' && request.method === 'POST') {
      response.writeHead(201).end(JSON.stringify({ id: itemId }))
    } else {
      const body = await jsonBody(request)
      const segments = url.pathname.split('/')
      response.end(
        JSON.stringify({
          collection: segments[1],
          id: decodeURIComponent(present(segments[2])),
          query: url.searchParams.get('id'),
          body,
        }),
      )
    }
  })
  origin = await listen(server)
})

after(async () => {
  await Promise.all(
    [server, otherServer].map(async (server) => {
      server.closeAllConnections()
      await new Promise((resolve) => server.close(resolve))
    }),
  )
  await rm(folder, { recursive: true, force: true })
})

const ref = (ref: string, path: string[]) => ({ ref, path })
const equals = (actual: unknown, expected: unknown) => ({
  action: 'assert',
  operator: 'equals',
  actual,
  expected,
})
const click = (target: string) => ({ action: 'click', target })
const waitText = (text: string) => ({ action: 'wait', target: { text } })
const evidence = (result: Awaited<ReturnType<typeof runExperiment>>, name: string) =>
  result.observations.find(({ saveAs }) => saveAs === name)?.value

function experiment(name: string, steps: ExperimentStep[]) {
  return runExperiment({ url: origin, outDir: join(folder, name), steps })
}

test('holds the first exact UI GET so a newer response can render before an older response', async () => {
  const result = await experiment('race', [
    { action: 'network', rule: 'old', url: '/values?version=old', effect: 'hold' },
    { action: 'api', url: '/values?version=old', saveAs: 'direct' },
    equals(ref('direct', ['body', 'value']), 'old'),
    { action: 'session', name: 'secondary' },
    click('#old'),
    waitText('old'),
    { action: 'session', name: 'primary' },
    click('#old'),
    { action: 'networkWait', rule: 'old', state: 'holding', saveAs: 'holding' },
    equals({ target: '#result' }, 'start'),
    click('#new'),
    waitText('new'),
    equals({ target: '#history' }, 'History: new'),
    { action: 'networkRelease', rule: 'old' },
    { action: 'networkWait', rule: 'old', saveAs: 'completed' },
    waitText('old'),
    equals({ target: '#history' }, 'History: new old'),
    click('#old'),
    waitText('History: new old old'),
  ])
  assert.equal(result.status, 'passed', JSON.stringify(result.error))
  assert.deepEqual(evidence(result, 'holding'), {
    rule: 'old',
    url: `${origin}/values?version=old`,
    method: 'GET',
    effect: 'hold',
    state: 'holding',
    status: 200,
  })
  assert.equal(field(evidence(result, 'completed'), 'state'), 'completed')
  assert.equal(result.logs.filter(({ type }) => type === 'network-matched').length, 1)
})

test('preserves independent browser storage, cookies, clock and time zone through session switches', async () => {
  const time = '2025-01-01T02:00:00Z'
  const result = await experiment('sessions', [
    { action: 'session', name: 'primary', timezoneId: 'America/Sao_Paulo', time },
    equals({ target: '#date' }, '31|America/Sao_Paulo|2025-01-01T02:00:00.000Z'),
    { action: 'fill', target: '#name', value: 'Alice' },
    click('#store'),
    { action: 'api', method: 'POST', url: '/session', body: { name: 'alice' } },
    {
      action: 'session',
      name: 'secondary',
      timezoneId: 'Asia/Tokyo',
      time,
      width: 420,
      height: 350,
    },
    equals({ target: '#date' }, '1|Asia/Tokyo|2025-01-01T02:00:00.000Z'),
    equals({ target: '#name', property: 'value' }, ''),
    { action: 'geometry', saveAs: 'secondaryViewport' },
    equals(ref('secondaryViewport', ['viewport', 'width']), 420),
    { action: 'api', url: '/session', saveAs: 'anonymous' },
    equals(ref('anonymous', ['body', 'name']), null),
    { action: 'fill', target: '#name', value: 'Bob' },
    click('#store'),
    { action: 'api', method: 'POST', url: '/session', body: { name: 'bob' } },
    { action: 'session', name: 'primary' },
    { action: 'clock', time: '2025-01-01T03:00:00Z' },
    { action: 'reload' },
    equals({ target: '#date' }, '1|America/Sao_Paulo|2025-01-01T03:00:00.000Z'),
    equals({ target: '#name', property: 'value' }, 'Alice'),
    { action: 'api', url: '/session', saveAs: 'alice' },
    equals(ref('alice', ['body', 'name']), 'name=alice'),
    { action: 'session', name: 'secondary' },
    { action: 'reload' },
    equals({ target: '#date' }, '1|Asia/Tokyo|2025-01-01T02:00:00.000Z'),
    equals({ target: '#name', property: 'value' }, 'Bob'),
    { action: 'api', url: '/session', saveAs: 'bob' },
    equals(ref('bob', ['body', 'name']), 'name=bob'),
  ])
  assert.equal(result.status, 'passed', JSON.stringify(result.error))
  assert.equal(present(result.observations.at(-1)).session, 'secondary')
  assert.equal(result.artifacts.trace, present(result.artifacts.traces).secondary)
  for (const trace of Object.values(present(result.artifacts.traces)))
    assert.ok((await stat(present(trace))).size > 0)
})

test('measures overflow and clipping and exercises offline, one-shot abort and fixed latency', async () => {
  const result = await experiment('conditions', [
    { action: 'viewport', width: 300, height: 250 },
    { action: 'geometry', target: '#clipping', saveAs: 'container' },
    equals(ref('container', ['overflow', 'x']), 120),
    { action: 'geometry', target: '#wide', saveAs: 'child' },
    equals(ref('child', ['rect', 'width']), 360),
    equals(ref('child', ['outside', 'x']), true),
    equals(ref('child', ['clipped', 'x']), true),
    { action: 'viewport', width: 500, height: 250 },
    { action: 'geometry', target: '#wide', saveAs: 'larger' },
    equals(ref('larger', ['outside', 'x']), false),
    equals(ref('larger', ['clipped', 'x']), true),
    { action: 'offline', enabled: true },
    click('#new'),
    waitText('network error'),
    { action: 'offline', enabled: false },
    click('#new'),
    waitText('new'),
    { action: 'network', rule: 'abort-old', url: '/values?version=old', effect: 'abort' },
    click('#old'),
    { action: 'networkWait', rule: 'abort-old' },
    waitText('network error'),
    { action: 'network', rule: 'delay-old', url: '/values?version=old', effect: 'delay', ms: 150 },
    click('#old'),
    { action: 'networkWait', rule: 'delay-old' },
    waitText('old'),
    equals({ target: '#elapsed' }, 'delayed'),
  ])
  assert.equal(result.status, 'passed', JSON.stringify(result.error))
})

test('keeps a held Set-Cookie out of the browser session until the response is delivered', async () => {
  const result = await experiment('controlled-cookie', [
    { action: 'api', method: 'POST', url: '/session', body: { name: 'initial' } },
    { action: 'network', rule: 'cookie', url: '/values?version=cookie', effect: 'hold' },
    click('#cookie'),
    { action: 'networkWait', rule: 'cookie', state: 'holding' },
    { action: 'api', url: '/session', saveAs: 'beforeRelease' },
    equals(ref('beforeRelease', ['body', 'name']), 'name=initial'),
    { action: 'networkRelease', rule: 'cookie' },
    { action: 'networkWait', rule: 'cookie' },
    waitText('name=initial'),
    { action: 'api', url: '/session', saveAs: 'afterRelease' },
    equals(ref('afterRelease', ['body', 'name']), 'name=controlled'),
  ])
  assert.equal(result.status, 'passed', JSON.stringify(result.error))
})

test('encodes a created identifier in API paths and queries and resolves opt-in nested body references', async () => {
  const id = ref('created', ['body', 'id'])
  const result = await experiment('api-references', [
    { action: 'api', method: 'POST', url: '/items', body: {}, saveAs: 'created' },
    equals(ref('created', ['status']), 201),
    {
      action: 'api',
      method: 'PATCH',
      url: '/items',
      pathSegments: [id],
      query: { id },
      body: { items: [{ id }] },
      resolveRefs: true,
      saveAs: 'patched',
    },
    equals(ref('patched', ['body']), {
      collection: 'items',
      id: itemId,
      query: itemId,
      body: { items: [{ id: itemId }] },
    }),
    {
      action: 'api',
      method: 'PATCH',
      url: '/items',
      pathSegments: [id],
      body: { ref: 'literal' },
      saveAs: 'literal',
    },
    equals(ref('literal', ['body', 'body', 'ref']), 'literal'),
  ])
  assert.equal(result.status, 'passed', JSON.stringify(result.error))
})

test('blocks origin changes from a controlled redirect and refuses a rule for another loopback port', async () => {
  const redirected = await experiment('controlled-redirect', [
    { action: 'network', rule: 'outside', url: '/go', effect: 'hold' },
    click('#redirect'),
    { action: 'networkWait', rule: 'outside', state: 'holding' },
  ])
  assert.equal(redirected.status, 'error')
  assert.match(present(redirected.error).message, /Network rule outside failed/)
  assert.ok(redirected.logs.some(({ type }) => type === 'blocked-redirect'))

  const crossOrigin = await experiment('cross-origin-rule', [
    { action: 'session', name: 'secondary' },
    { action: 'network', rule: 'other', url: `${otherOrigin}/values`, effect: 'abort' },
  ])
  assert.equal(crossOrigin.status, 'error')
  assert.equal(present(crossOrigin.error).session, 'secondary')
  assert.match(present(crossOrigin.error).message, /initial loopback origin/)
  assert.equal(otherRequests, 0)
})

test('rejects delays outside the budget and reports an unused network rule', async () => {
  const result = await experiment('overlong-delay', [
    { action: 'network', rule: 'old', url: '/values?version=old', effect: 'delay', ms: 4001 },
  ])
  assert.equal(result.status, 'error')
  assert.match(present(result.error).message, /remaining budget/)

  const unused = await experiment('unused-rule', [
    { action: 'network', rule: 'old', url: '/values?version=old', effect: 'hold' },
    click('#new'),
    waitText('new'),
  ])
  assert.equal(unused.status, 'error')
  assert.match(present(unused.error).message, /did not complete \(state: armed\)/)
})
