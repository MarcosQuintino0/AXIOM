import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { Writable } from 'node:stream'
import test, { type TestContext } from 'node:test'

import { main } from '../../src/cli.js'
import { serve } from '../../src/cli/assist.js'
import type { usage } from '../../src/cli/usage.js'
import { read, save } from '../../src/core/store.js'
import type { RunState } from '../../src/core/types.js'

const cli = resolve('dist/cli.js')
const mission = {
  mode: 'explore',
  url: 'http://127.0.0.1:4141/',
  environment: 'lab',
  authorized: true,
  prompt: 'Check prices',
  documents: ['manual.md'],
  sources: ['terms.md'],
  database: { path: 'not-disclosed', tables: {} },
}
function setup(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'qa client '))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  save(join(root, 'mission.json'), mission)
  writeFileSync(join(root, 'manual.md'), 'Rule A\nQuantity matches\nRule B')
  writeFileSync(join(root, 'terms.md'), 'Quantity in order')
  return root
}
function run(root: string, args: string[], input = '') {
  return spawnSync(process.execPath, [cli, '--root', root, 'assist', ...args], {
    input,
    encoding: 'utf8',
    env: { ...process.env, QA_ZOHO_CONFIG: '' },
  })
}
function rpc(id: number | null | string, method: string, params?: unknown) {
  return JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n'
}
const notification = JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n'
const start = rpc(0, 'initialize', { protocolVersion: '2025-06-18' }) + notification
function tool(id: number, name: string, args?: unknown) {
  return rpc(id, 'tools/call', { name, arguments: args })
}
type Reply = {
  result?: {
    isError?: boolean
    content?: { text: string }[]
    tools?: { name: string }[]
    protocolVersion?: string
  }
  error?: { code: number }
}
function replies(output: string) {
  return output
    .trim()
    .split(/\r?\n/)
    .map((s) => JSON.parse(s) as Reply)
}
const report = (root: string) => main<ReturnType<typeof usage>>(root, ['tool-usage'])

test('the published client config starts a local server and grants no execution', async (t) => {
  const root = setup(t)
  const config = run(root, ['--config', 'claude'])
  assert.equal(config.status, 0)
  const server = { command: process.execPath, args: [cli, '--root', root, 'assist', '--stdio'] }
  assert.deepEqual(JSON.parse(config.stdout), { mcpServers: { qa: server } })
  const codex = run(root, ['--config', 'codex'])
  assert.equal(codex.status, 0)
  assert(codex.stdout.includes('args = ' + JSON.stringify(server.args)))
  assert(!codex.stdout.includes('approve'))
  assert.equal(run(root, ['--config', 'other']).status, 1)
  assert.equal(run(root, ['--config', 'claude', '--plan', 'example.json']).status, 1)
  assert(!existsSync(join(root, '.qa')))
  const input =
    start +
    rpc(1, 'tools/list') +
    tool(2, 'orient') +
    tool(3, 'read', { file: 'manual.md', line: 2 }) +
    tool(4, 'lookup', { terms: ['Quantity', 'missing'] }) +
    tool(5, 'context', { query: 'Quantity' }) +
    tool(6, 'run', { plan: 'file.json' })
  const r = run(root, ['--stdio'], input)
  assert.equal(r.status, 0)
  assert(!r.stdout.includes('not-disclosed'))
  const rows = replies(r.stdout)
  assert.equal(rows[0]?.result?.protocolVersion, '2025-06-18')
  assert.deepEqual(
    rows[1]?.result?.tools?.map((x) => x.name),
    ['orient', 'read', 'lookup', 'context'],
  )
  const contents = rows.map((row) => row.result?.content?.[0]?.text)
  assert.deepEqual(JSON.parse(contents[2]!), {
    prompt: mission.prompt,
    documents: mission.documents,
    sources: mission.sources,
  })
  assert.equal(contents[3], '2 Quantity matches\n3 Rule B')
  assert.match(contents[4]!, /Quantity in order/)
  assert.match(contents[5]!, /Quantity matches/)
  assert.equal(rows[6]?.error?.code, -32602)
  const summary = await report(root)
  assert.deepEqual(summary, await report(root))
  assert.deepEqual(
    [
      summary.totals.calls,
      summary.totals.errors,
      summary.totals.mcpCalls,
      summary.totals.reusedCalls,
    ],
    [4, 0, 4, 3],
  )
  assert.deepEqual(summary.tools.map((x) => x.id).sort(), ['context', 'lookup', 'orient', 'read'])
  assert(!JSON.stringify(summary).includes('Quantity'))
  assert.equal(readFileSync(join(root, '.qa/attempts.jsonl'), 'utf8').includes('manual.md'), false)
})

test('the handshake rejects duplicate ids, malformed envelopes and uninitialized requests', (t) => {
  const root = setup(t)
  const r = run(
    root,
    ['--stdio'],
    [
      'invalid\n',
      'a'.repeat(4097) + '\n',
      '{}\n',
      rpc(null, 'ping'),
      rpc(3, 'tools/list'),
      rpc(4, 'initialize', {}),
      rpc('i', 'initialize', { protocolVersion: 'unrecognized' }),
      notification,
      rpc(5, 'ping'),
      rpc(5, 'ping'),
      rpc(6, 'miss'),
      rpc(7, 'tools/call'),
      tool(8, 'unlisted'),
      JSON.stringify({ jsonrpc: '2.0', method: 'tools/call', params: { name: 'orient' } }) + '\n',
    ].join(''),
  )
  assert.equal(r.status, 0)
  const rows = replies(r.stdout)
  assert.deepEqual(
    rows.map((row) => row.error?.code),
    [
      -32700,
      -32700,
      -32600,
      -32600,
      -32600,
      -32602,
      undefined,
      undefined,
      -32600,
      -32601,
      -32602,
      -32602,
    ],
  )
  assert.equal(rows[6]?.result?.protocolVersion, '2025-11-25')
  assert(!existsSync(join(root, '.qa')))
  assert.equal(run(root, ['--stdio'], notification.repeat(1001)).status, 1)
})

test('source requests keep field boundaries, generic errors and usable subsequent reads', async (t) => {
  const root = setup(t)
  const invalid = [
    tool(1, 'read', { file: 'private.md' }),
    tool(2, 'read', { file: 'manual.md', query: 'x' }),
    tool(3, 'read', { file: 'manual.md', line: 0 }),
    tool(4, 'lookup', { terms: [] }),
    tool(5, 'context', { query: '--batch' }),
    tool(6, 'orient', { field: 'x' }),
    tool(7, 'read', null),
    tool(8, 'context', { query: 3 }),
  ]
  const r = run(
    root,
    ['--stdio'],
    start + invalid.join('') + tool(9, 'read', { file: 'manual.md' }),
  )
  const rows = replies(r.stdout)
  assert.equal(rows.length, 10)
  assert(rows.slice(1, -1).every((row) => row.result?.isError))
  assert.match(rows.at(-1)!.result!.content![0]!.text, /Rule A/)
  assert(!r.stdout.includes('private.md'))
  const summary = await report(root)
  assert.equal(summary.totals.errors, invalid.length)
  assert.equal(summary.totals.reusedCalls, invalid.length)
})

test('mission overview redacts sensitive values and flags omitted paths', (t) => {
  const root = setup(t)
  save(join(root, 'mission.json'), {
    ...mission,
    prompt: 'Bearer SAMPLE_TOKEN',
    sources: ['../outside.md', 'terms.md'],
  })
  const out = run(root, ['--stdio'], start + tool(1, 'orient'))
  assert.equal(out.status, 0)
  assert.doesNotMatch(out.stdout, /SAMPLE_TOKEN|outside.md/)
  assert.deepEqual(JSON.parse(replies(out.stdout)[1]!.result!.content![0]!.text), {
    prompt: '[REDACTED]',
    documents: ['manual.md'],
    sources: ['terms.md'],
    omittedPaths: 1,
  })
})

test('read channels refuse a different session under the same mission', async (t) => {
  const root = setup(t)
  const state = join(root, '.qa/state.json')
  const rows: string[] = []
  const out = new Writable({
    write(chunk: Buffer, _encoding, done) {
      rows.push(chunk.toString())
      done()
    },
  })
  async function* input() {
    yield Buffer.from(start + tool(1, 'orient'))
    const recorded = read<RunState>(state)
    save(state, { ...recorded, id: recorded.id + '-new' })
    const snapshot = readFileSync(state, 'utf8')
    const attempts = join(root, '.qa/attempts.jsonl')
    const events = readFileSync(attempts, 'utf8')
    yield Buffer.from(tool(2, 'read', { file: 'manual.md' }))
    assert.equal(readFileSync(state, 'utf8'), snapshot)
    assert.equal(readFileSync(attempts, 'utf8'), events)
  }
  assert(await serve(root, ['--stdio'], input(), out))
  assert.equal(replies(rows.join(''))[2]?.result?.isError, true)
  assert(!rows.join('').includes('Rule A'))
  save(join(root, 'mission.json'), { ...mission, authorized: false })
  assert.equal(run(root, ['--stdio'], start).status, 1)
})

test('a different mission before first use cannot start its budget', async (t) => {
  const root = setup(t)
  const out = new Writable({
    write(_chunk, _encoding, done) {
      done()
    },
  })
  async function* input() {
    yield Buffer.from(start)
    save(join(root, 'mission.json'), { ...mission, prompt: 'Separate investigation' })
    yield Buffer.from(tool(1, 'orient'))
  }
  assert(await serve(root, ['--stdio'], input(), out))
  assert(!existsSync(join(root, '.qa/state.json')))
  assert(!existsSync(join(root, '.qa/attempts.jsonl')))
})
