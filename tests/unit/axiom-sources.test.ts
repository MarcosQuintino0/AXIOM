import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'

import { type Sources, syncSources } from '../../src/modules/axiom/sources.js'

const gitlabToken = 'glpat-synthetic.token_value'
const zohoToken = 'zoho-synthetic-token'
const sha = 'a'.repeat(40)
const zoho = {
  enabled: true,
  teamId: '1',
  projectId: '2',
  sprintId: '3',
  tokenEnv: 'ZOHO_SPRINTS_ACCESS_TOKEN',
}

type Handler = (url: URL, init: RequestInit) => Response | Promise<Response>

function environment(t: TestContext, values: Record<string, string | undefined> = {}) {
  const next = { GITLAB_TOKEN: gitlabToken, ZOHO_SPRINTS_ACCESS_TOKEN: zohoToken, ...values }
  for (const [name, value] of Object.entries(next)) {
    const previous = process.env[name]
    t.after(() => {
      if (previous === undefined) delete process.env[name]
      else process.env[name] = previous
    })
    if (value === undefined) delete process.env[name]
    else process.env[name] = value
  }
}

function mockFetch(t: TestContext, handler: Handler) {
  return t.mock.method(globalThis, 'fetch', async (...args: Parameters<typeof fetch>) =>
    handler(new URL(String(args[0])), args[1] ?? {}),
  )
}

function sources(overrides: Partial<Sources> = {}): Sources {
  return { zoho, ids: [], projects: [], ...overrides }
}

function entry(project: string, overrides: Record<string, unknown> = {}) {
  return {
    id: 7,
    status: 'success',
    ref: 'main',
    sha,
    updated_at: '2026-12-22T10:00:00.000Z',
    web_url: `https://gitlab.com/${project}/-/pipelines/7`,
    ...overrides,
  }
}

function projectOf(url: URL) {
  return decodeURIComponent(url.pathname.split('/')[4] ?? '')
}

function ticketResponse(url: URL) {
  const itemId = /\/item\/(\d+)\//.exec(url.pathname)?.[1]
  const items = [{ itemId, itemName: `Chamado ${itemId}`, description: 'Sintético' }]
  return Response.json({ status: 'success', items })
}

function assertNoSecrets(result: unknown) {
  const output = JSON.stringify(result)
  for (const secret of [gitlabToken, zohoToken, 'private-body', 'private-error'])
    assert.equal(output.includes(secret), false, secret)
}

test('reads tickets and pipelines with read-only bounded requests', async (t) => {
  environment(t)
  const requests: { url: URL; init: RequestInit }[] = []
  mockFetch(t, (url, init) => {
    requests.push({ url, init })
    if (url.hostname !== 'gitlab.com') return ticketResponse(url)
    return Response.json([entry('Group/sub/suite', { ref: `topic/${gitlabToken}` })])
  })
  const result = await syncSources(sources({ ids: ['101', '101'], projects: ['Group/sub/suite'] }))
  assert.deepEqual(result.gaps, [])
  assert.deepEqual(
    result.tickets.map(({ id, title }) => [id, title]),
    [['101', 'Chamado 101']],
  )
  assert.deepEqual(result.pipelines, [
    {
      project: 'Group/sub/suite',
      id: 7,
      status: 'success',
      ref: 'topic/[REDACTED]',
      sha,
      updated: '2026-12-22T10:00:00.000Z',
    },
  ])
  const gitlab = requests.find(({ url }) => url.hostname === 'gitlab.com')
  assert.equal(
    gitlab?.url.href,
    'https://gitlab.com/api/v4/projects/Group%2Fsub%2Fsuite/pipelines?per_page=10',
  )
  assert.equal(gitlab?.init.method, 'GET')
  assert.equal(gitlab?.init.redirect, 'error')
  assert.ok(gitlab?.init.signal instanceof AbortSignal)
  assert.deepEqual(gitlab?.init.headers, { 'private-token': gitlabToken })
  assertNoSecrets(result)
})

test('missing or malformed GitLab token is an explicit gap without requests', async (t) => {
  for (const token of [undefined, 'bad token\n']) {
    await t.test(token === undefined ? 'missing' : 'malformed', async (child) => {
      environment(child, { GITLAB_TOKEN: token })
      const fetchMock = mockFetch(child, () => Response.json([]))
      const result = await syncSources(sources({ projects: ['group/suite'] }))
      assert.equal(fetchMock.mock.callCount(), 0)
      assert.deepEqual(result.pipelines, [])
      assert.equal(result.gaps.length, 1)
      assert.match(result.gaps[0] ?? '', /GITLAB_TOKEN ausente ou inválido/)
    })
  }
})

test('each GitLab failure becomes a safe gap and keeps the healthy project', async (t) => {
  environment(t)
  const project = 'group/broken'
  const json = (value: unknown) => () => Response.json(value)
  const status = (code: number) => () => new Response(null, { status: code })
  const fail = (error: Error) => () => Promise.reject(error)
  const invalidEntries = [
    null,
    entry(project, { id: '7' }),
    entry(project, { id: 0 }),
    entry('other/project'),
    entry(project, { web_url: undefined }),
    entry(project, { status: 'Private-Body' }),
    entry(project, { sha: 'private-body' }),
    entry(project, { ref: '' }),
    entry(project, { ref: 'a\nb' }),
    entry(project, { updated_at: 'yesterday' }),
    entry(project, { updated_at: '2026-99-99T00:00:00Z' }),
  ]
  const cases: [string, Handler, RegExp][] = [
    ['unauthorized', status(401), /acesso recusado \(HTTP 401\)/],
    ['forbidden', status(403), /acesso recusado \(HTTP 403\)/],
    ['not found', status(404), /HTTP 404/],
    ['rate limit', status(429), /HTTP 429/],
    ['server error', () => new Response('private-body', { status: 500 }), /erro HTTP 500/],
    ['redirect', status(302), /redirecionamento recusado/],
    ['network', fail(new TypeError('private-error')), /falha de rede/],
    ['timeout', fail(new DOMException('private-error', 'TimeoutError')), /tempo limite/],
    ['malformed JSON', () => new Response('private-body{'), /formato inválido/],
    ['missing body', () => new Response(null), /formato inválido/],
    ['oversized', () => new Response('x'.repeat(256 * 1024 + 1)), /maior que o limite/],
    ['not a list', json({ message: 'private-body' }), /não reconhecida/],
    ['too many entries', json(Array(11).fill(entry(project))), /não reconhecida/],
    ['empty list', json([]), /nenhum pipeline/],
    ...invalidEntries.map((value, index): [string, Handler, RegExp] => [
      `invalid entry ${index}`,
      json([value]),
      /não reconhecida/,
    ]),
  ]
  for (const [name, handler, expected] of cases) {
    await t.test(name, async (child) => {
      mockFetch(child, (url, init) =>
        projectOf(url) === project ? handler(url, init) : Response.json([entry('group/healthy')]),
      )
      const result = await syncSources(sources({ projects: [project, 'group/healthy'] }))
      assert.deepEqual(
        result.pipelines.map((pipeline) => pipeline.project),
        ['group/healthy'],
      )
      assert.equal(result.gaps.length, 1)
      assert.match(result.gaps[0] ?? '', /projeto group\/broken/)
      assert.match(result.gaps[0] ?? '', expected)
      assertNoSecrets(result)
    })
  }
})

test('invalid identities are never requested or echoed', async (t) => {
  environment(t)
  const fetchMock = mockFetch(t, () => Response.json([]))
  const projects = [
    'single',
    '../private-body',
    'group/..',
    'group//suite',
    'https://gitlab.com/group/suite',
    'group/suite?private-body',
    `group/${'a'.repeat(260)}`,
  ]
  const result = await syncSources(sources({ ids: ['private-body', '1/2'], projects }))
  assert.equal(fetchMock.mock.callCount(), 0)
  assert.equal(result.gaps.length, projects.length + 2)
  assertNoSecrets(result)
})

test('limits the number of tickets and projects and reports what was skipped', async (t) => {
  environment(t)
  const fetchMock = mockFetch(t, (url) =>
    url.hostname === 'gitlab.com' ? Response.json([entry(projectOf(url))]) : ticketResponse(url),
  )
  const ids = Array.from({ length: 22 }, (_, index) => String(index + 1))
  const projects = Array.from({ length: 13 }, (_, index) => `group/suite-${index}`)
  const result = await syncSources(sources({ ids, projects }))
  assert.equal(fetchMock.mock.callCount(), 32)
  assert.equal(result.tickets.length, 20)
  assert.equal(result.pipelines.length, 12)
  assert.deepEqual(result.gaps, [
    'Zoho: limite de 20 excedido; 2 item(ns) sem consulta.',
    'GitLab: limite de 12 excedido; 1 item(ns) sem consulta.',
  ])
})

test('a failed or mismatched ticket does not lose other sources', async (t) => {
  environment(t)
  mockFetch(t, (url) => {
    if (url.hostname === 'gitlab.com') return Response.json([entry('group/suite')])
    if (url.pathname.includes('/item/2/')) return new Response('private-body', { status: 500 })
    if (url.pathname.includes('/item/3/')) return Promise.reject(new Error('private-error'))
    if (url.pathname.includes('/item/4/'))
      return Response.json({ status: 'success', items: [{ itemId: '9', itemName: 'Outro' }] })
    return ticketResponse(url)
  })
  const result = await syncSources(
    sources({ ids: ['1', '2', '3', '4'], projects: ['group/suite'] }),
  )
  assert.deepEqual(
    result.tickets.map(({ id }) => id),
    ['1'],
  )
  assert.equal(result.pipelines.length, 1)
  assert.equal(result.gaps.length, 3)
  assert.match(result.gaps[0] ?? '', /chamado 2: o serviço recusou/)
  assert.match(result.gaps[1] ?? '', /chamado 3: falha de rede/)
  assert.match(result.gaps[2] ?? '', /chamado 4: resposta não reconhecida/)
  assertNoSecrets(result)
})

test('disabled, incomplete or unauthenticated Zoho is reported', async (t) => {
  environment(t, { ZOHO_SPRINTS_ACCESS_TOKEN: undefined })
  const fetchMock = mockFetch(t, () => Response.json({}))
  const gapFor = async (config: Sources['zoho']) =>
    (await syncSources(sources({ zoho: config, ids: ['1'] }))).gaps.join()
  assert.match(await gapFor({ enabled: false }), /integração desativada/)
  assert.match(await gapFor({ enabled: true }), /configuração incompleta/)
  assert.match(await gapFor(zoho), /token de acesso ausente/)
  assert.equal(fetchMock.mock.callCount(), 0)
})

test('nothing configured yields an empty result', async () => {
  assert.deepEqual(await syncSources(sources({ zoho: {} })), {
    tickets: [],
    pipelines: [],
    gaps: [],
  })
})
