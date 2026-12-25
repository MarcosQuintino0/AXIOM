import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'

import { startPanel } from '../../src/cli/axiom.js'
import { Center } from '../../src/modules/axiom/center.js'
import type { Command } from '../../src/modules/axiom/command.js'
import { GitHub } from '../../src/modules/axiom/github.js'
import { laboratory } from '../../src/modules/axiom/lab.js'
import { serve } from '../../src/modules/axiom/server.js'
import { Workspace } from '../../src/modules/axiom/workspace.js'

// GitHub is injected: every repository has one synthetic run and nothing leaves the computer.
const command: Command = async (_, args) => {
  const project = /^repos\/([^/]+\/[^/]+)\//.exec(String(args.at(-1)))?.[1] ?? ''
  const run = {
    id: project.length,
    run_number: 1,
    head_sha: 'a'.repeat(40),
    head_branch: 'main',
    updated_at: '2026-12-23T10:00:00Z',
    run_started_at: '2026-12-23T09:00:00Z',
    status: 'completed',
    conclusion: 'success',
  }
  const stdout = Buffer.from(JSON.stringify({ workflow_runs: [run], jobs: [], artifacts: [] }))
  return { code: 0, stdout, stderr: '' }
}

/** A fake Playwright in a temporary clone. It records each round and writes a passing report. */
function testClone(folder: string) {
  const clone = join(folder, 'clone')
  const cli = join(clone, 'node_modules', '@playwright', 'test')
  mkdirSync(cli, { recursive: true })
  const rounds = join(folder, 'rounds.log')
  writeFileSync(
    join(cli, 'cli.js'),
    `const fs = require('fs')
const plan = process.env.AXIOM_PLAN_FILE
if (plan) {
  fs.writeFileSync(plan, JSON.stringify([{ name: 'soma', base: process.env.BASE_URL }]))
  process.exit()
}
fs.appendFileSync(${JSON.stringify(rounds)}, 'round\\n')
fs.writeFileSync(process.env.PLAYWRIGHT_JUNIT_OUTPUT_FILE, '<testsuites><testcase name="soma" time="1"/></testsuites>')`,
  )
  const count = () => (existsSync(rounds) ? readFileSync(rounds, 'utf8').split('\n').length - 1 : 0)
  return { clone, count }
}

async function fixture(context: TestContext) {
  const folder = mkdtempSync(join(tmpdir(), 'axiom-panel-'))
  const sample = await laboratory()
  const product = createServer((_, response) => response.end('ok'))
  await new Promise<void>((resolve) => product.listen(0, '127.0.0.1', resolve))
  const address = product.address()
  assert.ok(address && typeof address === 'object')
  const center = new Center(
    new Workspace(sample.profile, {
      folder,
      demo: true,
      allowAssistant: false,
      delay: 5,
      github: new GitHub(command),
    }),
  )
  const server = await serve(center)
  context.after(async () => {
    await server.close()
    sample.close()
    product.close()
    rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  })
  const response = await fetch(server.url)
  // The same per-process key signs the forms and the script.
  const csrf = /'nonce-([^']+)'/.exec(response.headers.get('content-security-policy') ?? '')?.[1]
  assert.ok(csrf)
  // A line-break hint inside a repository name is not part of the name.
  const get = async (path: string) =>
    (await (await fetch(server.url + path)).text()).replaceAll('<wbr>', '')
  const post = (
    path: string,
    fields: Record<string, string> | [string, string][],
    headers: Record<string, string> = {},
  ) => {
    const body = new URLSearchParams(fields)
    if (!body.has('csrf')) body.set('csrf', csrf)
    return fetch(server.url + path, {
      method: 'POST',
      redirect: 'manual',
      headers: { origin: new URL(server.url).origin, ...headers },
      body,
    })
  }
  const go = async (path: string, fields: Parameters<typeof post>[1]) => {
    const answer = await post(path, fields)
    assert.equal(answer.status, 303, JSON.stringify(fields))
    return answer.headers.get('location') ?? ''
  }
  const add = (name: string, base = '') => go('', { op: 'product-add', name, base })
  const base = 'http://127.0.0.1:' + address.port
  return { folder, center, server, get, post, go, add, base }
}
type Panel = Awaited<ReturnType<typeof fixture>>

const connect = (name: string, folder = '') => ({
  op: 'repo-connect',
  name,
  host: 'github',
  role: 'tests',
  folder,
})

/** Create a ticket in product "a" and start its run. */
async function launch(panel: Panel, ticket: [string, string][]) {
  const { center, go } = panel
  const location = await go('p/a/', [['op', 'arrive'], ...ticket])
  assert.equal(location, '/p/a/?view=ticket&id=SIM-1')
  const space = center.space('a')
  assert.ok(space)
  const started = await go('p/a/', {
    op: 'start',
    id: 'SIM-1',
    client: 'local',
    snapshot: space.updated,
  })
  const id = new URL(started, 'http://localhost').searchParams.get('id')
  assert.ok(id)
  return { space, id }
}
async function until(condition: () => boolean) {
  for (let turn = 0; !condition() && turn < 500; turn++) await wait(10)
  assert.ok(condition())
}

test('a new product gets its own address and keeps its data to itself', async (context) => {
  const panel = await fixture(context)
  const { get, go, add, center } = panel
  assert.equal(await add('A'), '/p/a/?view=repos')
  assert.equal(await add('B'), '/p/b/?view=repos')
  await go('p/a/', connect('https://github.com/owner/only-a.git'))
  await go('p/b/', connect('owner/only-b-repo'))
  assert.match(await get('p/a/?view=repos'), /owner\/only-a/)
  assert.doesNotMatch(await get('p/a/?view=runs'), /only-b/)
  assert.doesNotMatch(await get('p/b/?view=runs'), /only-a/)
  assert.deepEqual(
    center.space('b')?.snapshot.pipelines.map((run) => run.project),
    ['owner/only-b-repo'],
  )
  const { space, id } = await launch(panel, [['title', 'Segredo do produto A']])
  await until(() => !space.active)
  assert.match(await get('p/a/?view=flow&id=' + id), /Segredo do produto A/)
  for (const view of ['flow&id=' + id, 'activities', 'reports', 'ticket&id=SIM-1'])
    assert.doesNotMatch(await get('p/b/?view=' + view), /Segredo do produto A/, view)
  assert.equal(center.space('b')?.journal.read(id), undefined)
  assert.equal((await fetch(panel.server.url + 'p/b/?view=download&id=' + id)).status, 404)
})

test('a repository of one product is refused in another, keeping what was typed', async (context) => {
  const { server, get, post, go, add, center } = await fixture(context)
  await add('A')
  await add('B')
  await go('p/a/', connect('owner/shared'))
  const referer = server.url + 'p/b/?view=repos'
  const refused = await post('p/b/', connect('Owner/Shared'), { referer })
  const location = refused.headers.get('location') ?? ''
  assert.match(location, /^\/p\/b\/\?view=repos&notice=/)
  const notice = new URL(location, server.url).searchParams.get('notice')
  assert.equal(center.notice(notice)?.values.get('name'), 'Owner/Shared')
  assert.equal(center.registry.find('b')?.repositories.length, 0)
  const page = await get(location.slice(1))
  assert.match(page, /já pertence ao produto A/)
  assert.match(page, /value="Owner\/Shared"/, 'the form shows what was typed')
})

test('sync returns to the same page, and csrf and origin are checked under /p/', async (context) => {
  const { server, post, add } = await fixture(context)
  await add('A')
  const referer = server.url + 'p/a/?view=runs&project=owner%2Fx&notice=old'
  const synced = await post('p/a/', { op: 'sync' }, { referer })
  assert.equal(synced.status, 303)
  assert.equal(synced.headers.get('location'), '/p/a/?view=runs&project=owner%2Fx')
  const elsewhere = await post('p/a/', { op: 'sync' }, { referer: server.url + '?view=runs' })
  assert.equal(elsewhere.headers.get('location'), '/p/a/?view=activities')
  assert.equal((await post('p/a/', { op: 'sync', csrf: 'wrong' })).status, 403)
  const foreign = await post('p/a/', { op: 'sync' }, { origin: 'https://invalid.example' })
  assert.equal(foreign.status, 403)
  assert.equal((await post('p/none/', { op: 'sync' })).status, 404)
  assert.equal((await fetch(server.url + 'p/a')).status, 404)
})

test('a simulated ticket waits for approval before anything runs', async (context) => {
  const panel = await fixture(context)
  const { folder, get, go, add, base } = panel
  const { clone, count } = testClone(folder)
  await add('A', base)
  await go('p/a/', connect('owner/tests', clone))
  const { space, id } = await launch(panel, [
    ['title', 'Somar valores'],
    ['criteria', 'A soma confere.'],
    ['version', 'v1'],
    ['test', 'soma'],
  ])
  await until(() => space.status(id, '') === 'waiting')
  await wait(100)
  assert.equal(space.status(id, ''), 'waiting')
  assert.equal(count(), 0, 'nothing runs before approve')
  await go('p/a/', { op: 'approve', id })
  await until(() => !space.active)
  assert.equal(count(), 2)
  assert.equal(space.journal.read(id)?.state, 'passed')
  assert.match(await get('p/a/?view=flow&id=' + id), /Aprovado/)
})

test('a ticket without chosen tests does not run the whole suite', async (context) => {
  const panel = await fixture(context)
  const { folder, go, add, base } = panel
  const { clone, count } = testClone(folder)
  await add('A', base)
  await go('p/a/', connect('owner/tests', clone))
  const { space } = await launch(panel, [
    ['title', 'Sem testes'],
    ['version', 'v1'],
  ])
  await until(() => !space.active)
  assert.equal(count(), 0)
})

test('the page of a simulated ticket shows it, not "indisponível"', async (context) => {
  const { get, go, add } = await fixture(context)
  await add('A')
  await go('p/a/', { op: 'arrive', title: 'Chamado de ensaio' })
  const page = await get('p/a/?view=ticket&id=SIM-1')
  assert.doesNotMatch(page, /Chamado indisponível/)
  assert.match(page, /Chamado de ensaio/)
})

test('the address of the first product still works after a restart', async (context) => {
  const folder = mkdtempSync(join(tmpdir(), 'axiom-restart-'))
  const restarted: Awaited<ReturnType<typeof startPanel>>[] = []
  // One hook: the history must be closed before the folder is removed.
  context.after(async () => {
    await restarted[0]?.close()
    rmSync(folder, { recursive: true, force: true, maxRetries: 5 })
  })
  const first = await startPanel({ AXIOM_HOME: folder })
  const csrf = /'nonce-([^']+)'/.exec(
    (await fetch(first.url)).headers.get('content-security-policy') ?? '',
  )?.[1]
  await fetch(first.url, {
    method: 'POST',
    redirect: 'manual',
    headers: { origin: new URL(first.url).origin },
    body: new URLSearchParams({ csrf: csrf ?? '', op: 'product-add', name: 'Loja', base: '' }),
  })
  await first.close()
  const second = await startPanel({ AXIOM_HOME: folder })
  restarted.push(second)
  assert.equal((await fetch(second.url + 'p/loja/')).status, 200)
})
