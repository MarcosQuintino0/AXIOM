import assert from 'node:assert/strict'
import { once } from 'node:events'
import { existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Writable } from 'node:stream'
import test, { type TestContext } from 'node:test'

import { serve } from '../../src/cli/assist.js'
import { digest, read, save } from '../../src/core/store.js'
import type { RunState } from '../../src/core/types.js'
import { port, runFixture } from '../support/fixtures.js'

const approved = ['--stdio', '--plan', 'approved.json']
const run = { name: 'run', arguments: { plan: 'approved.json' } }
const replay = { name: 'replay', arguments: { id: 'E1' } }
const state = (root: string) => read<RunState>(join(root, '.qa/state.json'))
const plan = {
  steps: [
    { action: 'text', target: 'output', saveAs: 'total' },
    { action: 'assert', actual: { ref: 'total' }, operator: 'equals', expected: '10' },
  ],
}

async function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'qa-assist-'))
  const cookies: string[] = []
  const server = createServer((request, response) => {
    if (request.url === '/summary') {
      response.writeHead(200, { 'Content-Type': 'application/json' })
      response.end(
        JSON.stringify({
          amount: 912,
          account: {
            token: 'private-demo-a',
            refresh_token: 'private-demo-b',
            passwd: 'private-demo-c',
            pwd: 'private-demo-d',
            private_key: 'private-demo-e',
            'api.key': 'private-demo-f',
          },
        }),
      )
      return
    }
    if (request.url !== '/') {
      response.end('invalid-json')
      return
    }
    cookies.push(request.headers.cookie ?? '')
    response.writeHead(200, { 'Content-Type': 'text/html', 'Set-Cookie': 'qa=seen' })
    response.end('<output>9</output>')
  })
  t.after(() => {
    server.close()
    rmSync(root, { recursive: true, force: true })
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const { mission } = runFixture({
    mission: {
      url: 'http://127.0.0.1:' + port(server),
      environment: 'lab',
      authorized: true,
    },
  })
  save(join(root, 'mission.json'), mission)
  save(join(root, 'approved.json'), plan)
  return { root, cookies, mission }
}

type Reply = {
  id: number
  result?: { isError?: boolean; content: { text: string }[] }
  error?: { code: number }
}

type Options = { args?: string[]; before?: (step: number) => void; failAt?: number }

async function request(root: string, calls: unknown[], options: Options = {}) {
  const rows: Reply[] = []
  function line(body: object) {
    return Buffer.from(JSON.stringify({ jsonrpc: '2.0', ...body }) + '\n')
  }
  async function* input() {
    yield line({ id: 0, method: 'initialize', params: { protocolVersion: '2025-06-18' } })
    yield line({ method: 'notifications/initialized' })
    for (const [position, params] of calls.entries()) {
      options.before?.(position)
      yield line({ id: position + 1, method: 'tools/call', params })
    }
  }
  const output = new Writable({
    write(data: Buffer, _encoding, done) {
      const reply = JSON.parse(data.toString('utf8')) as Reply
      if (reply.id !== 0) rows.push(reply)
      done(reply.id === options.failAt ? new Error('broken pipe') : undefined)
    },
  })
  const ok = await serve(root, options.args ?? approved, input(), output)
  assert.equal(output.listenerCount('error'), 0)
  return { ok, rows }
}

function outcome(reply: Reply) {
  assert.ok(reply.result && !reply.result.isError)
  return JSON.parse(reply.result.content[0]!.text) as { id: string; status: string }
}

function blocked(result: Awaited<ReturnType<typeof request>>, count: number) {
  assert.equal(result.ok, true)
  assert.equal(result.rows.length, count)
  for (const { result: response } of result.rows) {
    assert.equal(response?.isError, true)
    assert.match(response.content[0]!.text, /Execution blocked/)
    assert.doesNotMatch(response.content[0]!.text, /private|approved\.json|invalid-json/)
  }
}

function evidence(root: string) {
  const { runs } = state(root)
  for (const row of runs) {
    const data = (file: string) => readFileSync(join(root, '.qa', row.id, file))
    assert.equal(digest(data('plan.json')), row.planHash)
    assert.equal(digest(data('result.json')), row.resultHash)
    assert.equal(data('trace.zip').toString('hex', 0, 2), '504b')
    assert.equal(data('screenshot.png').toString('hex', 0, 4), '89504e47')
  }
  return runs
}

test('MCP records a functional mismatch and reproduces only the approved run in a new browser', async (t) => {
  const { root, cookies } = await fixture(t)
  const { ok, rows } = await request(root, [run, replay])
  assert.equal(ok, true)
  assert.deepEqual(
    rows.map(outcome).map(({ id, status }) => [id, status]),
    [
      ['E1', 'failed'],
      ['E2', 'failed'],
    ],
  )
  const runs = evidence(root)
  assert.equal(runs.length, 2)
  assert.equal(runs[1]?.replayOf, 'E1')
  assert.equal(runs[1]?.planHash, runs[0]?.planHash)
  assert.deepEqual(
    state(root).events.map((e) => [e.status, e.usage]),
    [
      ['ok', { channel: 'mcp', tool: 'run', reused: false }],
      ['ok', { channel: 'mcp', tool: 'replay', reused: true }],
    ],
  )
  blocked(await request(root, [replay, run]), 2)
  const readOnly = await request(root, [run, replay], { args: ['--stdio'] })
  assert.equal(readOnly.ok, true)
  assert.deepEqual(
    readOnly.rows.map((reply) => reply.error?.code),
    [-32602, -32602],
  )
  assert.equal(state(root).runs.length, 2)
  assert.deepEqual(cookies, ['', ''])
})

test('the original plan remains pinned if the receipt and artifact both change', async (t) => {
  const { root, cookies } = await fixture(t)
  const { rows } = await request(root, [run, replay], {
    before(position) {
      if (position !== 1) return
      const recorded = state(root)
      const path = join(root, '.qa/E1/plan.json')
      const prior = read<Record<string, unknown>>(path)
      save(path, { ...prior, steps: plan.steps.slice(0, 1) })
      recorded.runs[0]!.planHash = digest(readFileSync(path))
      save(join(root, '.qa/state.json'), recorded)
    },
  })
  assert.equal(outcome(rows[0]!).id, 'E1')
  assert.equal(rows[1]?.result?.isError, true)
  assert.equal(state(root).runs.length, 1)
  assert.deepEqual(cookies, [''])
})

test('MCP rejects malformed grants and linked or out-of-scope plans before opening a session', async (t) => {
  const { root, cookies } = await fixture(t)
  mkdirSync(join(root, '.qa'))
  save(join(root, '.qa/private.json'), plan)
  save(join(root, 'original.json'), plan)
  linkSync(join(root, 'original.json'), join(root, 'linked.json'))
  save(join(root, 'plain-replay.json'), { replay: 'E1' })
  const files = Array.from({ length: 17 }, (_, index) => 'plan-' + index + '.json')
  for (const file of files) save(join(root, file), plan)
  for (const args of [
    ['--stdio', '--plan'],
    ['--stdio', '--allow', 'approved.json'],
    [...approved, '--plan', 'approved.json'],
    ...[
      '.qa/private.json',
      '.QA\\private.json',
      '../private.json',
      join(root, 'approved.json'),
      'linked.json',
      'plain-replay.json',
    ].map((file) => ['--stdio', '--plan', file]),
    ['--stdio', ...files.flatMap((file) => ['--plan', file])],
  ])
    assert.deepEqual(await request(root, [run], { args }), { ok: false, rows: [] })
  assert.equal(existsSync(join(root, '.qa/state.json')), false)
  assert.deepEqual(cookies, [])
})

test('an unlisted plan or a changed approved plan disables subsequent MCP execution', async (t) => {
  const { root, cookies } = await fixture(t)
  const path = join(root, 'approved.json')
  save(join(root, 'private.json'), plan)
  blocked(await request(root, [{ name: 'run', arguments: { plan: 'private.json' } }, run]), 2)
  blocked(
    await request(root, [run, run], {
      before: (step) => {
        save(path, step === 0 ? { steps: plan.steps.slice(0, 1) } : plan)
      },
    }),
    2,
  )
  assert.equal(state(root).runs.length, 0)
  assert.deepEqual(cookies, [])
})

test('MCP refuses a different mission even before its first workspace transaction', async (t) => {
  const { root, cookies, mission } = await fixture(t)
  const path = join(root, 'mission.json')
  blocked(
    await request(root, [run], { before: () => save(path, { ...mission, prompt: 'private' }) }),
    1,
  )
  assert(!existsSync(join(root, '.qa/state.json')))
  assert(!existsSync(join(root, '.qa/attempts.jsonl')))
  assert.deepEqual(cookies, [])
})

test('MCP stops after failed delivery of a completed action and preserves its evidence', async (t) => {
  const { root, cookies } = await fixture(t)
  save(join(root, 'approved.json'), { steps: plan.steps.slice(0, 1) })
  const { ok, rows } = await request(root, [run, run], { failAt: 1 })
  assert.equal(ok, false)
  assert.equal(rows.length, 1)
  assert.equal(outcome(rows[0]!).status, 'passed')
  assert.equal(evidence(root).length, 1)
  assert.deepEqual(cookies, [''])
  assert.equal(state(root).events.length, 1)
})

test('MCP filters sensitive JSON fields while retaining functional API results', async (t) => {
  const { root } = await fixture(t)
  save(join(root, 'approved.json'), { steps: [{ action: 'api', method: 'GET', url: '/summary' }] })
  const { rows } = await request(root, [run, replay])
  assert.equal(rows.length, 2)
  for (const reply of rows) {
    assert.equal(outcome(reply).status, 'passed')
    const text = reply.result!.content[0]!.text
    assert.match(text, /"amount":912/)
    assert.match(text, /"token":"\[REDACTED\]"/)
    assert.doesNotMatch(text, /private-demo/)
  }
})

test('MCP blocks the next authorized plan after a technical execution error', async (t) => {
  const { root, cookies } = await fixture(t)
  save(join(root, 'broken.json'), { steps: [{ action: 'api', method: 'GET', url: '/data' }] })
  blocked(
    await request(root, [{ name: 'run', arguments: { plan: 'broken.json' } }, run], {
      args: [...approved, '--plan', 'broken.json'],
    }),
    2,
  )
  assert.deepEqual(cookies, [''])
  assert.deepEqual(
    state(root).runs.map((r) => r.status),
    ['error'],
  )
})
