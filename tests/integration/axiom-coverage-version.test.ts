/* Two tabs of the same product. An old page never changes, or receives, another version. */
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { test, type TestContext } from 'node:test'

import { chromium } from 'playwright'

import type { CoverageMap } from '../../src/modules/axiom/coverage/model.js'
import {
  type CoveragePanel,
  coveragePanel,
  decoded,
  startFields,
} from '../support/coverage-panel.js'
import { manual, nav, openShop } from '../support/coverage-product.js'

const old = '2.4.0'
const recent = '2.5.0 <beta> & "rc"'
const stale = /Nada foi alterado: a página era de outra versão/

type Fields = Record<string, string>
/** Hidden and typed fields of every form that posts, exactly as the page has them. */
const formsOf = (html: string): Fields[] =>
  (html.match(/<form [^]*?<\/form>/g) ?? [])
    .filter((form) => /method="post"/.test(form))
    .map((form) =>
      Object.fromEntries(
        (form.match(/<input [^>]*>/g) ?? []).map((input) => [
          /name="([^"]*)"/.exec(input)?.[1] ?? '',
          decoded(/value="([^"]*)"/.exec(input)?.[1] ?? ''),
        ]),
      ),
    )
/** A page that stays open while the server goes on. */
async function tab({ get }: CoveragePanel, query: string) {
  const html = await get(query)
  const forms = formsOf(html)
  const form = (op: string, id?: string) => {
    const found = forms.find((item) => item.op === op && (id === undefined || item.id === id))
    assert.ok(found, `${op} is on the page`)
    return found
  }
  return { html, query, forms, form }
}
async function send({ url }: CoveragePanel, query: string, fields: Fields) {
  const response = await fetch(url, {
    ...{ method: 'POST', body: new URLSearchParams(fields) },
    headers: { origin: new URL(url).origin, referer: `${url}?${query}` },
  })
  return { status: response.status, html: await response.text(), url: new URL(response.url) }
}
const limitOf = (map: CoverageMap) => {
  const item = map.cases.find((entry) => entry.title.includes('no máximo'))
  assert.ok(item)
  return item
}
const questionOf = (map: CoverageMap) => {
  const item = map.cases.find((entry) => entry.state === 'question')
  assert.ok(item)
  return item
}
/** Both versions with a selection, and the old one on screen. */
async function twoVersions(t: TestContext, options: Parameters<typeof coveragePanel>[1] = {}) {
  const panel = await coveragePanel(t, options)
  const { post, map } = panel
  for (const version of [recent, old]) {
    await post(startFields(version), 'view=coverage-setup')
    await post({ op: 'coverage-add', id: limitOf(map.need()).id })
  }
  const open = (version: string) =>
    post({ op: 'coverage-open', id: version }, 'view=coverage-setup')
  /** What is recorded, read again from the database. */
  const saved = () => {
    const space = openShop(panel.box)
    const { coverage } = space
    assert.ok(coverage)
    const maps = [old, recent].map((version) => {
      coverage.open(version)
      return structuredClone(coverage.need())
    })
    coverage.open(map.need().version)
    return { close: () => space.close(), maps }
  }
  const state = async () => {
    const { close, maps } = saved()
    await close()
    return maps
  }
  return { panel, open, state }
}

test('every form of an old page is refused, and neither version changes', async (t) => {
  let calls = 0
  const claude = async () => {
    calls++
    return { answer: {}, model: 'fake', tokens: 0 } as never
  }
  const { panel, open, state } = await twoVersions(t, {
    ...{ allowed: true, base: 'http://127.0.0.1:9', agents: { claude } },
    browser: () => Promise.reject(new Error('no browser here')),
  })
  const { map, box, post } = panel
  box.write('web', 'docs/manual.md', manual.replace('R$ 50,00', 'R$ 80,00'))
  await post({ op: 'coverage-refresh', id: '' }, 'view=coverage-changes')
  assert.ok(map.pending.length)
  box.write('web', 'docs/manual.md', `${manual.replace('R$ 50,00', 'R$ 80,00')}\nOutra frase.\n`)
  box.write('qa', 'specs/a.spec.ts', "test('sem relação', () => { expect(1).toBe(1) })")
  const { cases, areas } = map.need()
  const screen = areas.find((area) => area.layer === 'frontend' && area.path)
  const queries = [
    ...['home', 'coverage', 'coverage-selection', 'coverage-changes', 'coverage-setup'],
    ...['coverage-watch', ...areas.map(({ id }) => `coverage-area&id=${id}`)],
    ...cases.map(({ id }) => `coverage-case&id=${id}`),
  ].map((view) => `view=${view}`)
  const tabs = []
  for (const query of queries) tabs.push(await tab(panel, query))
  const forms = tabs.flatMap(({ forms: own, query }) =>
    own.filter(({ op }) => op?.startsWith('coverage-')).map((form) => ({ form, query })),
  )
  assert.ok(
    forms.every(({ form }) => form.shown === old),
    'every form carries its version',
  )

  await open(recent)
  const before = await state()
  const one = new Map(forms.map((item) => [item.form.op, item]))
  // These depend on a moment of the page. The server must protect them just the same.
  const shown = { csrf: forms[0]?.form.csrf ?? '', shown: old }
  const extra = [
    { op: 'coverage-cancel', id: '' },
    { op: 'coverage-check', id: '' },
    { op: 'coverage-link', id: limitOf(map.need()).id, file: 'x', title: 'x', accepted: '1' },
    { op: 'coverage-photo', id: screen?.id ?? '' },
  ]
  for (const fields of extra)
    if (!one.has(fields.op))
      one.set(fields.op, { form: { ...shown, ...fields }, query: 'view=coverage' })
  assert.deepEqual(
    [...one.keys()].toSorted(),
    [
      ...['add', 'ask', 'cancel', 'check', 'clear', 'confirm', 'decide', 'drop', 'later', 'link'],
      ...['open', 'photo', 'pick', 'refresh', 'request', 'start', 'update', 'watch'],
    ].map((name) => `coverage-${name}`),
  )
  for (const { form, query } of one.values()) {
    const { shown: _shown, ...without } = form
    for (const fields of [form, without, { ...form, shown: '' }]) {
      const answer = await send(panel, query, fields)
      assert.equal(answer.status, 200, form.op)
      assert.match(answer.html, stale, form.op)
    }
  }
  assert.equal(map.need().version, recent)
  assert.equal(calls, 0)
  assert.equal(map.update.running, false)
  assert.deepEqual(await state(), before, 'both records are the same')
})

test('the refused page comes back with the open version, and then it works', async (t) => {
  const { panel, open, state } = await twoVersions(t)
  const first = await tab(panel, 'view=coverage-selection')
  await open(recent)
  const refused = await send(panel, first.query, first.form('coverage-clear'))
  assert.equal(refused.url.searchParams.get('view'), 'coverage-selection')
  assert.match(refused.html, /recarregada na versão 2\.5\.0 &lt;beta&gt; &amp; &quot;rc&quot;/)
  const fresh = formsOf(refused.html).find(({ op }) => op === 'coverage-clear')
  assert.ok(fresh)
  assert.equal(fresh.shown, recent)
  assert.match((await send(panel, first.query, fresh)).html, /Seleção limpa/)
  const [before, now] = await state()
  assert.equal(before?.plan.length, 1, 'the other version keeps its selection')
  assert.equal(now?.plan.length, 0)
  await open(old)
  const again = await send(panel, first.query, first.form('coverage-request'))
  assert.match(again.html, /Pedido criado/, 'the first page is right again')
})

test('the first map refuses a second tab that still has no map', async (t) => {
  const panel = await coveragePanel(t)
  const first = await tab(panel, 'view=coverage-setup')
  const second = await tab(panel, 'view=coverage-setup')
  assert.equal(first.form('coverage-start').shown, '')
  const fields = { ...first.form('coverage-start'), picked: 'frontend' }
  assert.match((await send(panel, first.query, fields)).html, /Mapa da versão 2\.4\.0 pronto/)
  const late = { ...second.form('coverage-start'), version: '9.9', picked: 'frontend' }
  const refused = await send(panel, second.query, late)
  assert.match(refused.html, stale)
  assert.match(refused.html, /name="version"[^>]*value="9\.9"/, 'what was typed stays')
  assert.deepEqual(panel.map.versions, [old])
})

test('a refused confirmation keeps what the person wrote', async (t) => {
  const { panel, open } = await twoVersions(t)
  const { id } = questionOf(panel.map.need())
  const first = await tab(panel, `view=coverage-case&id=${id}`)
  await open(recent)
  const typed = { expected: 'Mostra <b>3</b> pedidos', source: 'Reunião "A"' }
  const fields = { ...first.form('coverage-confirm', id), ...typed }
  const refused = await send(panel, first.query, fields)
  assert.match(refused.html, stale)
  assert.match(refused.html, /<textarea[^>]*>Mostra &lt;b&gt;3&lt;\/b&gt; pedidos<\/textarea>/)
  assert.match(refused.html, /name="source"[^>]*value="Reunião &quot;A&quot;"/)
  const accepted = {
    ...formsOf(refused.html).find(({ op }) => op === 'coverage-confirm'),
    ...typed,
  }
  assert.match((await send(panel, first.query, accepted)).html, /Regra registrada/)
  // The open version already answered it, so the text is shown instead of the form.
  const late = await send(panel, first.query, fields)
  assert.match(late.html, /O que você escreveu não foi registrado/)
  assert.match(late.html, /Mostra &lt;b&gt;3&lt;\/b&gt; pedidos/)
})

test('operations sent together never cross from one version to the other', async (t) => {
  const { panel, state } = await twoVersions(t)
  const setup = await tab(panel, 'view=coverage-setup')
  const refresh = { ...setup.form('coverage-start'), op: 'coverage-refresh', id: '' }
  const [before] = await state()
  // The refresh reads the sources for a while, and the other tab opens a version meanwhile.
  const [updated, opened, cleared] = await Promise.all([
    send(panel, 'view=coverage-changes', refresh),
    send(panel, setup.query, setup.form('coverage-open', recent)),
    send(panel, 'view=coverage', { ...refresh, op: 'coverage-clear' }),
  ])
  const answers = [updated, opened, cleared].map(({ html }) => stale.test(html))
  const [first, second] = await state()
  const count = (map: CoverageMap | undefined) => map?.history.length
  assert.equal(answers[1], false, 'the version was opened')
  assert.equal(count(second), 1, 'the other version was not refreshed')
  assert.equal(second?.plan.length, 1)
  assert.equal(count(first), (count(before) ?? 0) + (answers[0] ? 0 : 1))
  assert.equal(first?.plan.length, answers[2] ? 1 : 0)
})

test('a picture never reaches another version, and its file is only sent for its own', async (t) => {
  let asked: () => void = () => undefined
  let answer: () => void = () => undefined
  const started = new Promise<void>((resolve) => {
    asked = resolve
  })
  const gate = new Promise<void>((resolve) => {
    answer = resolve
  })
  // The product answers only when the test lets it, with the version changing meanwhile.
  const product = createServer((_request, response) => {
    asked()
    void gate.then(() =>
      response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(nav),
    )
  })
  await new Promise<void>((resolve) => product.listen(0, '127.0.0.1', resolve))
  t.after(() => product.close())
  const address = product.address()
  assert.ok(address && typeof address === 'object')
  const panel = await coveragePanel(t, { base: `http://127.0.0.1:${address.port}` })
  const { map, post } = panel
  const finished = async () => {
    while (map.photos.running) await new Promise((done) => setTimeout(done, 20))
  }
  await post(startFields(old), 'view=coverage-setup')
  await started
  await post(startFields(recent), 'view=coverage-setup')
  answer()
  await finished()
  assert.deepEqual(map.need().photos, {}, 'the late picture was not of this version')
  await post({ op: 'coverage-open', id: old }, 'view=coverage-setup')

  const area = map.need().areas.find((item) => item.path === '/pedidos')
  assert.ok(area)
  const query = `view=coverage-area&id=${area.id}`
  await post({ op: 'coverage-photo', id: area.id }, query)
  await finished()
  const image = decoded(/<img src="([^"]+)"/.exec(await panel.get(query))?.[1] ?? '')
  assert.equal(new URLSearchParams(image).get('version'), old)
  const read = async (link: string) => {
    const response = await fetch(panel.url + link)
    await response.arrayBuffer()
    return [response.status, response.headers.get('content-type')]
  }
  assert.deepEqual(await read(image), [200, 'image/png'])
  assert.equal((await read(image.replace(/&version=[^&]*/, '')))[0], 404)
  await post({ op: 'coverage-open', id: recent }, 'view=coverage-setup')
  assert.equal((await read(image))[0], 404)
  const other = new URLSearchParams(image)
  other.set('version', recent)
  assert.equal(
    (await read(`?${other.toString()}`))[0],
    404,
    'the name of the version is not enough',
  )
})

test('the file of a request is only sent while its version is open', async (t) => {
  const { panel, open } = await twoVersions(t)
  await panel.post({ op: 'coverage-request', id: '' }, 'view=coverage-selection')
  const page = await panel.get('view=coverage-selection')
  const link = decoded(/href="(\?view=coverage-request[^"]*)"/.exec(page)?.[1] ?? '')
  assert.equal(new URLSearchParams(link).get('version'), old)
  const read = async (address: string) => {
    const response = await fetch(panel.url + address)
    return { status: response.status, text: await response.text() }
  }
  const sent = await read(link)
  assert.equal(sent.status, 200)
  assert.match(sent.text, /2\.4\.0/)
  assert.equal((await read(link.replace(/&version=[^&]*/, ''))).status, 404)
  await open(recent)
  const refused = await read(link)
  assert.equal(refused.status, 404)
  assert.match(refused.text, /não pertence ao mapa aberto agora/)
  await open(old)
  assert.equal((await read(link)).status, 200)
})

test('in the browser, the old tab is told, redrawn and never mixes two versions', async (t) => {
  const { panel, open, state } = await twoVersions(t)
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
  const page = await context.newPage()
  page.setDefaultTimeout(10_000)
  const visit = (query: string) => page.goto(`${panel.url}?${query}`)
  const status = page.getByRole('status')
  const before = await state()

  await visit('view=coverage-selection')
  await open(recent)
  await page.getByRole('button', { name: 'Limpar seleção' }).click()
  await status.filter({ hasText: 'Nada foi alterado' }).waitFor()
  await page.getByText(`Versão ${recent}`).first().waitFor()
  assert.deepEqual(await state(), before)

  await open(old)
  await visit('view=coverage-selection')
  await open(recent)
  await page.getByRole('button', { name: 'Criar pedido de automação' }).click()
  await page.getByText('Nada foi alterado').waitFor()
  assert.deepEqual(await state(), before)

  await open(old)
  await visit('view=coverage')
  await open(recent)
  const field = page.getByRole('searchbox')
  await field.pressSequentially('desconto')
  await status.filter({ hasText: 'Outra versão do mapa foi aberta' }).waitFor()
  assert.equal(await page.locator(`main [name=shown][value="${old}"]`).count(), 0)
  assert.equal(await field.inputValue(), 'desconto')
  assert.ok(await field.evaluate((input) => input === document.activeElement))
  assert.deepEqual(await state(), before)
})
