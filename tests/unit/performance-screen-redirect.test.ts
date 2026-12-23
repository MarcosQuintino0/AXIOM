import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import test from 'node:test'

import type { CDPSession } from 'playwright'

import { redirectProblem } from '../../src/modules/performance/screen/guard.js'
import { watchApi } from '../../src/modules/performance/screen/network.js'

const app = 'http://127.0.0.1:4000/api/v1/orders'
const other = 'http://127.0.0.1:5000/api/v1/orders'
const targets = { origem: 'http://127.0.0.1:4000', local: false, permitir: [] }

function fakeSession() {
  const events = new EventEmitter()
  // type rationale: watchApi only subscribes to events and sends commands that need no answer.
  const session = Object.assign(events, { send: async () => ({}) }) as unknown as CDPSession
  const sent = (url: string, from?: string, type = 'Fetch') =>
    events.emit('Network.requestWillBeSent', {
      requestId: '1',
      request: { method: 'GET', url },
      type,
      ...(from ? { redirectResponse: { url: from } } : {}),
    })
  return { session, sent }
}

test('the session that times the call sees the redirects of every call with data', async () => {
  const { session, sent } = fakeSession()
  const watch = await watchApi(session, 'GET /api/v1/orders', '')
  const elsewhere = 'http://127.0.0.1:4000/api/v1/me'
  sent(app)
  sent(elsewhere)
  assert.deepEqual(watch.redirects(), [])
  sent(other, app)
  sent('http://127.0.0.1:5000/api/v1/me', elsewhere)
  sent('http://127.0.0.1:5000/logo.png', 'http://127.0.0.1:4000/logo.png', 'Image')
  assert.deepEqual(watch.redirects(), [
    { from: app, to: other },
    { from: elsewhere, to: 'http://127.0.0.1:5000/api/v1/me' },
  ])
  watch.reset()
  assert.deepEqual(watch.redirects(), [])
})

test('only a redirect to a place that is not the screen or its API is a problem', () => {
  assert.match(
    redirectProblem(app, other, targets) ?? '',
    /outra origem \(http:\/\/127\.0\.0\.1:5000\)/,
  )
  assert.equal(redirectProblem(app, `${app}/`, targets), undefined)
  assert.equal(redirectProblem(other, app, targets), undefined)
  const withApi = { ...targets, local: true, api: 'http://localhost:5000' }
  assert.equal(redirectProblem(app, other, withApi), undefined)
})
