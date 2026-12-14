import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { test, type TestContext } from 'node:test'

import { buildContext } from '../../src/context/index.js'
import { present } from '../support/fixtures.js'

async function fixture(t: TestContext) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'qa-context-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  return root
}

function git(root: string, ...args: string[]) {
  return execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', windowsHide: true }).trim()
}

async function repository(
  root: string,
  name: string,
  file: string,
  initial: string,
  updated: string,
) {
  const repo = path.join(root, name)
  await mkdir(repo)
  git(repo, 'init', '-q')
  git(repo, 'config', 'user.name', 'Test')
  git(repo, 'config', 'user.email', 'test@example.invalid')
  git(repo, 'config', 'core.autocrlf', 'false')
  const target = path.join(repo, file)
  await mkdir(path.dirname(target), { recursive: true })
  await writeFile(target, initial)
  git(repo, 'add', '--', '.')
  git(repo, 'commit', '-qm', 'base')
  const base = git(repo, 'rev-parse', 'HEAD')
  await writeFile(target, updated)
  await writeFile(path.join(repo, '.env'), 'ARBITRARY=secret-from-ignored-file')
  git(repo, 'add', '--', '.')
  git(repo, 'commit', '-qm', 'head')
  return { path: name, name, base, head: 'HEAD' }
}

test('ranks quoted lines, links local tests and invalidates cache for changed content', async (t) => {
  const root = await fixture(t)
  await mkdir(path.join(root, 'tests'))
  await writeFile(
    path.join(root, 'checkout.mjs'),
    [
      'const color = "blue";',
      '',
      '',
      '',
      '',
      '',
      'function checkoutRetry() { return "retry"; }',
      'password = "generic-test-password";',
    ].join('\n'),
  )
  await writeFile(
    path.join(root, 'tests', 'checkout.test.mjs'),
    'test("checkout retry", () => {});',
  )
  await writeFile(path.join(root, 'readme.md'), 'Overview of the application.')
  const mission = {
    prompt: 'checkout retry',
    mode: 'explore',
    documents: ['readme.md'],
    sources: ['checkout.mjs', 'tests/checkout.test.mjs'],
  }
  const opts = { root, mission, cacheDir: '.context' }
  const context = await buildContext(opts)
  const excerpt = present(context.excerpts?.[0])
  assert.equal(excerpt.source, 'checkout.mjs')
  assert.deepEqual([excerpt.startLine, excerpt.endLine], [7, 8])
  assert.match(excerpt.text, /checkoutRetry/)
  assert.doesNotMatch(JSON.stringify(context), /generic-test-password/)
  assert.deepEqual(context.testLinks, [
    { source: 'checkout.mjs', test: 'tests/checkout.test.mjs', reason: 'matching-file-stem' },
  ])
  assert.deepEqual(present(context.provenance).cache, { hits: 0, misses: 3 })
  assert.deepEqual(present((await buildContext(opts)).provenance).cache, { hits: 3, misses: 0 })
  await writeFile(path.join(root, 'readme.md'), 'The updated overview.')
  assert.deepEqual(present((await buildContext(opts)).provenance).cache, { hits: 2, misses: 1 })
  for (const cacheFile of await readdir(path.join(root, '.context'))) {
    assert.doesNotMatch(
      await readFile(path.join(root, '.context', cacheFile), 'utf8'),
      /generic-test-password/,
    )
  }
})

test('observes frontend/backend commits while excluding sensitive paths and invalid ref syntax', async (t) => {
  const root = await fixture(t)
  const frontend = await repository(
    root,
    'frontend',
    'src/checkout.tsx',
    'const page = "before";\n',
    'const page = "after";\n',
  )
  const backend = await repository(
    root,
    'backend',
    'src/checkout.mjs',
    'function respond() {}\n',
    'function respond() { retry(); }\nconst token = "raw-secret-value";\n',
  )
  const context = await buildContext({
    root,
    mission: {
      prompt: 'Validate checkout',
      mode: 'ticket',
      ticket: { id: 'QA-123' },
      repositories: [
        frontend,
        backend,
        { ...backend, head: '--output=out' },
        { ...backend, head: 'HEAD:path' },
      ],
    },
  })
  assert.deepEqual(
    present(context.changes).map(({ layer }) => layer),
    ['frontend', 'backend'],
    JSON.stringify(context.gaps),
  )
  assert.match(present(context.changes?.[0]).hunks[0]?.text ?? '', /\+const page = "after"/)
  assert.match(
    present(context.changes?.[1]).hunks[0]?.text ?? '',
    /\+function respond\(\) \{ retry\(\); \}/,
  )
  assert.doesNotMatch(JSON.stringify(context), /raw-secret-value|secret-from-ignored-file|\.env/)
  assert.ok(present(context.gaps).some(({ code }) => code === 'invalid-git-scope'))
  assert.ok(present(context.gaps).some(({ code }) => code === 'git-paths-omitted'))
  assert.ok(present(context.gaps).some(({ code }) => code === 'acceptance-criteria-missing'))
  assert.ok(present(context.risks).some(({ reason }) => reason === 'failure-path-changed'))
  assert.equal(present(context.provenance).repositories.length, 2)
})

test('omits traversal, symlinked directories, invalid sources and out-of-scope cache writes', async (t) => {
  const root = await fixture(t)
  const outside = await fixture(t)
  await writeFile(path.join(outside, 'outside.md'), 'content-outside-authorized-root')
  await symlink(outside, path.join(root, 'external'), 'junction')
  await writeFile(path.join(root, '.env'), 'confidential-environment')
  await writeFile(path.join(root, 'binary.txt'), Buffer.from([0, 255]))
  const context = await buildContext({
    root,
    cacheDir: outside,
    mission: {
      mode: 'explore',
      sources: [
        '../outside.md',
        path.join(outside, 'outside.md'),
        'external/outside.md',
        '.env',
        'binary.txt',
      ],
    },
  })
  assert.deepEqual(context.excerpts, [])
  assert.doesNotMatch(
    JSON.stringify(context),
    /content-outside-authorized-root|confidential-environment|\.env/,
  )
  assert.ok(present(context.gaps).some(({ code }) => code === 'cache-unavailable'))
  assert.deepEqual(await readdir(outside), ['outside.md'])
})

test('keeps the serialized character budget and returns a local context without working integrations', async (t) => {
  const root = await fixture(t)
  await writeFile(path.join(root, 'long.txt'), 'interface '.repeat(400))
  const mission = {
    mode: 'ticket',
    ticket: {
      title: 'Local ticket',
      description: 'local '.repeat(700),
      acceptanceCriteria: ['can log in'],
    },
    sources: ['long.txt'],
    repositories: [{ path: '.', base: 'HEAD', head: 'HEAD' }],
  }
  for (const limit of [2, 18, 200, 450, 800]) {
    const result = await buildContext({ root, mission, limit })
    assert.ok(JSON.stringify(result).length <= limit)
  }
  const result = await buildContext({ root, mission })
  assert.equal(present(result.ticket).title, 'Local ticket')
  assert.ok(present(result.gaps).some(({ code }) => code === 'git-unavailable'))
  assert.ok(present(result.gaps).every(({ code }) => !code.startsWith('zoho-')))
  await assert.rejects(buildContext({ root, mission, limit: 1 }), RangeError)
})

test('Zoho reads only the explicitly configured ticket and keeps local fallback on failure', async (t) => {
  const root = await fixture(t)
  const tokenName = 'ZOHO_TEST_CONTEXT_TOKEN'
  const fetchMock = t.mock.method(globalThis, 'fetch', async (url: URL, request: RequestInit) => {
    assert.equal(
      url.href,
      'https://sprintsapi.zoho.com/zsapi/team/10/projects/20/sprints/30/item/40/?action=details',
    )
    assert.equal(request.method, 'GET')
    assert.equal(request.redirect, 'error')
    assert.equal(
      new Headers(request.headers).get('authorization'),
      'Zoho-oauthtoken 1000.test-very-private-token',
    )
    return Response.json({
      status: 'success',
      items: [
        {
          itemId: '40',
          itemName: 'Remote ticket',
          description: 'The response includes 1000.test-very-private-token',
          UDF_TEXT1: 'Can pay\nReceives confirmation',
        },
      ],
    })
  })
  const opts = {
    root,
    mission: { mode: 'ticket', ticket: { id: 'BUG-40', title: 'Local title', zohoItemId: '40' } },
    zoho: {
      enabled: true,
      teamId: '10',
      projectId: '20',
      sprintId: '30',
      tokenEnv: tokenName,
      acceptanceField: 'UDF_TEXT1',
    },
  }
  process.env[tokenName] = '1000.test-very-private-token'
  t.after(() => {
    delete process.env[tokenName]
  })
  const context = await buildContext(opts)
  assert.equal(present(context.ticket).title, 'Local title')
  assert.deepEqual(present(context.ticket).acceptanceCriteria, ['Can pay', 'Receives confirmation'])
  const provenance = present(context.provenance?.ticket)
  assert.equal(provenance.system, 'zoho-sprints')
  assert.equal(provenance.itemId, '40')
  assert.doesNotMatch(JSON.stringify(context), /test-very-private-token/)
  const blocked = await buildContext({
    ...opts,
    zoho: { ...opts.zoho, host: 'sprintsapi.zoho.com.other.invalid' },
  })
  assert.equal(present(blocked.ticket).title, 'Local title')
  assert.ok(present(blocked.gaps).some(({ code }) => code === 'zoho-config-incomplete'))
  assert.equal(fetchMock.mock.callCount(), 1)
  fetchMock.mock.mockImplementation(async () => new Response('denied', { status: 403 }))
  const failed = await buildContext(opts)
  assert.equal(present(failed.ticket).title, 'Local title')
  assert.ok(present(failed.gaps).some(({ code }) => code === 'zoho-http-unavailable'))
})
