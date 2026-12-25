import assert from 'node:assert/strict'
import { rmSync } from 'node:fs'
import test from 'node:test'

import { buildSurface } from '../../src/modules/security/surface/index.js'
import { renderSurface } from '../../src/modules/security/surface/render.js'
import {
  expressApp,
  expressMain,
  fastApiApp,
  flaskApp,
  makeTree,
} from '../support/security-fixtures.js'

function surfaceOf(files: Record<string, string>, t: test.TestContext) {
  const root = makeTree(files)
  t.after(() => rmSync(root, { recursive: true, force: true }))
  return buildSurface([root], root)
}

test('extracts express routes with auth markers, mount prefixes and handlers', (t) => {
  const map = surfaceOf({ 'src/routes/items.js': expressApp, 'src/app.js': expressMain }, t)
  const byPath = new Map(map.routes.map((route) => [route.method + ' ' + route.path, route]))
  const item = byPath.get('GET /api/v1/items/:id')
  assert.ok(item, 'mount prefix applied')
  assert.ok(item.auth.some((marker) => marker.includes('requireAuth')))
  const pay = byPath.get('POST /api/v1/items/:id/pay')
  assert.equal(pay?.handler, 'payHandler')
  assert.ok(pay?.auth.some((marker) => marker.includes('checkRole')))
  const hook = byPath.get('POST /webhook')
  assert.deepEqual(hook?.auth, [])
})

test('flags sinks and masks secrets in the rendered map', (t) => {
  const map = surfaceOf({ 'src/routes/items.js': expressApp, 'src/app.js': expressMain }, t)
  const kinds = new Set(map.sinks.map((sink) => sink.kind))
  for (const kind of ['sql', 'ssrf', 'redirect']) assert.ok(kinds.has(kind), kind)
  assert.equal(map.secrets.length, 1)
  const text = renderSurface(map)
  assert.ok(!text.includes('abcdef1234567890'), 'secret value must not reach the map')
  assert.match(text, /sk_l…\*\*\*\*|sk_live…\*\*\*\*|API_TOKEN/)
  assert.match(text, /^## Rotas/m)
})

test('extracts flask and fastapi routes including prefixes, methods and dependencies', (t) => {
  const map = surfaceOf({ 'app.py': flaskApp, 'accounts.py': fastApiApp }, t)
  const keys = map.routes.map((route) => route.method + ' ' + route.path)
  assert.ok(keys.includes('GET /reports/<int:report_id>'))
  assert.ok(keys.includes('POST /reports/<int:report_id>'))
  assert.ok(keys.includes('DELETE /accounts/{account_id}'))
  const read = map.routes.find(
    (route) => route.method === 'GET' && route.path === '/accounts/{account_id}',
  )
  assert.ok(read?.auth.some((marker) => marker.includes('get_current_user')))
  const remove = map.routes.find((route) => route.method === 'DELETE')
  assert.deepEqual(remove?.auth, [])
  const kinds = new Set(map.sinks.map((sink) => sink.kind))
  assert.ok(kinds.has('deserialization') && kinds.has('sql'))
})

test('ranks unauthenticated mutating routes with ids above protected reads', (t) => {
  const map = surfaceOf({ 'accounts.py': fastApiApp }, t)
  assert.equal(map.routes[0]?.method, 'DELETE')
})

test('ignores tests, dependency folders and binary files and reports lockfile status', (t) => {
  const map = surfaceOf(
    {
      'node_modules/lib/index.js': "app.get('/x', (req, res) => res.send(1))",
      'src/app.test.js': "app.get('/only-in-test', (req, res) => res.send(1))",
      'package.json': JSON.stringify({ dependencies: { left: '*', right: '1.0.0' } }),
      'src/ok.js': '// nothing here\n',
    },
    t,
  )
  assert.equal(map.routes.length, 0)
  assert.equal(map.dependencies[0]?.direct, 2)
  assert.deepEqual(map.dependencies[0]?.risky, ['left@*'])
  assert.equal(map.dependencies[0]?.lockfile, false)
})

test('lists graphql operations from schema text with and without access directives', (t) => {
  const map = surfaceOf(
    {
      'schema.graphql':
        'type Query {\n  me: User @auth\n  invoice(id: ID!): Invoice\n}\ntype Mutation {\n  refund(id: ID!): Boolean\n}\n',
    },
    t,
  )
  const names = map.graphql.map((op) => op.operation + '.' + op.name)
  assert.deepEqual(names, ['Query.me', 'Query.invoice', 'Mutation.refund'])
  assert.equal(map.graphql[0]?.auth.length, 1)
  assert.equal(map.graphql[1]?.auth.length, 0)
})

test('detects read-modify-write without a lock and recognises protective controls', (t) => {
  const map = surfaceOf(
    {
      'redeem.js':
        'async function redeem(code) {\n  const coupon = await Coupon.findOne({ code })\n  if (coupon.uses_left > 0) {\n    coupon.uses_left -= 1\n    await coupon.save()\n  }\n}\n',
      'safe.js': "const stmt = db.prepare('SELECT 1')\nconst hashed = bcrypt.hash(pw)\n",
    },
    t,
  )
  assert.ok(map.sinks.some((sink) => sink.kind === 'race' && sink.file.endsWith('redeem.js')))
  assert.ok(Object.keys(map.controls).length >= 1)
})

test('flags text written into the page as HTML, not as plain text', (t) => {
  const map = surfaceOf(
    {
      'unsafe.js': 'box.innerHTML = data.comment\n',
      'safe.js': 'box.textContent = data.comment\n',
    },
    t,
  )
  const pages = map.sinks.filter((sink) => sink.kind === 'xss').map((sink) => sink.file)
  assert.deepEqual(pages, ['unsafe.js'])
})
