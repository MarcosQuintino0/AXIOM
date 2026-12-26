import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'

import { startPanel } from '../../src/cli/axiom.js'
import { loadProfile } from '../../src/modules/axiom/config.js'
import { laboratory } from '../../src/modules/axiom/lab.js'
import { serve } from '../../src/modules/axiom/server.js'
import { Workspace } from '../../src/modules/axiom/workspace.js'

function temp(context: TestContext) {
  const folder = mkdtempSync(join(tmpdir(), 'axiom-'))
  context.after(() => rmSync(folder, { recursive: true, force: true }))
  return folder
}
async function fixture(context: TestContext) {
  const folder = mkdtempSync(join(tmpdir(), 'axiom-test-'))
  const sample = await laboratory()
  const options = {
    folder,
    demo: true,
    allowAssistant: true,
    delay: 6,
    advisor: async () => '<script>injection</script>\nParecer: Aprovado\nTeste de sugestão',
  }
  const space = new Workspace(sample.profile, options)
  const server = await serve(space)
  context.after(async () => {
    await server.close()
    sample.close()
    rmSync(folder, { recursive: true, force: true })
  })
  const read = async (view: string) => (await fetch(server.url + '?view=' + view)).text()
  const home = await read('home')
  const csrf = home.match(/name="csrf" value="([^"]+)"/)?.[1]
  assert.ok(csrf)
  const post = (op: string, id = '', client = 'local', note = '') =>
    fetch(server.url, {
      method: 'POST',
      redirect: 'manual',
      headers: { origin: new URL(server.url).origin },
      body: new URLSearchParams({ csrf, op, id, client, note, snapshot: space.updated }),
    })
  return { server, space, read, post, home, options }
}
async function finish(space: Workspace) {
  for (let attempt = 0; space.active && attempt < 250; attempt++) await wait(10)
  assert.equal(space.active, undefined)
}
test('dashboard routes, controlled live flow, export, local note and scoped history', async (context) => {
  const { space, read, post, home, options } = await fixture(context)
  assert.match(home, /aria-label="Chamados"[\s\S]*Últimos 30 dias/)
  for (const view of [
    'activities',
    'agents',
    'reports',
    'investigations',
    'suites',
    'repos',
    'connections',
    'runs',
    'runs&project=demo%2Fapi',
    'ticket&id=1842',
    'flow',
    'ticket',
  ])
    assert.match(await read(view), /AXIOM/)
  assert.equal((await post('sync')).status, 303)
  assert.equal((await post('start', '404')).status, 409)
  assert.equal((await post('start', '1842', 'other')).status, 409)
  const start = await post('start', '1842', 'claude')
  const id = new URL(start.headers.get('location') ?? '', 'http://localhost').searchParams.get('id')
  assert.ok(id)
  const page = 'flow&id=' + id
  assert.equal((await post('pause', id)).status, 303)
  assert.match(await read(page), /Retomar/)
  assert.match(await read('ticket&id=1842'), /Acompanhar execução/)
  assert.equal((await post('start', '1843')).status, 409)
  assert.equal((await post('cancel', 'other')).status, 409)
  assert.equal((await post('resume', id)).status, 303)
  await finish(space)
  const result = await read(page)
  assert.match(result, /Parecer: Reprovado/)
  assert.match(result, /Observado: 140 \| Esperado: 150/)
  assert.match(result, /Observado: 128 \| Esperado: 160/)
  assert.doesNotMatch(result, /<script>injection/)
  assert.doesNotMatch(result, /<textarea[^>]*>[\s\S]*injection[\s\S]*<\/textarea>/)
  assert.doesNotMatch(result, /class="verdict">Parecer: Aprovado/)
  assert.match(result, /class="verdict">Parecer: Reprovado/)
  assert.match(await read(page + '&step=1'), /Sugestão de IA · &lt;script&gt;/)
  assert.match(await read(page + '&step=4'), /Repetição: 140/)
  assert.equal((await post('pause', id)).status, 409)
  assert.equal((await post('note', id, 'local', ' ')).status, 409)
  assert.equal((await post('note', id, 'local', 'Conferir <texto>')).status, 303)
  assert.match(await read(page), /Conferir &lt;texto&gt;/)
  assert.match(await read('download&id=' + id), /Conferir <texto>/)
  for (const view of [
    'agents',
    'investigations',
    'activities',
    'reports',
    'home',
    'ticket&id=1842',
  ])
    assert.match(await read(view), /cálculo de desconto/)
  const copy = new Workspace(space.profile, options)
  assert.equal(copy.journal.read(id)?.stages.length, 8)
  assert.equal(copy.journal.read(id)?.state, 'failed')
  assert.match(
    copy.journal.read(id)?.stages[7]?.lines.at(-1) ?? '',
    /injection[\s\S]*Parecer: Aprovado/,
  )
  await copy.close()
  const other = new Workspace({ ...space.profile, product: 'Another product' }, options)
  assert.equal(other.journal.read(id), undefined)
  await other.close()
})
test('cancellation, absent version, healthy checks and safe error states', async (context) => {
  const { space, read, post, server } = await fixture(context)
  const id = space.launch('1842', 'local')
  assert.ok(id)
  assert.equal((await post('cancel', id)).status, 303)
  await finish(space)
  assert.equal(space.journal.read(id)?.state, 'cancelled')
  const passed = space.launch('1843', 'codex')
  await finish(space)
  assert.match(await read('flow&id=' + passed), /Parecer: Aprovado/)
  const ticket = space.snapshot.tickets.find((entry) => entry.id === '1843')
  const scope = space.profile.scopes.find((entry) => entry.id === '1843')
  assert.ok(ticket && scope)
  const queue = () => read('activities&show=all')
  assert.match(await queue(), />Aprovado</)
  scope.version = 'lab-2'
  assert.doesNotMatch(await queue(), />Aprovado</)
  scope.version = 'lab-1'
  ticket.acceptanceCriteria.push('New criterion')
  assert.doesNotMatch(await queue(), />Aprovado</)
  ticket.acceptanceCriteria.pop()
  scope.probes = []
  assert.doesNotMatch(await queue(), />Aprovado</)
  assert.match(await read('reports'), />Aprovado</)
  assert.ok((await read('ticket&id=1842')).includes(space.profile.base))
  assert.match(await read('ticket&id=1842'), /Resumo do procedimento/)
  const blocked = space.launch('1844', 'local')
  await finish(space)
  assert.match(await read('flow&id=' + blocked), /Parecer: Inconclusivo/)
  assert.match(await read('flow&id=' + blocked + '&step=4'), /Aguardando versão/)
  space.options.advisor = async () => {
    throw new Error('secret')
  }
  const error = space.launch('1842', 'codex')
  await finish(space)
  const page = await read('flow&id=' + error)
  assert.doesNotMatch(page, /secret/)
  assert.match(page, /Não foi possível/)
  space.options.allowAssistant = false
  assert.equal(space.launch('1842', 'claude'), undefined)
  assert.match(await read('ticket&id=1842'), /IA desativada/)
  for (const [url, status] of [
    ['missing', 404],
    ['?view=download', 404],
  ] as const)
    assert.equal((await fetch(server.url + url)).status, status)
  for (const origin of ['https://invalid.example', new URL(server.url).origin]) {
    assert.equal(
      (await fetch(server.url, { method: 'POST', headers: { origin }, body: 'op=start' })).status,
      403,
    )
  }
  assert.equal(
    (
      await fetch(server.url, {
        method: 'POST',
        headers: { origin: new URL(server.url).origin },
        body: 'x'.repeat(35000),
      })
    ).status,
    400,
  )
})
test('read-only profiles do not fall back to fixtures on connector gaps', async (context) => {
  const folder = temp(context)
  const path = join(folder, 'profile.json')
  const check = { name: 'example', path: '/total', field: 'total', expected: '50' }
  const item = { id: '123', version: 'v1', changes: ['total'], coverage: [], probes: [check] }
  const profile = {
    product: 'Synthetic',
    zoho: { host: 'invalid' },
    projects: ['https://demo:secret-marker@invalid'],
    base: 'http://127.0.0.1:1',
    items: [item],
  }
  for (const value of [
    null,
    { ...profile, items: [{}] },
    { ...profile, product: 1 },
    { ...profile, items: [] },
    { ...profile, items: [{ ...item, id: 'abc' }] },
    { ...profile, projects: {} },
    { ...profile, items: [{ ...item, probes: [null] }] },
    { ...profile, items: [{ ...item, probes: [check, check] }] },
  ]) {
    writeFileSync(path, JSON.stringify(value))
    assert.throws(() => loadProfile(path))
  }
  writeFileSync(path, JSON.stringify(profile))
  const panel = await startPanel({ AXIOM_HOME: folder, AXIOM_PROFILE: path })
  try {
    const html = await (await fetch(panel.url)).text()
    assert.match(html, /Fontes indisponíveis/)
    assert.doesNotMatch(html, /1842|secret-marker/)
    assert.match(await (await fetch(panel.url + '?view=activities')).text(), /Nenhum chamado/)
  } finally {
    await panel.close()
  }
  const local = await startPanel({ AXIOM_HOME: folder })
  try {
    assert.match(await (await fetch(local.url)).text(), /<span class="env">Demonstração</)
  } finally {
    await local.close()
  }
  await assert.rejects(startPanel({ AXIOM_HOME: folder, AXIOM_PORT: '-1' }))
})
test('panel serves only its own fonts and icon, under a same-origin policy', async (context) => {
  const { server } = await fixture(context)
  const get = (path: string, init?: RequestInit) => fetch(new URL(path, server.url), init)
  const policy = (await get('/')).headers.get('content-security-policy') ?? ''
  assert.match(policy, /default-src 'none'.*font-src 'self'; img-src 'self'$/)
  for (const font of ['hanken-grotesk', 'jetbrains-mono']) {
    const response = await get('/fonts/' + font + '.woff2')
    assert.equal(response.headers.get('content-type'), 'font/woff2')
    assert.match(response.headers.get('cache-control') ?? '', /immutable/)
    const bytes = Buffer.from(await response.arrayBuffer())
    assert.equal(bytes.subarray(0, 4).toString(), 'wOF2')
  }
  const icon = await get('/favicon.svg')
  assert.match(icon.headers.get('content-type') ?? '', /^image\/svg\+xml/)
  assert.match(await icon.text(), /^<svg /)
  for (const path of [
    '/fonts/../x',
    '/fonts/%2e%2e/server.ts',
    '/fonts/hanken-grotesk-OFL.txt',
    '/fonts/',
    '/server.ts',
    '//evil.invalid/favicon.svg',
  ])
    assert.equal((await get(server.url + path.slice(1))).status, 404, path)
  const origin = new URL(server.url).origin
  const post = await get('/favicon.svg', { method: 'POST', headers: { origin } })
  assert.equal(post.status, 404)
})
