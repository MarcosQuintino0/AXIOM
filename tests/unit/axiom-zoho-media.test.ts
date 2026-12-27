import assert from 'node:assert/strict'
import {
  existsSync,
  linkSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'

import type { Browser, LaunchOptions } from 'playwright'

import { mediaClient, type MediaRequest } from '../../src/modules/axiom/zoho/media/client.js'
import * as media from '../../src/modules/axiom/zoho/media/index.js'
import { defaultLimits, itemUrl } from '../../src/modules/axiom/zoho/media/model.js'
import { type MediaSession, sessionStore } from '../../src/modules/axiom/zoho/media/session.js'
import { dpapi } from '../../src/modules/axiom/zoho/vault-dpapi.js'
import type { Cipher } from '../../src/modules/axiom/zoho/vault-store.js'

const target = { workspace: 'team-one', projectNo: '12', itemNo: '34', itemId: '123456' }
const refs: media.MediaRef[] = [{ kind: 'attachment', id: 'a'.repeat(64) }]
const limits = { ...defaultLimits, pageMs: 60, settleMs: 20, pollMs: 1 }
const loginError = { message: 'login' }
const readError = { message: 'Não foi possível ler as imagens do Zoho.' }
const signInError = { message: 'Não foi possível concluir o login no Zoho.' }
const cancelled = { message: 'A operação com o Zoho foi cancelada.' }
const details = itemUrl(target, 'details')
const live = () => new AbortController().signal

const cookie = (domain: string) => ({
  name: 'session',
  value: 'synthetic-cookie',
  domain,
  path: '/',
  expires: -1,
  httpOnly: true,
  secure: true,
  sameSite: 'Lax' as const,
})
const session: MediaSession = { cookies: [cookie('.zoho.com')], userAgent: 'Synthetic/1.0' }

/** Reversible cipher that, like the real one, refuses another scope. */
const cipher: Cipher = {
  protect: async (plain, scope) =>
    Buffer.concat([scope, Buffer.from(plain.map((byte) => byte ^ 0x5a))]),
  unprotect: async (sealed, scope) => {
    if (!sealed.subarray(0, 32).equals(scope)) throw new Error('synthetic scope detail')
    return Buffer.from(sealed.subarray(32).map((byte) => byte ^ 0x5a))
  },
}

function folderFor(t: TestContext) {
  const folder = mkdtempSync(join(tmpdir(), 'zoho-media-'))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  return folder
}

interface Script {
  /** Addresses that the page shows on successive polls. The last one stays. */
  urls: string[]
  links?: number
  pages?: number
  goto?: () => Promise<void>
}

/** Browser double that records its options and closing. */
function browserDouble({ urls, links = 1, pages = 1, goto }: Script) {
  const launches: LaunchOptions[] = []
  const contexts: unknown[] = []
  const state = { closed: 0 }
  const page = {
    url: () => (urls.length > 1 ? urls.shift() : urls[0]) ?? '',
    goto: goto ?? (async () => undefined),
    locator: () => ({ count: async () => links }),
    evaluate: async () => session.userAgent,
    on: () => undefined,
    close: async () => undefined,
  }
  const context = {
    newPage: async () => page,
    pages: () => Array(pages).fill(page),
    cookies: async () => [
      cookie('.zoho.com'),
      cookie('sprints.zoho.com'),
      cookie('.example.test'),
      cookie('notzoho.com'),
    ],
    route: async () => undefined,
  }
  const browser = {
    newContext: async (options: unknown) => {
      contexts.push(options)
      return context
    },
    close: async () => {
      state.closed += 1
    },
  }
  const launch = async (options: LaunchOptions) => {
    launches.push(options)
    return browser as unknown as Browser
  }
  return { launches, contexts, state, launch }
}

test('login saves only Zoho cookies and the user agent, encrypted, in its own window', async (t) => {
  const folder = join(folderFor(t), 'new')
  const double = browserDouble({ urls: ['https://accounts.zoho.com/signin', details] })
  const client = mediaClient({ launch: double.launch, cipher, limits })
  assert.equal(await client.hasMediaSession(folder, 'alpha'), false)
  await client.loginMedia(folder, 'alpha', target, live())
  assert.deepEqual(double.launches, [
    { channel: 'chromium', chromiumSandbox: true, headless: false },
  ])
  assert.deepEqual(double.contexts, [{ locale: 'pt-BR', viewport: null }])
  assert.equal(double.state.closed, 1)
  assert.equal(await client.hasMediaSession(folder, 'alpha'), true)
  assert.equal(await client.hasMediaSession(folder, 'beta'), false)
  assert.deepEqual(readdirSync(folder), ['zoho-media-alpha.session'])
  assert.doesNotMatch(
    readFileSync(join(folder, 'zoho-media-alpha.session'), 'latin1'),
    /synthetic-cookie|Synthetic/,
  )
  const saved = await sessionStore(folder, 'alpha', target, cipher).read()
  assert.deepEqual(saved, {
    cookies: [cookie('.zoho.com'), cookie('sprints.zoho.com')],
    userAgent: session.userAgent,
  })
})

test('login waits for the confirmed item and saves nothing when it never appears', async (t) => {
  const folder = folderFor(t)
  for (const script of [
    { urls: [details], links: 0 },
    { urls: [itemUrl({ ...target, itemNo: '35' }, 'details')] },
    { urls: [details], pages: 0 },
  ]) {
    const double = browserDouble(script)
    const short = { ...limits, loginMs: 40 }
    const client = mediaClient({ launch: double.launch, cipher, limits: short })
    await assert.rejects(client.loginMedia(folder, 'alpha', target, live()), signInError)
    assert.ok(double.state.closed >= 1)
    assert.deepEqual(readdirSync(folder), [])
  }
})

test('login opens no window when the session could not be protected', async (t) => {
  const double = browserDouble({ urls: [details] })
  const broken = { ...cipher, protect: () => Promise.reject(new Error('synthetic detail')) }
  const client = mediaClient({ launch: double.launch, cipher: broken, limits })
  await assert.rejects(client.loginMedia(folderFor(t), 'alpha', target, live()), signInError)
  assert.equal(double.launches.length, 0)
})

test('cancelling closes the browser in every phase', async (t) => {
  const folder = folderFor(t)
  const waiting = new AbortController()
  const double = browserDouble({ urls: ['https://accounts.zoho.com/signin'] })
  const client = mediaClient({ launch: double.launch, cipher, limits })
  const pending = client.loginMedia(folder, 'alpha', target, waiting.signal)
  setTimeout(() => waiting.abort(), 15)
  await assert.rejects(pending, cancelled)
  assert.ok(double.state.closed >= 1)

  const starting = new AbortController()
  const late = browserDouble({ urls: [details] })
  const slow = mediaClient({
    launch: async (options) => {
      starting.abort()
      return late.launch(options)
    },
    cipher,
    limits,
  })
  await assert.rejects(slow.loginMedia(folder, 'alpha', target, starting.signal), cancelled)
  assert.equal(late.state.closed, 1)
  assert.equal(late.contexts.length, 0)

  const unused = browserDouble({ urls: [details] })
  const idle = mediaClient({ launch: unused.launch, cipher, limits })
  await assert.rejects(
    idle.readMedia(folder, 'alpha', { target, refs }, AbortSignal.abort()),
    cancelled,
  )
  assert.equal(unused.launches.length, 0)

  const saving = sessionStore(folder, 'alpha', target, cipher)
  await assert.rejects(saving.save(session, AbortSignal.abort()))
  assert.deepEqual(readdirSync(folder), [])
})

test('reading reports a signed-out session, a missing item and a failed navigation', async (t) => {
  const folder = folderFor(t)
  await sessionStore(folder, 'alpha', target, cipher).save(session, live())
  const read = async (script: Script, request: MediaRequest = { target, refs }) => {
    const double = browserDouble(script)
    const client = mediaClient({ launch: double.launch, cipher, limits })
    try {
      return await client.readMedia(folder, 'alpha', request, live())
    } finally {
      assert.equal(double.state.closed, 1)
      assert.equal(double.launches[0]?.headless, true)
      assert.deepEqual(double.contexts[0], {
        acceptDownloads: false,
        locale: 'pt-BR',
        storageState: { cookies: session.cookies, origins: [] },
        userAgent: session.userAgent,
      })
    }
  }
  const signedOut = { urls: ['https://accounts.zoho.com/signin'] }
  await assert.rejects(read(signedOut), loginError)
  // Without images, only the release reading can notice that the session has ended.
  await assert.rejects(read(signedOut, { target, refs: [], releases: [] }), loginError)
  await assert.rejects(read({ urls: [itemUrl(target, 'attachments')], links: 0 }), readError)
  await assert.rejects(
    read({
      urls: [details],
      goto: () => Promise.reject(new Error('https://private.example.test')),
    }),
    readError,
  )
})

test('invalid requests and empty lists never start a browser', async (t) => {
  const folder = folderFor(t)
  const double = browserDouble({ urls: [details] })
  const client = mediaClient({ launch: double.launch, cipher, limits })
  assert.deepEqual(await client.readMedia(folder, 'alpha', { target, refs: [] }, live()), [])
  await assert.rejects(client.readMedia('relative', 'alpha', { target, refs }, live()), readError)
  await assert.rejects(client.readMedia(folder, '../a', { target, refs }, live()), readError)
  await assert.rejects(client.readMedia(folder, 'alpha', { target, refs }, live()), loginError)
  await assert.rejects(client.hasMediaSession(folder, '../a'), /consultar/)
  await assert.rejects(client.forgetMedia(folder, '../a'), /remover/)
  assert.equal(double.launches.length, 0)
})

test('a session opens only for its own product, workspace and project', async (t) => {
  const folder = folderFor(t)
  const store = sessionStore(folder, 'alpha', target, cipher)
  await store.save(session, live())
  const other = (change: object) =>
    sessionStore(folder, 'alpha', { ...target, ...change }, cipher).read()
  assert.deepEqual(await other({ itemNo: '99' }), session)
  await assert.rejects(other({ projectNo: '13' }), loginError)
  await assert.rejects(other({ workspace: 'team-two' }), loginError)
  const file = join(folder, 'zoho-media-alpha.session')
  writeFileSync(join(folder, 'zoho-media-beta.session'), readFileSync(file))
  await assert.rejects(sessionStore(folder, 'beta', target, cipher).read(), loginError)

  // Even a cipher that ignores the scope cannot open the session of another owner.
  const loose: Cipher = { protect: async (plain) => plain, unprotect: async (sealed) => sealed }
  await sessionStore(folder, 'alpha', target, loose).save(session, live())
  const moved = sessionStore(folder, 'alpha', { ...target, projectNo: '13' }, loose)
  await assert.rejects(moved.read(), loginError)
})

test('damaged files and invalid content are rejected', async (t) => {
  const folder = folderFor(t)
  const file = join(folder, 'zoho-media-alpha.session')
  const store = sessionStore(folder, 'alpha', target, cipher)
  for (const content of ['', 'other file', 'AXIOM-ZOHO-MEDIA-1\nshort', 'x'.repeat(70_000)]) {
    writeFileSync(file, content)
    await assert.rejects(store.read(), loginError)
  }
  const [valid] = session.cookies
  const invalid: unknown[] = [
    { ...session, cookies: [] },
    { ...session, cookies: 'none' },
    { ...session, userAgent: 'line\nbreak' },
    { ...session, cookies: [null] },
    { ...session, cookies: [{ ...valid, name: 1 }] },
    { ...session, cookies: [{ ...valid, expires: 'never' }] },
    { ...session, cookies: [{ ...valid, sameSite: 'Other' }] },
    { ...session, cookies: [{ ...valid, domain: '.example.test' }] },
  ]
  for (const value of invalid) await assert.rejects(store.save(value as MediaSession, live()))
  const large = { ...session, cookies: [{ ...cookie('.zoho.com'), value: 'x'.repeat(70_000) }] }
  await assert.rejects(store.save(large, live()), /too large/)
})

test('links never stand in for the folder or the session file', async (t) => {
  const folder = folderFor(t)
  const real = join(folder, 'real')
  await sessionStore(real, 'alpha', target, cipher).save(session, live())
  const client = mediaClient({ launch: browserDouble({ urls: [] }).launch, cipher, limits })
  linkSync(join(real, 'zoho-media-alpha.session'), join(real, 'zoho-media-beta.session'))
  assert.equal(await client.hasMediaSession(real, 'beta'), false)
  const linked = join(folder, 'linked')
  symlinkSync(real, linked, 'junction')
  await assert.rejects(client.hasMediaSession(linked, 'alpha'), /consultar/)
  await assert.rejects(client.forgetMedia(linked, 'alpha'), /remover/)
  await assert.rejects(sessionStore(linked, 'alpha', target, cipher).save(session, live()))
  assert.ok(existsSync(join(real, 'zoho-media-alpha.session')))
})

test('forgetting removes the session and its drafts, and nothing else', async (t) => {
  const folder = folderFor(t)
  const kept = ['zoho-alpha.vault', 'zoho-media-alpha-two.session']
  const removed = ['zoho-media-alpha.session', 'zoho-media-alpha.session.draft.tmp']
  for (const name of [...kept, ...removed]) writeFileSync(join(folder, name), 'synthetic')
  await media.forgetMedia(folder, 'alpha')
  assert.deepEqual(readdirSync(folder).sort(), kept.sort())
  await media.forgetMedia(folder, 'alpha')
  await media.forgetMedia(join(folder, 'missing'), 'alpha')
})

test('the public entry needs a login first and rejects a cancelled one', async (t) => {
  const folder = folderFor(t)
  assert.equal(await media.hasMediaSession(folder, 'alpha'), false)
  await assert.rejects(media.readMedia(folder, 'alpha', { target, refs }, live()), loginError)
  await assert.rejects(media.loginMedia(folder, 'alpha', target, AbortSignal.abort()), cancelled)
})

test('protects a synthetic session on Windows and refuses to save elsewhere', async (t) => {
  const folder = folderFor(t)
  const store = sessionStore(folder, 'alpha', target, dpapi())
  if (process.platform !== 'win32') {
    await assert.rejects(store.save(session, live()), { name: 'VaultError' })
    assert.deepEqual(readdirSync(folder), [])
    return
  }
  await store.save(session, live())
  assert.deepEqual(await store.read(), session)
  const other = sessionStore(folder, 'alpha', { ...target, projectNo: '13' }, dpapi())
  await assert.rejects(other.read(), loginError)
})
