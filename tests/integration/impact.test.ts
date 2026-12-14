import { present } from '../support/fixtures.js'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { test, type TestContext } from 'node:test'
import { impact } from '../../src/context/impact.js'
import { withRun } from '../../src/core/store.js'

async function fixture(t: TestContext) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'qa-impact-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  return root
}

async function write(root: string, source: string, content: string | Uint8Array) {
  const file = path.join(root, source)
  await mkdir(path.dirname(file), { recursive: true })
  await writeFile(file, content)
}

function git(root: string, ...args: string[]) {
  return execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', windowsHide: true }).trim()
}

async function repository(
  root: string,
  name: string,
  before: Record<string, string>,
  after: Record<string, string | null>,
) {
  const directory = path.join(root, name)
  await mkdir(directory, { recursive: true })
  git(directory, 'init', '-q')
  git(directory, 'config', 'user.name', 'QA Test')
  git(directory, 'config', 'user.email', 'test@example.invalid')
  git(directory, 'config', 'core.autocrlf', 'false')
  for (const [source, content] of Object.entries(before)) await write(directory, source, content)
  git(directory, 'add', '--', '.')
  git(directory, 'commit', '-qm', 'base')
  const base = git(directory, 'rev-parse', 'HEAD')
  for (const [source, content] of Object.entries(after)) {
    if (content === null) await rm(path.join(directory, source))
    else await write(directory, source, content)
  }
  git(directory, 'add', '-A')
  git(directory, 'commit', '--allow-empty', '-qm', 'head')
  return { path: name, name, base, head: 'HEAD' }
}

test('traces a real Git migration and API change to Python, TypeScript, docs and a test across repositories', async (t) => {
  const root = await fixture(t)
  const backend = await repository(
    root,
    'backend',
    {
      'src/routes.py':
        'from .store import read_invoice\n\n@router.patch("/v1/invoices/{id}")\ndef update_invoice(id):\n    return read_invoice(id)\n',
      'src/store.py':
        'def read_invoice(id):\n    return query("SELECT total FROM billing.invoices WHERE id = ?", id)\n',
      'migrations/001.sql': 'CREATE TABLE billing.invoices (id INT, total INT);\n',
    },
    {
      'src/routes.py':
        'from .store import read_invoice\n\n@router.put("/v1/invoices/{id}")\ndef replace_invoice(id):\n    if not authorize("invoice.write"):\n        return 403\n    return read_invoice(id)\n',
      'migrations/001.sql': 'CREATE TABLE billing.invoices (id INT, total DECIMAL(10,2));\n',
    },
  )
  const frontend = await repository(
    root,
    'frontend',
    {
      'src/billing.ts':
        'export const replace = (id) => fetch(`/v1/invoices/${id}`, { method: "PUT" });\n',
      'src/views/Details.ts':
        'import {replace} from "../billing.js";\nexport const save = (id) => replace(id);\n',
      'tests/details.test.ts':
        'import {save} from "../../src/views/Details";\ntest("returns the saved invoice", () => save(1));\n',
      'src/wrong-method.ts': 'export const read = () => fetch("/v1/invoices/{id}");\n',
    },
    {
      'src/label.ts': 'export const label = () => "Invoice";\n',
    },
  )
  await write(
    root,
    'contracts/billing.yaml',
    [
      'openapi: 3.0.3',
      'paths:',
      '  /v1/invoices/{invoiceId}:',
      '    put:',
      '      responses: {}',
    ].join('\n'),
  )
  const mission = {
    mode: 'ticket',
    ticket: { title: 'Alterar fatura' },
    repositories: [frontend, backend],
    sources: [
      'backend/src/store.py',
      'frontend/src/billing.ts',
      'frontend/src/views/Details.ts',
      'frontend/tests/details.test.ts',
      'frontend/src/wrong-method.ts',
    ],
    documents: ['contracts/billing.yaml'],
  }
  await write(root, 'mission.json', JSON.stringify(mission))
  const result = await withRun(root, 'impact', (context) => impact(context, 'invoice'))
  const node = (label: string) => result.nodes.find((entry) => entry.label === label)
  const routeChange = result.changes.find(({ source }) => source === 'backend/src/routes.py')
  const migration = result.changes.find(({ source }) => source === 'backend/migrations/001.sql')
  assert.equal(result.schema, 1)
  assert.equal(result.provenance.repositories.length, 2)
  assert.equal(present(routeChange).commits.base, backend.base)
  assert.ok(present(routeChange).symbols.includes(present(node('replace_invoice')).id))
  assert.ok(present(routeChange).symbols.includes(present(node('update_invoice')).id))
  assert.ok(
    result.edges.some(
      ({ to, confidence, evidence }) =>
        to === present(node('PUT /v1/invoices/{}')).id &&
        confidence === 'observed' &&
        evidence.some(
          ({ source, line, version }) =>
            source === present(routeChange).source && line === 3 && version === 'head',
        ),
    ),
  )
  assert.ok(
    result.edges.some(
      ({ to, evidence }) =>
        to === present(node('PATCH /v1/invoices/{}')).id &&
        evidence.some(({ version }) => version === 'base'),
    ),
  )
  assert.ok(
    result.impactPaths.some(
      ({ change, target, edges }) =>
        change === present(routeChange).id &&
        target === present(node('contracts/billing.yaml')).id &&
        edges.length === 2,
    ),
  )
  const deepest = result.impactPaths.find(
    ({ change, target }) =>
      change === present(migration).id &&
      target === present(node('frontend/tests/details.test.ts')).id,
  )
  assert.deepEqual(
    present(deepest).edges.map((id) => present(result.edges.find((edge) => edge.id === id)).kind),
    [
      'declares-table',
      'table-read-by',
      'imported-by',
      'declares-endpoint',
      'endpoint-consumed-by',
      'imported-by',
      'tested-by',
    ],
  )
  assert.equal(present(deepest).confidence, 'inferred')
  assert.equal(present(deepest).coverage, 'unknown')
  assert.ok(
    !result.impactPaths.some(
      ({ target }) => target === present(node('frontend/src/wrong-method.ts')).id,
    ),
  )
  assert.equal(result.coverage.status, 'unknown')
  assert.ok(
    present(routeChange).coverage.tests.includes(
      present(node('frontend/tests/details.test.ts')).id,
    ),
  )
  assert.ok(
    result.risks.some(
      ({ reason, priority, evidence }) =>
        reason === 'authorization-changed' &&
        priority === 'high' &&
        present(evidence[0]).line === 5,
    ),
  )
  assert.ok(
    result.risks.some(
      ({ reason, priority }) => reason === 'data-contract-changed' && priority === 'high',
    ),
  )
  assert.equal(present(result.risks[0]).priority, 'high')
})

test('operates locally, rejects paths, symlinks and ref expressions, and omits unlisted worktree files', async (t) => {
  const root = await fixture(t)
  const outside = await fixture(t)
  const repo = await repository(
    root,
    'server',
    {
      'handler.go': 'package app\nfunc setup() {}\n',
      'private.key': 'base-key-value\n',
    },
    {
      'handler.go':
        'package app\nfunc setup() { http.HandleFunc("GET /health", handle) }\nvar token = "secret-key-value"\n',
      'private.key': 'head-key-value\n',
    },
  )
  await write(outside, 'outside.js', 'fetch("/health"); // outside-sentinel\n')
  await symlink(outside, path.join(root, 'linked'), 'junction')
  await write(root, 'server/unlisted.js', 'fetch("/health"); // unlisted-sentinel\n')
  await write(root, 'server/invalid.txt', Buffer.from([0, 255]))
  const fetchMock = t.mock.method(globalThis, 'fetch', async () => {
    throw Error('unexpected network access')
  })
  const result = await impact({
    root,
    mission: {
      mode: 'ticket',
      ticket: { zohoItemId: '777' },
      repositories: [
        { ...repo, path: '..' },
        { ...repo, path: '.', head: 'HEAD:handler.go' },
        repo,
      ],
      sources: ['../outside.js', 'linked/outside.js', 'server/private.key', 'server/invalid.txt'],
    },
  })
  assert.equal(fetchMock.mock.callCount(), 0)
  assert.deepEqual(
    result.changes.map(({ source }) => source),
    ['server/handler.go'],
  )
  assert.ok(result.nodes.some(({ label }) => label === 'GET /health'))
  assert.ok(result.gaps.some(({ code }) => code === 'git-paths-omitted'))
  assert.ok(result.gaps.some(({ code }) => code === 'invalid-git-scope'))
  assert.ok(result.gaps.some(({ code }) => code === 'source-path-omitted'))
  assert.ok(
    result.gaps.some(
      ({ code, source }) => code === 'source-unavailable' && source === 'linked/outside.js',
    ),
  )
  assert.ok(result.gaps.some(({ code }) => code === 'existing-tests-unseen'))
  assert.doesNotMatch(
    JSON.stringify(result),
    /secret-key-value|base-key-value|head-key-value|outside-sentinel|unlisted/,
  )
})

test('preserves deleted lines and distinguishes explicitly authorized checkout text from a commit', async (t) => {
  const root = await fixture(t)
  const repo = await repository(
    root,
    '.',
    {
      'legacy.mjs': 'router.get("/archived", handler);\n',
      'client.mjs': 'fetch("/archived");\n',
    },
    {
      'legacy.mjs': null,
    },
  )
  await write(root, 'client.mjs', 'fetch("/archived");\nfetch("/local-only");\n')
  const result = await impact({
    root,
    mission: {
      mode: 'explore',
      repositories: [repo],
      sources: ['client.mjs'],
    },
  })
  assert.deepEqual(
    result.changes.map(({ source, status, lineCounts }) => [source, status, lineCounts]),
    [['legacy.mjs', 'D', { addedObserved: 0, removedObserved: 1 }]],
  )
  assert.ok(
    result.changes.every(({ evidence }) => evidence.every(({ version }) => version === 'base')),
  )
  const local = result.nodes.find(({ label }) => label === 'GET /local-only')
  assert.ok(
    present(result.edges.find(({ from }) => from === present(local).id)).evidence.every(
      ({ version }) => version === 'workspace',
    ),
  )
  assert.ok(result.provenance.files.every(({ version }) => version === 'workspace'))
  const empty = await impact({
    root,
    mission: {
      mode: 'explore',
      repositories: [{ ...repo, base: 'HEAD' }, repo],
    },
  })
  assert.deepEqual(empty.changes, [])
  assert.ok(empty.gaps.some(({ code }) => code === 'git-no-visible-changes'))
  assert.ok(empty.gaps.some(({ code }) => code === 'duplicate-repository-scope'))
})

test('recognizes contiguous multiline literals and reports clipped diff lines', async (t) => {
  const root = await fixture(t)
  const repo = await repository(
    root,
    '.',
    {
      'api.mjs': 'router.put(\n  "/v1/previous",\n  handler\n);\n',
    },
    {
      'api.mjs': 'router.put(\n  "/v1/current",\n  handler\n);\n',
      'long.mjs': Array.from({ length: 24 }, (_, index) => `const value${index} = ${index};`).join(
        '\n',
      ),
    },
  )
  await write(
    root,
    'client.mjs',
    [
      'export const send = () => fetch(',
      '  "/v1/current",',
      '  { method: "PUT" }',
      ');',
      '// fetch("/v1/comment");',
    ].join('\n'),
  )
  await write(root, 'page.mjs', 'import {\n  send,\n} from "./client.mjs";\n')
  const result = await impact({
    root,
    mission: {
      mode: 'explore',
      repositories: [repo],
      sources: ['client.mjs', 'page.mjs'],
    },
  })
  const current = result.nodes.find(({ label }) => label === 'PUT /v1/current')
  const route = result.edges.find(({ to }) => to === present(current).id)
  assert.deepEqual(
    present(route).evidence.map(({ line, startLine, endLine }) => [line, startLine, endLine]),
    [[2, 1, 4]],
  )
  const page = result.nodes.find(({ label }) => label === 'page.mjs')
  assert.ok(
    result.impactPaths.some(
      ({ target, edges }) => target === present(page).id && edges.length === 3,
    ),
  )
  assert.ok(result.nodes.every(({ label }) => label !== 'GET /v1/comment'))
  assert.ok(
    result.gaps.some(({ code, source }) => code === 'git-hunk-line-limit' && source === 'long.mjs'),
  )
  assert.equal(
    present(result.changes.find(({ source }) => source === 'long.mjs')).lineCounts.addedObserved,
    18,
  )
})
