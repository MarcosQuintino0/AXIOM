import assert from 'node:assert/strict'
import test from 'node:test'
import { setImmediate as settle } from 'node:timers/promises'

import { guardBrowser, type GuardSession } from '../../src/modules/performance/screen/cdp-guard.js'

type Listener = (event?: unknown) => void

/** A browser session that records the answers and lets the test emit events. */
function fake(failing?: string) {
  const listeners = new Map<string, Listener>()
  const answers: string[] = []
  const session = {
    on: (name: string, listener: Listener) => void listeners.set(name, listener),
    async send(method: string, params?: { requestId?: string }) {
      if (method === failing) throw new Error('Target closed')
      if (method === 'Target.getTargets')
        return { targetInfos: [{ type: 'page', targetId: 'topo' }] }
      if (params?.requestId) answers.push(`${method.split('.')[1]} ${params.requestId}`)
      return {}
    },
  }
  return { session: session as unknown as GuardSession, listeners, answers }
}

const targets = { origem: 'http://127.0.0.1:1', local: true, permitir: ['POST /login'] }

async function ask(
  browser: ReturnType<typeof fake>,
  requestId: string,
  method: string,
  url: string,
  extra: Record<string, string> = {},
) {
  browser.listeners.get('Fetch.requestPaused')!({
    requestId,
    request: { method, url },
    frameId: 'filho',
    resourceType: 'Fetch',
    ...extra,
  })
  await settle()
}

test('the guard lets reads and permitted writes pass and refuses everything else', async () => {
  const browser = fake()
  const guard = await guardBrowser(browser.session, targets)
  await ask(browser, 'a', 'GET', 'http://127.0.0.1:1/x')
  await ask(browser, 'b', 'POST', 'http://127.0.0.1:1/login')
  await ask(browser, 'c', 'DELETE', 'http://127.0.0.1:1/x')
  await ask(browser, 'd', 'GET', 'http://fora.example/x')
  await ask(browser, 'e', 'GET', 'http://127.0.0.1:2/', {
    resourceType: 'Document',
    frameId: 'topo',
  })
  await ask(browser, 'f', 'GET', 'http://127.0.0.1:2/', { resourceType: 'Document' })
  assert.deepEqual(browser.answers, [
    'continueRequest a',
    'continueRequest b',
    'failRequest c',
    'failRequest d',
    'failRequest e',
    'continueRequest f',
  ])
  assert.ok(guard.blocked.has('DELETE /x'))
  assert.equal(guard.problems.size, 0)
})

test('each redirect hop is judged: a permitted write is never replayed', async () => {
  const browser = fake()
  const guard = await guardBrowser(browser.session, targets)
  await ask(browser, 'a', 'POST', 'http://127.0.0.1:1/login')
  await ask(browser, 'b', 'POST', 'http://127.0.0.1:1/login', { redirectedRequestId: 'a' })
  await ask(browser, 'c', 'GET', 'http://127.0.0.1:2/y', { redirectedRequestId: 'a' })
  await ask(browser, 'd', 'GET', 'http://127.0.0.1:1/x')
  await ask(browser, 'e', 'GET', 'http://127.0.0.1:2/y', { redirectedRequestId: 'd' })
  assert.deepEqual(browser.answers.slice(1), [
    'failRequest b',
    'failRequest c',
    'continueRequest d',
    'continueRequest e',
  ])
  assert.match([...guard.problems].join(), /redirecionada/)
})

test('it fails closed when the session dies or a request cannot be judged', async () => {
  const dead = fake('Browser.getVersion')
  const lost = await guardBrowser(dead.session, targets)
  await lost.check()
  assert.match([...lost.problems].join(), /caiu/)

  const detached = fake()
  const closed = await guardBrowser(detached.session, targets)
  detached.listeners.get('close')!()
  assert.match([...closed.problems].join(), /caiu/)

  const broken = fake()
  const unsure = await guardBrowser(broken.session, targets)
  await ask(broken, 'a', 'GET', 'isto nao e um endereco')
  assert.deepEqual(broken.answers, ['failRequest a'])
  assert.match([...unsure.problems].join(), /não conseguiu avaliar/)

  const unanswered = fake('Fetch.continueRequest')
  const mute = await guardBrowser(unanswered.session, targets)
  await ask(unanswered, 'a', 'GET', 'http://127.0.0.1:1/x')
  assert.match([...mute.problems].join(), /caiu/)
})
