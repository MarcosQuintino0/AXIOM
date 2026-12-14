import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { TestContext } from 'node:test'
import test from 'node:test'

import { digest, read, save, withRun } from '../../src/core/store.js'
import type { CommandEvent, RunState } from '../../src/core/types.js'
import { close } from '../../src/modules/investigation.js'
import { cost } from '../../src/modules/metrics.js'

const mission = {
  mode: 'ticket',
  url: 'http://localhost:3211',
  prompt: 'Verify the total',
  environment: 'lab',
  authorized: true,
  extension: { keep: true },
} as const

function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'qa-session-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const dir = join(root, '.qa')
  mkdirSync(dir)
  const input = join(root, 'mission.json')
  writeFileSync(input, '\uFEFF' + JSON.stringify(mission))
  return {
    root,
    input,
    state: join(dir, 'state.json'),
    attempts: join(dir, 'attempts.jsonl'),
    lock: join(dir, 'lock'),
  }
}

function priorState() {
  return {
    id: 'existing-session',
    missionHash: digest(JSON.stringify(mission)),
    opened: '2026-01-02T03:04:05.000Z',
    events: [{ command: 'plan', status: 'ok' }],
    hypotheses: [],
    runs: [],
    contextCalls: 0,
    extension: { retained: ['old', 'record'] },
  }
}

function readAttempts(file: string): CommandEvent[] {
  return readFileSync(file, 'utf8')
    .trimEnd()
    .split('\n')
    .map((line) => JSON.parse(line) as CommandEvent)
}

test('resumes a legacy session and preserves its fields across flush and finalization', async (t) => {
  const paths = fixture(t)
  const original = priorState()
  save(paths.state, original)

  const result = await withRun(paths.root, 'read', (context) => {
    assert.deepEqual(context.mission, mission)
    context.state.contextCalls++
    context.flush()
    assert.deepEqual(read<unknown>(paths.state), { ...original, contextCalls: 1 })
    return context.state.id
  })

  const state = read<RunState>(paths.state)
  assert.equal(result, original.id)
  assert.deepEqual(state.events.slice(0, 1), original.events)
  assert.deepEqual(state.events.slice(1), readAttempts(paths.attempts))
  assert.deepEqual(
    state.events.map((event) => event.status),
    ['ok', 'ok'],
  )
  assert.deepEqual(state, { ...original, contextCalls: 1, events: state.events })
  assert.equal(existsSync(paths.lock), false)
})

test('a failed action is recorded once and releases the lock for the next command', async (t) => {
  const paths = fixture(t)

  await assert.rejects(
    withRun(paths.root, 'run', () => {
      throw new Error()
    }),
    { message: '' },
  )
  assert.equal(existsSync(paths.lock), false)
  await withRun(paths.root, 'read', ({ state }) => assert.equal(state.schema, 1))

  const { events } = read<RunState>(paths.state)
  assert.deepEqual(
    events.map(({ command, status }) => ({ command, status })),
    [
      { command: 'run', status: 'error' },
      { command: 'read', status: 'ok' },
    ],
  )
  assert.deepEqual(events, readAttempts(paths.attempts))
})

test('invalid mission fields prevent the command and retain the last saved session', async (t) => {
  const paths = fixture(t)
  const original = priorState()
  save(paths.state, original)
  save(paths.input, { ...mission, documents: ['guide.md', 1] })

  await assert.rejects(
    withRun(paths.root, 'read', () => assert.fail('invalid mission reached the action')),
    /Mission documents must be a list of paths/,
  )

  assert.deepEqual(read<unknown>(paths.state), original)
  assert.deepEqual(
    readAttempts(paths.attempts).map(({ command, status }) => ({ command, status })),
    [{ command: 'read', status: 'error' }],
  )
  assert.equal(existsSync(paths.lock), false)
})

const invalidStates = [
  { fields: { schema: 2 }, message: /Unsupported session schema/ },
  { fields: { events: [{ command: 'run', status: 42 }] }, message: /Invalid session history/ },
  { fields: { runs: [{ id: 'E1', status: 'ok', steps: -1 }] }, message: /Invalid session records/ },
  { fields: { hypotheses: [{ id: 'H1', statement: 7 }] }, message: /Invalid session records/ },
  { fields: { hypotheses: [null] }, message: /Invalid session records/ },
  { fields: { contextCalls: -1 }, message: /Invalid session context call count/ },
]

for (const { fields, message } of invalidStates) {
  test('preserves an invalid state with ' + JSON.stringify(fields), async (t) => {
    const paths = fixture(t)
    const bytes = JSON.stringify({ ...priorState(), ...fields })
    writeFileSync(paths.state, bytes)

    await assert.rejects(
      withRun(paths.root, 'read', () => assert.fail('invalid state reached the action')),
      message,
    )

    assert.equal(readFileSync(paths.state, 'utf8'), bytes)
    assert.match(readFileSync(paths.attempts, 'utf8'), /"status":"error"/)
    assert.equal(existsSync(paths.lock), false)
  })
}

test('rejects a malformed lock owner before probing a process or modifying the lock', async (t) => {
  const paths = fixture(t)
  const bytes = JSON.stringify({ pid: 0, token: 'bad-pid' })
  writeFileSync(paths.lock, bytes)
  const probe = t.mock.method(process, 'kill', () => assert.fail('attempted to probe invalid PID'))

  await assert.rejects(
    withRun(paths.root, 'read', () => assert.fail('invalid lock reached the action')),
    /Invalid session lock owner/,
  )

  assert.equal(probe.mock.callCount(), 0)
  assert.equal(readFileSync(paths.lock, 'utf8'), bytes)
  assert.equal(existsSync(paths.state), false)
  assert.equal(existsSync(paths.attempts), false)
})

test('numeric mission versions survive closing and reopening without changing session identity', async (t) => {
  const paths = fixture(t)
  const original = { ...mission, version: 1 }
  save(paths.input, original)
  const report = await withRun(paths.root, 'close', (context) =>
    close(context, { summary: 'Verified', findings: [], limitations: [], discarded: [] }),
  )
  assert.equal(report.version, '1')
  const metrics = await withRun(paths.root, 'cost', cost)
  assert.equal(metrics.distinct, 0)
  assert.equal(read<RunState>(paths.state).missionHash, digest(JSON.stringify(original)))
  assert.deepEqual(read(paths.input), original)
})

test('an invalid version cannot create a sealed session', async (t) => {
  const paths = fixture(t)
  save(paths.input, { ...mission, version: { label: '1' } })
  await assert.rejects(
    withRun(paths.root, 'close', () => assert.fail()),
    /Invalid mission version/,
  )
  assert.equal(existsSync(paths.state), false)
})
