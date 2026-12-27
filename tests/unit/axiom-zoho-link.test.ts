import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { inspect } from 'node:util'

import {
  type Credentials,
  type Secrets,
  type Vault,
  zohoLink,
} from '../../src/modules/axiom/zoho/link.js'

const tokenUrl = 'https://accounts.zoho.com/oauth/v2/token'
const teamsUrl = 'https://sprintsapi.zoho.com/zsapi/teams/'
const start = Date.parse('2026-01-05T12:00:00.000Z')
const stored: Secrets = {
  clientId: 'client-one',
  clientSecret: 'secret-one',
  refreshToken: 'refresh-one',
}
const credentials: Credentials = {
  clientId: 'client-two',
  clientSecret: 'secret-two',
  code: 'grant-two',
}
const linked: Secrets = {
  clientId: 'client-two',
  clientSecret: 'secret-two',
  refreshToken: 'refresh-two',
}
/** Every synthetic value that must never leave the module, and a team name that must be ignored. */
const privateText = /client-(one|two)|secret-|refresh-|grant-|access-|Private team/

interface Call {
  url: string
  init: RequestInit
  form: Record<string, string>
  authorization: string | null
}
type Reply = Response | Error | ((call: Call) => Response | Promise<Response>)

const json = (body: unknown, status = 200) => Response.json(body, { status })
const token = (access: string, extra: object = {}) =>
  json({ access_token: access, expires_in: 3600, ...extra })
const granted = () => token('access-two', { refresh_token: 'refresh-two' })
const teams = () => json({ status: 'success', portals: [{ name: 'Private team' }] })
const expired = () => json({ code: 7700, message: 'Private team' }, 400)

/** Answers in order and fails the test on any request that was not expected. */
function network(...replies: Reply[]) {
  const calls: Call[] = []
  const fetcher: typeof fetch = async (input, init = {}) => {
    const call: Call = {
      url: String(input),
      init,
      form: Object.fromEntries(new URLSearchParams(init.body?.toString() ?? '')),
      authorization: new Headers(init.headers).get('authorization'),
    }
    calls.push(call)
    const reply = replies.shift()
    assert.ok(reply, 'unexpected request')
    if (reply instanceof Error) throw reply
    return typeof reply === 'function' ? reply(call) : reply
  }
  const steps = () => calls.map(({ form }) => form.grant_type ?? 'teams')
  return { calls, fetch: fetcher, steps }
}

function memoryVault(initial?: Secrets) {
  const state = { data: initial, saves: 0, clears: 0 }
  const vault: Vault = {
    read: async () => state.data && { ...state.data },
    save: async (data) => {
      state.saves += 1
      state.data = data
    },
    clear: async () => {
      state.clears += 1
      state.data = undefined
    },
  }
  return { state, vault }
}

function setup(initial: Secrets | undefined, ...replies: Reply[]) {
  const store = memoryVault(initial)
  const net = network(...replies)
  const clock = { now: start }
  const link = zohoLink(store.vault, { fetch: net.fetch, now: () => clock.now })
  return { ...store, net, clock, link }
}

/** A reply that waits for the test, plus the moment when its request started. */
function held() {
  const reply = Promise.withResolvers<Response>()
  const started = Promise.withResolvers<Call>()
  const answer = (call: Call) => {
    started.resolve(call)
    return reply.promise
  }
  return { answer, started: started.promise, release: reply.resolve }
}

async function failureOf(work: Promise<unknown>) {
  const error = await work.then(
    () => assert.fail('the operation should fail'),
    (reason: unknown) => reason,
  )
  assert.ok(error instanceof Error)
  assert.equal(error.cause, undefined)
  assert.doesNotMatch(inspect(error, { showHidden: true }) + JSON.stringify(error), privateText)
  return error.message
}

test('starts off and stays off without any request when the vault is empty', async () => {
  const { link, net } = setup(undefined)
  assert.deepEqual(link.status(), { state: 'off' })
  await link.sync()
  assert.deepEqual(link.status(), { state: 'off' })
  assert.match(await failureOf(link.test()), /ainda não está conectado/)
  assert.deepEqual(link.status(), { state: 'off' })
  assert.equal(net.calls.length, 0)
})

test('connects with one exchange, checks the teams and stores only the three secrets', async () => {
  const { link, net, state } = setup(undefined, granted(), () => {
    assert.equal(state.saves, 0, 'nothing is stored before Zoho accepts the access')
    return teams()
  })
  await link.connect({ ...credentials, code: '  grant-two\n' })

  const [exchange, check] = net.calls
  assert.equal(net.calls.length, 2)
  assert.ok(exchange && check)
  assert.equal(exchange.url, tokenUrl)
  assert.equal(exchange.init.method, 'POST')
  assert.equal(
    new Headers(exchange.init.headers).get('content-type'),
    'application/x-www-form-urlencoded',
  )
  assert.deepEqual(exchange.form, {
    grant_type: 'authorization_code',
    client_id: 'client-two',
    client_secret: 'secret-two',
    redirect_uri: 'https://localhost.com',
    code: 'grant-two',
  })
  assert.equal(check.url, teamsUrl)
  assert.equal(check.init.method, 'GET')
  assert.equal(check.init.body, undefined)
  assert.equal(check.authorization, 'Zoho-oauthtoken access-two')
  assert.ok(net.calls.every(({ init }) => init.redirect === 'error' && init.signal))
  assert.deepEqual(state.data, linked)
  assert.deepEqual(link.status(), { state: 'connected', checkedAt: '2026-01-05T12:00:00.000Z' })
})

test('resumes a stored link with a renewal that carries no code', async () => {
  const { link, net, state } = setup(stored, token('access-one'), teams())
  await link.sync()
  assert.deepEqual(net.calls[0]?.form, {
    grant_type: 'refresh_token',
    client_id: 'client-one',
    client_secret: 'secret-one',
    refresh_token: 'refresh-one',
  })
  assert.equal(net.calls[1]?.authorization, 'Zoho-oauthtoken access-one')
  assert.equal(link.status().state, 'connected')
  assert.equal(state.saves, 0)
})

test('reuses the access until one minute before it expires', async () => {
  const { link, net, clock } = setup(
    undefined,
    granted(),
    teams(),
    teams(),
    token('access-new'),
    teams(),
  )
  await link.connect(credentials)
  clock.now = start + 3_540_000 - 1
  await link.sync()
  assert.deepEqual(net.steps(), ['authorization_code', 'teams', 'teams'])
  clock.now += 1
  await link.sync()
  assert.deepEqual(net.steps().slice(3), ['refresh_token', 'teams'])
  assert.equal(net.calls.at(-1)?.authorization, 'Zoho-oauthtoken access-new')
})

test('never trusts a lifetime longer than the one documented by Zoho', async () => {
  const { link, net, clock } = setup(
    stored,
    token('access-one', { expires_in: 3_600_000 }),
    teams(),
    token('access-new'),
    teams(),
  )
  await link.sync()
  clock.now += 3_600_000
  await link.sync()
  assert.deepEqual(net.steps(), ['refresh_token', 'teams', 'refresh_token', 'teams'])
})

for (const [name, refusal] of [
  ['HTTP 401', () => new Response(null, { status: 401 })],
  ['HTTP 400 with code 7700', expired],
  ['HTTP 400 with a textual code 7700', () => json({ code: '7700' }, 400)],
] as const) {
  test(`renews once when a cached access is refused with ${name}`, async () => {
    const { link, net } = setup(
      stored,
      token('access-one'),
      teams(),
      refusal(),
      token('access-new'),
      teams(),
    )
    await link.sync()
    await link.sync()
    assert.deepEqual(net.steps(), ['refresh_token', 'teams', 'teams', 'refresh_token', 'teams'])
    assert.equal(link.status().state, 'connected')
  })

  test(`does not renew again when the new access is refused with ${name}`, async () => {
    const { link, net } = setup(
      stored,
      token('access-one'),
      teams(),
      refusal(),
      token('access-new'),
      refusal(),
    )
    await link.sync()
    await link.sync()
    assert.equal(net.calls.length, 5)
    assert.equal(link.status().state, 'error')
  })
}

test('an explicit test always renews before checking', async () => {
  const { link, net } = setup(stored, token('access-one'), teams(), token('access-new'), teams())
  await link.sync()
  await link.test()
  assert.deepEqual(net.steps(), ['refresh_token', 'teams', 'refresh_token', 'teams'])
})

test('drops the cached access when the stored link was replaced', async () => {
  const { link, net, state } = setup(
    stored,
    token('access-one'),
    teams(),
    token('access-new'),
    teams(),
  )
  await link.sync()
  state.data = { ...stored, refreshToken: 'refresh-new' }
  await link.sync()
  assert.equal(net.calls[2]?.form.refresh_token, 'refresh-new')
  state.data = undefined
  await link.sync()
  assert.deepEqual(link.status(), { state: 'off' })
  assert.equal(net.calls.length, 4)
})

const tokenRefusals = [
  ['invalid_code', 200, /não aceita mais esta conexão/, 'error'],
  ['invalid_client', 200, /Client ID ou o Client Secret/, 'error'],
  ['invalid_client_secret', 400, /Client ID ou o Client Secret/, 'error'],
  ['Private team', 400, /recusou o acesso/, 'error'],
  ['Access Denied', 400, /excesso de pedidos/, 'unverified'],
] as const
for (const [error, status, message, state] of tokenRefusals) {
  test(`reports ${error} on renewal without retrying`, async () => {
    const { link, net, state: vault } = setup(stored, json({ error }, status))
    await link.sync()
    assert.equal(net.calls.length, 1)
    assert.equal(link.status().state, state)
    assert.match(link.status().message ?? '', message)
    assert.doesNotMatch(JSON.stringify(link.status()), privateText)
    assert.deepEqual(vault.data, stored)
  })
}

const teamRefusals: [string, () => Reply, RegExp, string][] = [
  ['missing scope', () => json({ message: 'Invalid OAuth Scope' }, 401), /permissão/, 'error'],
  ['nested scope', () => json({ error: { code: 'SCOPE_X' } }, 400), /permissão/, 'error'],
  ['forbidden', () => new Response('<html>', { status: 403 }), /permissão/, 'error'],
  ['bad request', () => json({ code: 7000 }, 400), /recusou/, 'error'],
  ['bad request without JSON', () => new Response('x', { status: 400 }), /recusou/, 'error'],
  ['rate limit', () => json({ code: 7700 }, 429), /excesso/, 'unverified'],
  ['server failure', () => json({ status: 'success' }, 503), /falar com o Zoho/, 'unverified'],
  ['network failure', () => new TypeError('secret-one'), /falar com o Zoho/, 'unverified'],
  ['failure under HTTP 200', () => json({ status: 'failed' }), /não reconhece/, 'unverified'],
  ['list under HTTP 200', () => json(['success']), /não reconhece/, 'unverified'],
  ['HTML under HTTP 200', () => new Response('<html>'), /não reconhece/, 'unverified'],
  ['empty body', () => new Response(null), /não reconhece/, 'unverified'],
  [
    'oversized body',
    () => json({ status: 'success', pad: 'x'.repeat(1024 * 1024) }),
    /não reconhece/,
    'unverified',
  ],
]
for (const [name, reply, message, state] of teamRefusals) {
  test(`explains a check refused by ${name} without retrying`, async () => {
    const { link, net } = setup(stored, token('access-one'), reply())
    assert.match(await failureOf(link.test()), message)
    assert.deepEqual(net.steps(), ['refresh_token', 'teams'])
    const status = link.status()
    assert.equal(status.state, state)
    assert.match(status.message ?? '', message)
    assert.equal(status.checkedAt, '2026-01-05T12:00:00.000Z')
    assert.doesNotMatch(JSON.stringify(status), privateText)
  })
}

const badTokens: [string, () => Response][] = [
  ['no access token', () => json({ expires_in: 3600 })],
  ['an access token that could split a header', () => token('access\r\nx: y')],
  ['no lifetime', () => json({ access_token: 'access-one' })],
  ['a lifetime of zero', () => token('access-one', { expires_in: 0 })],
  ['an unsuccessful status', () => json({ access_token: 'access-one', expires_in: 3600 }, 400)],
  ['a list', () => json([])],
  ['an oversized body', () => token('access-one', { pad: 'x'.repeat(16 * 1024) })],
]
for (const [name, reply] of badTokens) {
  test(`does not use a token answer with ${name}`, async () => {
    const { link, net } = setup(stored, reply())
    await link.sync()
    assert.equal(net.calls.length, 1)
    assert.equal(link.status().state, 'unverified')
  })
}

test('recovers after a temporary failure and removes the old message', async () => {
  const { link } = setup(stored, new TypeError('offline'), token('access-one'), teams())
  await link.sync()
  assert.equal(link.status().state, 'unverified')
  await link.sync()
  assert.deepEqual(link.status(), { state: 'connected', checkedAt: '2026-01-05T12:00:00.000Z' })
})

const failedConnections: [string, Reply[], RegExp][] = [
  ['spent code', [json({ error: 'invalid_code' })], /Gere um novo código/],
  ['no refresh token', [token('access-two')], /renovação/],
  ['no access token', [json({ refresh_token: 'refresh-two' })], /gere um novo código/],
  ['refused access', [granted(), new Response(null, { status: 401 })], /recusou/],
  ['missing scope', [granted(), json({ message: 'scope' }, 403)], /permissão/],
  ['network failure', [new TypeError('grant-two')], /gere um novo código/],
  ['failed check', [granted(), new Response(null, { status: 502 })], /gere um novo código/],
]
for (const [name, replies, message] of failedConnections) {
  test(`keeps the previous link and its access after a connection with ${name}`, async () => {
    const { link, net, state } = setup(stored, token('access-one'), teams(), ...replies, teams())
    await link.sync()
    const before = link.status()
    assert.match(await failureOf(link.connect(credentials)), message)
    assert.deepEqual(link.status(), before)
    assert.deepEqual(state, { data: stored, saves: 0, clears: 0 })
    await link.sync()
    assert.equal(net.calls.at(-1)?.authorization, 'Zoho-oauthtoken access-one')
    assert.equal(net.steps().filter((step) => step === 'authorization_code').length, 1)
  })
}

test('refuses incomplete credentials before any request', async () => {
  const { link, net } = setup(undefined)
  for (const change of [{ clientId: ' ' }, { clientSecret: 'secret two' }, { code: 'a\nb' }])
    assert.match(await failureOf(link.connect({ ...credentials, ...change })), /Preencha/)
  const missing = { clientId: 'client-two', clientSecret: 'secret-two' } as Credentials
  assert.match(await failureOf(link.connect(missing)), /Preencha/)
  assert.equal(net.calls.length, 0)
})

test('replaces vault failures with fixed messages', async () => {
  const broken = async () => {
    throw new Error('secret-one at C:/private')
  }
  const { vault, state } = memoryVault(stored)
  const net = network(granted(), teams(), token('access-one'), teams())
  const options = { fetch: net.fetch, now: () => start }

  const unsaved = zohoLink({ ...vault, save: broken }, options)
  assert.match(await failureOf(unsaved.connect(credentials)), /guardar a conexão/)
  assert.deepEqual(unsaved.status(), { state: 'off' })

  const unread = zohoLink({ ...vault, read: broken }, options)
  await unread.sync()
  assert.equal(unread.status().state, 'error')
  assert.match(unread.status().message ?? '', /ler a conexão/)
  assert.equal(net.calls.length, 2)
  await unread.disconnect()
  assert.deepEqual(unread.status(), { state: 'off' })

  state.data = stored
  const uncleared = zohoLink({ ...vault, clear: broken }, options)
  await uncleared.sync()
  assert.match(await failureOf(uncleared.disconnect()), /remover a conexão/)
  assert.equal(uncleared.status().state, 'error')
})

test('treats a damaged vault entry as an error that can be undone', async () => {
  const { link, net, state } = setup({ ...stored, refreshToken: '' })
  await link.sync()
  assert.equal(link.status().state, 'error')
  await link.disconnect()
  assert.equal(net.calls.length, 0)
  assert.equal(state.data, undefined)
  assert.deepEqual(link.status(), { state: 'off' })
})

test('contains an unexpected failure of its own clock', async () => {
  const { vault } = memoryVault(stored)
  let broken = true
  const now = () => {
    if (broken) throw new Error('secret-one')
    return start
  }
  const link = zohoLink(vault, { fetch: network().fetch, now })
  assert.match(await failureOf(link.test()), /concluir a operação/)
  await link.sync()
  broken = false
  await link.disconnect()
  assert.deepEqual(link.status(), { state: 'off' })
})

test('shares simultaneous identical operations', async () => {
  const { link, net, state } = setup(
    undefined,
    granted(),
    teams(),
    token('access-new'),
    teams(),
    teams(),
  )
  await Promise.all([link.connect(credentials), link.connect({ ...credentials })])
  assert.equal(state.saves, 1)
  await Promise.all([link.test(), link.test()])
  await Promise.all([link.sync(), link.sync()])
  assert.deepEqual(net.steps(), ['authorization_code', 'teams', 'refresh_token', 'teams', 'teams'])
  await Promise.all([link.disconnect(), link.disconnect()])
  assert.equal(state.clears, 1)
})

test('runs different operations one after the other', async () => {
  const renewal = held()
  const { link, net, state } = setup(stored, renewal.answer, teams(), granted(), teams())
  const syncing = link.sync()
  const connecting = link.connect(credentials)
  await renewal.started
  assert.equal(link.status().state, 'unverified')
  assert.equal(net.calls.length, 1)
  renewal.release(token('access-one'))
  await Promise.all([syncing, connecting])
  assert.deepEqual(net.steps(), ['refresh_token', 'teams', 'authorization_code', 'teams'])
  assert.deepEqual(state.data, linked)
})

test('a disconnection interrupts a renewal, and its late answer changes nothing', async () => {
  const renewal = held()
  const { link, net, state } = setup(stored, renewal.answer)
  const testing = failureOf(link.test())
  const waiting = failureOf(link.connect(credentials))
  const { init } = await renewal.started
  await link.disconnect()
  assert.equal(init.signal?.aborted, true)
  assert.match(await testing, /conexão foi desfeita/)
  assert.match(await waiting, /conexão foi desfeita/)
  renewal.release(token('access-one'))
  await link.sync()
  assert.deepEqual(link.status(), { state: 'off' })
  assert.deepEqual(state, { data: undefined, saves: 0, clears: 1 })
  assert.equal(net.calls.length, 1)
})

test('a disconnection also removes a link that was being saved', async () => {
  const { state, vault } = memoryVault()
  const saving = Promise.withResolvers<void>()
  const saved = Promise.withResolvers<void>()
  const save = async (data: Secrets) => {
    saving.resolve()
    await saved.promise
    await vault.save(data)
  }
  const net = network(granted(), teams())
  const link = zohoLink({ ...vault, save }, { fetch: net.fetch, now: () => start })
  const connecting = failureOf(link.connect(credentials))
  await saving.promise
  const disconnecting = link.disconnect()
  saved.resolve()
  await disconnecting
  assert.match(await connecting, /conexão foi desfeita/)
  assert.deepEqual(state, { data: undefined, saves: 1, clears: 1 })
  assert.deepEqual(link.status(), { state: 'off' })
})

test('respects the order of disconnect, connect and disconnect', async () => {
  const { link, net, state } = setup(undefined, granted(), teams())
  const first = link.disconnect()
  const connecting = failureOf(link.connect(credentials))
  await Promise.all([first, link.disconnect()])
  await connecting
  assert.equal(state.data, undefined)
  assert.equal(net.calls.length, 0)
  await link.connect(credentials)
  assert.deepEqual(state.data, linked)
  assert.equal(link.status().state, 'connected')
})

/** Lets the pending promises run while the timers are controlled by the test. */
const settle = () => new Promise((resolve) => setImmediate(resolve))

async function expire(t: TestContext, reply: Reply) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { link } = setup(stored, reply)
  const failing = failureOf(link.test())
  await settle()
  t.mock.timers.tick(9_999)
  await settle()
  assert.equal(link.status().message, undefined)
  t.mock.timers.tick(1)
  assert.match(await failing, /falar com o Zoho/)
  assert.equal(link.status().state, 'unverified')
}

test('gives up on a request that ignores the abort signal', async (t) => {
  await expire(t, () => new Promise<Response>(() => {}))
})

test('gives up on a body that never ends and releases it', async (t) => {
  const cancel = t.mock.fn()
  await expire(t, new Response(new ReadableStream({ cancel })))
  assert.equal(cancel.mock.callCount(), 1)
})

test('keeps products apart', async () => {
  const one = setup(stored, token('access-one'), teams())
  const two = setup(undefined, granted(), teams(), teams())
  await Promise.all([one.link.sync(), two.link.connect(credentials)])
  await one.link.disconnect()
  await two.link.sync()
  assert.deepEqual(one.link.status(), { state: 'off' })
  assert.equal(two.link.status().state, 'connected')
  assert.deepEqual(two.state.data, linked)
  assert.equal(two.net.calls.at(-1)?.authorization, 'Zoho-oauthtoken access-two')
})

test('never exposes credentials through the link, its status or the console', async (t) => {
  const write = t.mock.method(console, 'log', () => {})
  const warn = t.mock.method(console, 'error', () => {})
  const { link } = setup(undefined, granted(), teams())
  await link.connect(credentials)
  const visible = [link, link.status()].map(
    (value) => JSON.stringify(value) + inspect(value, { showHidden: true, depth: 9 }),
  )
  assert.doesNotMatch(visible.join('\n'), privateText)
  assert.equal(write.mock.callCount() + warn.mock.callCount(), 0)
  link.status().state = 'off'
  assert.equal(link.status().state, 'connected')
})

test('uses the global fetch and clock by default', async (t) => {
  const net = network(token('access-one'), teams())
  t.mock.method(globalThis, 'fetch', net.fetch)
  const link = zohoLink(memoryVault(stored).vault)
  await link.sync()
  assert.equal(link.status().state, 'connected')
  assert.ok(Math.abs(Date.now() - Date.parse(link.status().checkedAt ?? '')) < 60_000)
})
