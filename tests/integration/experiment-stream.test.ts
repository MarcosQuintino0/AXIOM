import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { linkSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Writable } from 'node:stream'
import test, { type TestContext } from 'node:test'
import { fileURLToPath } from 'node:url'

import { streamExperiments } from '../../src/cli/experiment-stream.js'
import { read, save } from '../../src/core/store.js'
import type { RunState } from '../../src/core/types.js'
import { field, port } from '../support/fixtures.js'

const run = '{"run":"plan.json"}\n'
const replay = '{"replay":"E1"}\n'
const failure = { error: 'Experiment request failed' }

function folder(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'qa-experiment-requests-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  return root
}

function collector() {
  const rows: unknown[] = []
  const output = new Writable({
    write(chunk: Buffer, _encoding, done) {
      rows.push(JSON.parse(chunk.toString('utf8')))
      done()
    },
  })
  return { output, rows }
}

async function submit(root: string, ...parts: (string | Buffer)[]) {
  const { rows, output } = collector()
  async function* requests() {
    for (const part of parts) yield Buffer.from(part)
  }
  const ok = await streamExperiments(root, requests(), output)
  assert.equal(output.listenerCount('error'), 0)
  return { ok, rows }
}

const refused = { ok: false, rows: [failure] }

test('the installed stream returns one sanitized error line and exits before the next request', async (t) => {
  const root = folder(t)
  mission(root)
  const cli = fileURLToPath(new URL('../../src/cli.mjs', import.meta.url))
  const child = spawn(process.execPath, [cli, '--root', root, 'experiments', '--stdin'], {
    timeout: 20_000,
  })
  const done = once(child, 'close')
  let out = ''
  let err = ''
  child.stdout.on('data', (chunk: Buffer) => {
    out += chunk.toString('utf8')
  })
  child.stderr.on('data', (chunk: Buffer) => {
    err += chunk.toString('utf8')
  })
  child.stdin.end('{"run":"missing-private.json"}\n' + replay)
  assert.deepEqual(await done, [1, null])
  assert.equal(out, JSON.stringify(failure) + '\n')
  assert.equal(err, '')
  assert.deepEqual(
    state(root).events.map((e) => e.command),
    ['run'],
  )
})

test('rejects invalid envelopes, paths and identifiers without reflecting private input', async (t) => {
  const root = folder(t)
  const invalid = [
    Buffer.of(0xff, 10),
    'x'.repeat(4097) + '\n',
    'null\n',
    '{"run":"private.json","replay":"E1"}\n',
    '{"replay":"E01"}\n',
    '{"replay":"E1/E2"}\n',
    '{"run":""}\n',
    '{"run":"./.qa/x.json"}\n',
    '{"run":".QA/E1/result.json"}\n',
    '{"run":"--stdin"}\n',
    '{"run":"../private.json"}\n',
    '{"run":"secrets.json"}\n',
    '{"run":0}\n',
  ]
  for (const part of invalid) assert.deepEqual(await submit(root, part, run), refused)
  assert.deepEqual(await submit(root), { ok: true, rows: [] })
})

function mission(root: string, url = 'http://localhost:3101/') {
  save(join(root, 'mission.json'), {
    mode: 'explore',
    prompt: 'Inspect quantity',
    environment: 'lab',
    authorized: true,
    url,
    budget: { maxRuns: 2 },
  })
}

const state = (root: string) => read<RunState>(join(root, '.qa/state.json'))

test('invalid plan contents and hard links leave rejected attempts without executions', async (t) => {
  const root = folder(t)
  mission(root)
  const file = join(root, 'plan.json')
  for (const value of ['{private', '{"replay":"E1"}', ' '.repeat(1024 * 1024 + 1)]) {
    writeFileSync(file, value)
    assert.deepEqual(await submit(root, run), refused)
  }
  linkSync(file, join(root, 'other.json'))
  writeFileSync(file, '{}')
  assert.deepEqual(await submit(root, run), refused)
  assert.equal(state(root).runs.length, 0)
  assert.deepEqual(
    state(root).events.map((event) => event.status),
    Array(4).fill('error'),
  )
})

async function localMission(t: TestContext) {
  const root = folder(t)
  const seen: string[] = []
  const app = createServer((req, res) => {
    if (req.url === '/') {
      seen.push(req.headers.cookie ?? '')
      res.setHeader('Set-Cookie', 'session=active')
      res.setHeader('Content-Type', 'text/html')
      res.end('<output>3</output>')
    } else {
      res.end('invalid-json')
    }
  })
  app.listen(0, '127.0.0.1')
  await once(app, 'listening')
  t.after(() => {
    app.close()
  })
  mission(root, 'http://127.0.0.1:' + port(app))
  return { root, seen }
}

test('preserves failed assertions, starts a clean replay and enforces the original budget', async (t) => {
  const { root, seen } = await localMission(t)
  save(join(root, 'plan.json'), {
    steps: [
      { action: 'text', target: 'output', saveAs: 'quantity' },
      { action: 'assert', actual: { ref: 'quantity' }, operator: 'equals', expected: '4' },
    ],
  })
  const { rows, ok } = await submit(root, run.slice(0, 5), run.slice(5) + replay, replay)
  assert.equal(ok, false)
  assert.deepEqual(
    rows.slice(0, 2).map((row) => [field(row, 'id'), field(row, 'status')]),
    [
      ['E1', 'failed'],
      ['E2', 'failed'],
    ],
  )
  assert.deepEqual(rows[2], failure)
  assert.deepEqual(seen, ['', ''])
  const { runs, events } = state(root)
  assert.equal(runs.length, 2)
  assert.equal(runs[1]?.replayOf, 'E1')
  assert.equal(runs[1]?.planHash, runs[0]?.planHash)
  assert.deepEqual(
    events.map((e) => e.command),
    ['run', 'replay', 'replay'],
  )
  for (const id of ['E1', 'E2']) {
    assert.ok(readFileSync(join(root, '.qa', id, 'trace.zip')).length)
    assert.ok(readFileSync(join(root, '.qa', id, 'screenshot.png')).length)
  }
})

test('stops on infrastructure error without repeating the action or returning the parser error', async (t) => {
  const { root, seen } = await localMission(t)
  save(join(root, 'plan.json'), { steps: [{ action: 'api', method: 'GET', url: '/data' }] })
  assert.deepEqual(await submit(root, run, run), refused)
  assert.equal(seen.length, 1)
  assert.equal(state(root).runs[0]?.status, 'error')
  assert.equal(state(root).runs.length, 1)
})

test('a replaced session cannot consume the next request in the same process', async (t) => {
  const { root, seen } = await localMission(t)
  save(join(root, 'plan.json'), { steps: [{ action: 'text', target: 'output' }] })
  const { rows, output } = collector()
  async function* input() {
    yield Buffer.from(run)
    assert.equal(field(rows[0], 'status'), 'passed')
    save(join(root, '.qa/state.json'), { ...state(root), id: 'another-session' })
    yield Buffer.from(replay)
  }
  assert.equal(await streamExperiments(root, input(), output), false)
  assert.deepEqual(rows[1], failure)
  assert.equal(seen.length, 1)
})

test('permission changes between lines prevent a repeat with the previous authorization', async (t) => {
  const { root, seen } = await localMission(t)
  const file = join(root, 'mission.json')
  save(join(root, 'plan.json'), { steps: [{ action: 'text', target: 'output' }] })
  const { rows, output } = collector()
  async function* input() {
    yield Buffer.from(run)
    assert.equal(field(rows[0], 'id'), 'E1')
    save(file, { ...read<object>(file), authorized: false })
    yield Buffer.from(replay + run)
  }
  assert.equal(await streamExperiments(root, input(), output), false)
  assert.deepEqual(rows.slice(1), [failure])
  assert.equal(seen.length, 1)
  assert.equal(state(root).runs.length, 1)
  assert.deepEqual(
    state(root).events.map((e) => e.status),
    ['ok', 'error'],
  )
})

test('broken output aborts the stream without a second attempt', async (t) => {
  const { root, seen } = await localMission(t)
  save(join(root, 'plan.json'), { steps: [{ action: 'text', target: 'output' }] })
  const sink = new Writable({
    write(data: Buffer, _encoding, cb) {
      assert.equal(field(JSON.parse(data.toString('utf8')), 'status'), 'passed')
      cb(new Error('broken pipe'))
    },
  })
  async function* input() {
    yield Buffer.from(run + run)
  }
  await assert.rejects(streamExperiments(root, input(), sink), /broken pipe/)
  assert.equal(seen.length, 1)
  const { events, runs } = state(root)
  assert.equal(events.length, 1)
  assert.equal(events[0]?.status, 'ok')
  assert.equal(runs.length, 1)
  assert.equal(runs[0]?.status, 'passed')
  assert.ok(runs[0]?.resultHash)
  assert.ok(readFileSync(join(root, '.qa/E1/trace.zip')).length)
  assert.equal(sink.listenerCount('error'), 0)
})
