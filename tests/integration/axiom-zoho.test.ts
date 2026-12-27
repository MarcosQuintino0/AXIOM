import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'

import { Center, productSpace } from '../../src/modules/axiom/center.js'
import { Registry } from '../../src/modules/axiom/products.js'
import { serve } from '../../src/modules/axiom/server.js'
import { type Secrets, zohoLink } from '../../src/modules/axiom/zoho/link.js'
import { zohoVault } from '../../src/modules/axiom/zoho/vault.js'

const fields = {
  clientId: 'temporary-client',
  clientSecret: 'synthetic-ui-secret',
  code: 'short-lived-test-grant',
}
const forbidden =
  /temporary-client|synthetic-ui-secret|short-lived-test-grant|renew-test-token|dummy-bearer|sensitive-team/
const page = '?view=connections'
const address = 'p/alpha/'
const checked = /Renovação automática ativa/

function service() {
  const records = new Map<string, Secrets>()
  const seen: string[] = []
  const fetcher: typeof fetch = async (url, init) => {
    if (init?.method === 'GET') {
      assert.equal(String(url), 'https://sprintsapi.zoho.com/zsapi/teams/')
      assert.equal(new Headers(init.headers).get('authorization'), 'Zoho-oauthtoken dummy-bearer')
      seen.push('teams')
      return Response.json({ status: 'success', team: 'sensitive-team' })
    }
    assert.equal(init?.method, 'POST')
    assert.equal(String(url), 'https://accounts.zoho.com/oauth/v2/token')
    const body = new URLSearchParams(String(init.body))
    assert.equal(body.get('client_secret'), fields.clientSecret)
    seen.push(String(body.get('grant_type')))
    if (body.get('refresh_token') === 'revoked') return Response.json({ error: 'invalid_grant' })
    if (body.get('code') === 'invalid')
      return Response.json({ error: 'invalid_code', details: fields.clientSecret })
    return Response.json({
      access_token: 'dummy-bearer',
      refresh_token: 'renew-test-token',
      expires_in: 3600,
    })
  }
  return { seen, records, fetcher }
}

function fixture(t: TestContext, windows = false) {
  const folder = mkdtempSync(join(tmpdir(), 'panel-zoho-'))
  const state = service()
  const registry = new Registry(folder)
  const first = registry.add({ name: 'Alpha', base: '' })
  registry.add({ name: 'Beta', base: '' })
  const reads: string[] = []
  let server: Awaited<ReturnType<typeof serve>> | undefined
  t.after(async () => {
    await server?.close()
    rmSync(folder, { recursive: true, force: true })
  })
  const open = async () => {
    await server?.close()
    const linkFor = (id: string) =>
      zohoLink(
        windows
          ? zohoVault(folder, id)
          : {
              read: async () => {
                reads.push(id)
                return state.records.get(id)
              },
              save: async (data: Secrets) => {
                state.records.set(id, data)
              },
              clear: async () => {
                state.records.delete(id)
              },
            },
        { fetch: state.fetcher },
      )
    const center = new Center(
      productSpace(first, { folder, allowAssistant: false, delay: 0, linkFor }),
    )
    server = await serve(center, 0, 'root')
    const { url } = server
    const get = async (path: string) => {
      const response = await fetch(url + path)
      assert.equal(response.status, 200)
      const html = await response.text()
      assert.doesNotMatch(html, forbidden)
      return html
    }
    const csrf = /name="csrf" value="([^"]+)"/.exec(await get(address + page))?.[1]
    assert.ok(csrf)
    const send = (op: string, more: Record<string, string> = {}, path = address) =>
      fetch(url + path, {
        method: 'POST',
        headers: { origin: new URL(url).origin },
        body: new URLSearchParams({ csrf, op, id: first.id, ...more }),
        redirect: 'manual',
      })
    const submit = async (op: string, more: Record<string, string> = {}) => {
      const reply = await send(op, more)
      assert.equal(reply.status, 303)
      const route = reply.headers.get('location') ?? ''
      assert.doesNotMatch(route, forbidden)
      const target = new URL(route, url)
      const note = center.notice(target.searchParams.get('notice'))
      assert.ok(note)
      assert.equal(note.values.size, 0)
      assert.doesNotMatch(note.text, forbidden)
      return get(target.pathname.slice(1) + target.search)
    }
    return { get, send, submit }
  }
  return { open, folder, reads, ...state }
}

test('the panel binds one product, tests renewal, remembers the link and removes it', async (t) => {
  const { open, folder, records, reads, seen } = fixture(t)
  const { get, send, submit } = await open()
  assert.deepEqual(reads, ['alpha'])
  assert.match(await get(address + '?view=settings'), /Integrações.*Zoho Sprints/s)
  const form = await get(address + page)
  assert.equal(form.match(/type="password"/g)?.length, 3)
  assert.match(form, /ZohoSprints\.teams\.READ/)
  assert.match(form, /Desligado/)
  assert.equal((await send('zoho-connect', { ...fields, csrf: 'wrong' })).status, 403)
  assert.equal((await send('zoho-connect', fields, 'p/beta/')).status, 409)
  assert.equal((await send('zoho-unknown')).status, 409)
  assert.equal(seen.length, 0)
  const html = await submit('zoho-connect', fields)
  assert.match(html, checked)
  assert.match(html, /Testar conexão/)
  assert.match(html, /Desconectar deste produto/)
  assert.doesNotMatch(html, /type="password"/)
  assert.deepEqual(seen, ['authorization_code', 'teams'])
  assert.deepEqual([...records.keys()], ['alpha'])
  assert.doesNotMatch(readFileSync(join(folder, 'products.json'), 'utf8'), forbidden)
  assert.doesNotMatch(await get('p/beta/' + page), checked)
  assert.match(await submit('zoho-test'), /Acesso renovado/)
  assert.deepEqual(seen.slice(-2), ['refresh_token', 'teams'])
  const again = await open()
  assert.match(await again.get(address + page), checked)
  assert.equal(seen.filter((s) => s === 'refresh_token').length, 2)
  assert.match(await again.submit('zoho-disconnect'), /Conexão removida/)
  assert.equal(records.size, 0)
  assert.doesNotMatch(await (await open()).get(address + page), checked)
})

test('a failed exchange never echoes form values or claims a connection', async (t) => {
  const { open, records } = fixture(t)
  const { submit } = await open()
  const html = await submit('zoho-connect', { ...fields, code: 'invalid' })
  assert.match(html, /Gere um novo código/)
  assert.doesNotMatch(html, checked)
  assert.equal(records.size, 0)
  assert.match(await submit('zoho-test'), /ainda não está conectado/)
})

test('the panel requires OS protection for renewal after restart', async (t) => {
  const { open, folder, seen } = fixture(t, true)
  const { submit } = await open()
  const html = await submit('zoho-connect', fields)
  if (process.platform !== 'win32') {
    assert.match(html, /Não foi possível guardar a conexão/)
    assert.doesNotMatch(html, checked)
    assert.equal(await zohoVault(folder, 'alpha').read(), undefined)
    assert.doesNotMatch(await (await open()).get(address + page), checked)
    assert.deepEqual(seen, ['authorization_code', 'teams'])
    return
  }
  assert.match(html, checked)
  assert.doesNotMatch(readFileSync(join(folder, 'zoho-alpha.vault'), 'latin1'), forbidden)
  const again = await open()
  assert.match(await again.get(address + page), checked)
  assert.deepEqual(seen, ['authorization_code', 'teams', 'refresh_token', 'teams'])
  assert.match(await again.submit('zoho-disconnect'), /Desligado/)
  assert.equal(await zohoVault(folder, 'alpha').read(), undefined)
})

test('the product explains a revoked connection and allows a fresh grant', async (t) => {
  const { open, records } = fixture(t)
  records.set('alpha', {
    clientId: fields.clientId,
    clientSecret: fields.clientSecret,
    refreshToken: 'revoked',
  })
  const { get, submit } = await open()
  const html = await get(address + page)
  assert.doesNotMatch(html, checked)
  assert.match(html, /Verifique a conexão/)
  assert.match(html, /Conectar novamente/)
  assert.match(html, /O Zoho não aceita mais esta conexão/)
  assert.match(await submit('zoho-connect', fields), checked)
})

test('a deferred product needs its own sync before a saved connection can be managed', async (t) => {
  const { open, records, reads, seen } = fixture(t)
  const saved = {
    clientId: fields.clientId,
    clientSecret: fields.clientSecret,
    refreshToken: 'already-linked',
  }
  records.set('beta', saved)
  const { get, send } = await open()
  const beta = 'p/beta/'
  const html = await get(beta + page)
  assert.match(html, /Verificação pendente/)
  assert.match(html, /Sincronizar/)
  assert.doesNotMatch(html, /zoho-connect|zoho-disconnect/)
  const stale = () => send('zoho-connect', { ...fields, id: 'beta' }, beta)
  assert.equal((await stale()).status, 409)
  assert.equal((await send('zoho-disconnect', { id: 'beta' }, beta)).status, 409)
  assert.deepEqual(reads, ['alpha'])
  assert.deepEqual(seen, [])
  assert.equal((await send('sync', {}, beta)).status, 303)
  assert.match(await get(beta + page), checked)
  assert.equal((await stale()).status, 409)
  assert.deepEqual(seen, ['refresh_token', 'teams'])
  assert.deepEqual(records.get('beta'), saved)
})
