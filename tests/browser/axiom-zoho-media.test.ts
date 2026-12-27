import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'

import { type APIResponse, type Browser, chromium, type Route } from 'playwright'

import { mediaClient } from '../../src/modules/axiom/zoho/media/client.js'
import { mediaId, type MediaRef } from '../../src/modules/axiom/zoho/media/index.js'
import { defaultLimits, itemPath } from '../../src/modules/axiom/zoho/media/model.js'
import type { Cipher } from '../../src/modules/axiom/zoho/vault-store.js'

const target = { workspace: 'team-one', projectNo: '12', itemNo: '34', itemId: '123456' }
const limits = { ...defaultLimits, pageMs: 10_000, settleMs: 1_500, pollMs: 20 }
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
)
const file = (id: string) => `https://docs.zoho.com/api/v2/files/download?resourceId=${id}`
const pasted = (id: string) =>
  `https://download-accl.zoho.com/webdownload?x-service=EX&event-id=${id}_1`
const ref = (kind: MediaRef['kind'], url: string, size?: number): MediaRef => ({
  kind,
  id: mediaId(url) ?? '',
  ...(size === undefined ? {} : { size }),
})
const cipher: Cipher = { protect: async (plain) => plain, unprotect: async (sealed) => sealed }

type Answer = Partial<{ status: number; body: Buffer; headers: Record<string, string> }>

/** Page that renders the item tabs and, for each tab, the given content. */
const screen = (attachments: string, description: string) => `<!doctype html>
  <a href="#${itemPath(target)}details">Item</a>
  <main></main>
  <script>
    document.cookie = 'session=synthetic; domain=.zoho.com; path=/; secure'
    const tabs = ${JSON.stringify({ attachments, description })}
    const tab = location.hash.split('/').pop()
    document.querySelector('main').innerHTML = tabs[tab] ?? ''
  </script>`

/** Offline Zoho: every address is answered here, and unknown ones are recorded and refused. */
async function offline(t: TestContext, html: string, answers: Record<string, Answer> = {}) {
  const folder = mkdtempSync(join(tmpdir(), 'zoho-media-browser-'))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  const requested: string[] = []
  const downloads: { url: string; options: unknown }[] = []
  const agents: (string | undefined)[] = []
  const cookies: string[] = []

  const answer = async (route: Route) => {
    const request = route.request()
    const url = request.url()
    if (url.startsWith('https://sprints.zoho.com/workspace/')) {
      agents.push(request.headers()['user-agent'])
      return route.fulfill({ contentType: 'text/html', body: html })
    }
    requested.push(url)
    const found = answers[url]
    if (!found) return route.abort()
    return route.fulfill({ status: 200, contentType: 'image/png', body: png, ...found })
  }
  const get = async (url: string, options: unknown) => {
    downloads.push({ url, options })
    const { status = 200, body = png, headers = {} } = answers[url] ?? {}
    return {
      status: () => status,
      headers: () => headers,
      body: async () => body,
      dispose: async () => undefined,
    } as APIResponse
  }
  const launch = async (): Promise<Browser> => {
    const browser = await chromium.launch({ args: ['--host-resolver-rules=MAP * ~NOTFOUND'] })
    const create = browser.newContext.bind(browser)
    browser.newContext = async (options) => {
      const context = await create(options)
      await context.route('**/*', answer)
      context.request.get = get
      cookies.push(...(await context.cookies()).map(({ name, value }) => `${name}=${value}`))
      return context
    }
    return browser
  }
  const client = mediaClient({ launch, cipher, limits })
  const signal = new AbortController().signal
  await client.loginMedia(folder, 'alpha', target, signal)
  const read = (refs: MediaRef[], abort = signal) =>
    client.readMedia(folder, 'alpha', { target, refs }, abort)
  const versions = async () => {
    const values: string[] = []
    await client.readMedia(folder, 'alpha', { target, refs: [], releases: values }, signal)
    return values
  }
  return { read, requested, downloads, agents, cookies, versions }
}

test('today’s release comes only from visible release links of this item and project', async (t) => {
  const link = (project: string, itemId = target.itemId, label = `Version ${project}`) =>
    `<a class="dtlLBoxData" data-zsqa-id="itemdetails_${itemId}_leftpanel_releaselink" href="#P${project}/releasedetails/100">${label}</a>`
  const column = (links: string) =>
    `${screen('', '')}<div class="dtlLBdy"><span class="dtlLBoxFldData">${links}</span></div>`
  const others = ['654321', '1234567', '9123456', '34'].map((id) => link('12', id, `Item ${id}`))
  const html = `${column([link('12'), link('23'), ...others].join(''))}${link('other')}`
  assert.deepEqual(await (await offline(t, html)).versions(), ['Version 12'])
  // Another workspace may show the same local project and item numbers for a different item.
  assert.deepEqual(await (await offline(t, column(others.join('')))).versions(), [])
  assert.deepEqual(await (await offline(t, screen('', ''))).versions(), [])
})

test('only a requested inline image that requires authentication asks for login', async (t) => {
  const answers = {
    [pasted('redirect')]: {
      status: 302,
      headers: { location: 'https://accounts.zoho.com/signin' },
    },
    [pasted('denied')]: { status: 401 },
    [pasted('gone')]: { status: 404 },
  }
  const tags = Object.keys(answers)
    .map((url) => '<img src="' + url + '">')
    .join('')
  const zoho = await offline(t, screen('', tags), answers)
  for (const id of ['denied', 'redirect'])
    await assert.rejects(zoho.read([ref('inline', pasted(id))]), { message: 'login' })
  assert.deepEqual(await zoho.read([ref('inline', pasted('gone'))]), [])
})

test('reads authorized attachments and pasted images with the session saved at login', async (t) => {
  const thumb = `${pasted('one')}&x-cli-msg=thumbnail`
  const outside = 'https://tracker.example.test/pixel.png'
  const zoho = await offline(
    t,
    screen(
      `<a href="${file('first')}">1</a><a href="${file('other')}">2</a>
       <a href="https://example.test/page">3</a>`,
      `<img src="${pasted('one')}"><img src="${thumb}"><img src="${outside}">
       <img src="${pasted('unrequested')}">`,
    ),
    { [pasted('one')]: {}, [thumb]: {}, [pasted('unrequested')]: {}, [outside]: {} },
  )
  const refs = [ref('inline', pasted('one'), png.length), ref('attachment', file('first'))]
  const images = await zoho.read(refs)
  assert.deepEqual(
    images,
    refs.map(({ id }) => ({ id, mime: 'image/png', body: png })),
  )
  assert.deepEqual(zoho.downloads, [
    {
      url: file('first'),
      options: {
        maxRedirects: 0,
        timeout: limits.pageMs,
        headers: { referer: 'https://sprints.zoho.com/' },
      },
    },
  ])
  assert.ok(!zoho.requested.includes(outside))
  assert.equal(new Set(zoho.agents).size, 1)
  assert.deepEqual(zoho.cookies, ['session=synthetic'])
})

test('leaves out missing, invalid, oversized and mismatched images', async (t) => {
  const huge = { 'content-length': String(limits.imageBytes + 1) }
  const names = ['html', 'huge', 'gone', 'size']
  const zoho = await offline(
    t,
    screen(
      names.map((name) => `<a href="${file(name)}">${name}</a>`).join(''),
      `<img src="${pasted('html')}"><img src="${pasted('error')}">`,
    ),
    {
      [file('html')]: { body: Buffer.from('<html></html>') },
      [file('huge')]: { headers: huge },
      [file('gone')]: { status: 404 },
      [pasted('html')]: { body: Buffer.from('<html></html>') },
      [pasted('error')]: { status: 500 },
    },
  )
  const refs = [
    ref('attachment', file('html')),
    ref('attachment', file('huge')),
    ref('attachment', file('gone')),
    ref('attachment', file('size'), png.length + 1),
    ref('attachment', file('absent')),
    ref('inline', pasted('html')),
    ref('inline', pasted('error')),
  ]
  assert.deepEqual(await zoho.read(refs), [])
  assert.equal(zoho.downloads.length, names.length)
})

test('a download that asks for authentication requires a new login', async (t) => {
  const answers = {
    [file('redirect')]: {
      status: 302,
      headers: { location: 'https://accounts.zoho.com/signin?next=private' },
    },
    [file('denied')]: { status: 401 },
  }
  const links = Object.keys(answers).map((url) => `<a href="${url}">file</a>`)
  const zoho = await offline(t, screen(links.join(''), ''), answers)
  for (const url of Object.keys(answers))
    await assert.rejects(zoho.read([ref('attachment', url)]), { message: 'login' })
})

test('cancelling stops a read that is waiting for an image', async (t) => {
  const zoho = await offline(t, screen('', ''))
  const controller = new AbortController()
  const pending = zoho.read([ref('inline', pasted('never'))], controller.signal)
  setTimeout(() => controller.abort(), 300)
  await assert.rejects(pending, { message: 'A operação com o Zoho foi cancelada.' })
})
