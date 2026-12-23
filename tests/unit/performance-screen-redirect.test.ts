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
  const sent = (requestId: string, url: string) =>
    events.emit('Network.requestWillBeSent', { requestId, request: { method: 'GET', url } })
  return { session, sent }
}

test('the session that times the call also sees each redirect of it', async () => {
  const { session, sent } = fakeSession()
  const watch = await watchApi(session, 'GET /api/v1/orders', '')
  sent('1', app)
  sent('2', 'http://127.0.0.1:4000/outra')
  assert.deepEqual(watch.redirects(), [])
  sent('1', other)
  assert.deepEqual(watch.redirects(), [{ from: app, to: other }])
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
