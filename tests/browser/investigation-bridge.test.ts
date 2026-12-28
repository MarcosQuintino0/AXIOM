import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'

import { openBridge } from '../../scripts/lab/investigation-bridge.js'
import type { ExerciseRecord, Simulator } from '../../scripts/lab/investigation-exercise.js'
import type { RunState } from '../../src/core/types.js'

const docs = [
  { id: 'lamp-guide', title: 'Lamp guide', text: 'Each toggle inverts the lamp.' },
  { id: 'bell-guide', title: 'Bell guide', text: 'The bell rings once.' },
]

function lamp(steps: ExerciseRecord[]): ExerciseRecord {
  if (steps.some(({ action }) => action !== 'toggle')) throw new Error('Unknown action')
  return { on: steps.length % 2 === 1, toggles: steps.length }
}

async function session(t: TestContext, withKnowledge: boolean, run: Simulator = lamp) {
  const base = mkdtempSync(join(tmpdir(), 'investigation-session-'))

  const folder = join(base, 'session')
  const ticket = 'Lamp stays on after the second toggle'
  const manual = 'Toggle inverts the lamp.'
  const opening = openBridge({ folder, ticket, manual, docs, withKnowledge, run })
  t.after(async () => {
    try {
      await (await opening).close()
    } finally {
      rmSync(base, { recursive: true, force: true, maxRetries: 3 })
    }
  })
  const bridge = await opening
  const text = (...path: string[]) => readFileSync(join(folder, ...path), 'utf8')
  const state = (): RunState => JSON.parse(text('workspace', '.qa', 'state.json'))
  return { ...bridge, folder, text, state }
}

test('sequences return what the engine observed, with a replay and a sealed session', async (t) => {
  const { context, execute, close, state, text, folder } = await session(t, true)
  assert.match(JSON.stringify(context.knowledge), /Each toggle inverts the lamp/)
  assert.ok(!JSON.stringify(context).includes('127.0.0.1:'))

  const [once, twice] = await Promise.all([
    execute([{ action: 'toggle' }]),
    execute([{ action: 'toggle' }, { action: 'toggle' }]),
  ])
  assert.deepEqual(once, { on: true, toggles: 1 })
  assert.deepEqual(twice, { on: false, toggles: 2 })
  assert.deepEqual(
    state().runs.map(({ id, status, replayOf }) => [id, status, replayOf]),
    [
      ['E1', 'passed', undefined],
      ['E2', 'passed', 'E1'],
      ['E3', 'passed', undefined],
      ['E4', 'passed', 'E3'],
    ],
  )

  await close()
  assert.ok(state().closed)
  assert.ok(existsSync(join(folder, 'workspace', '.qa', 'report.json')))
  assert.match(text('telemetry.jsonl'), /"event":"closed","sequences":2,"recorded":true/)
  assert.doesNotMatch(text('telemetry.jsonl'), /toggle|Lamp/)
  await assert.rejects(execute([{ action: 'toggle' }]), /closed/)
})

test('a refusal throws, stays recorded and does not block the next sequence', async (t) => {
  const { context, execute, close, state } = await session(t, false)
  assert.equal('knowledge' in context, false)
  assert.ok(!JSON.stringify(context).includes('Each toggle inverts'))
  await assert.rejects(execute([{ action: 'break' }]), (error: Error) => {
    assert.match(error.message, /did not observe/)
    assert.deepEqual(error.cause, { error: 'Unknown action' })
    return true
  })
  assert.deepEqual(await execute([{ action: 'toggle' }]), { on: true, toggles: 1 })
  assert.deepEqual(
    state().runs.map(({ status }) => status),
    ['failed', 'passed', 'passed'],
  )
  await close()
})

test('a simulator that keeps state between calls is refused', async (t) => {
  let calls = 0
  const { execute } = await session(t, false, () => ({ calls: ++calls }))
  await assert.rejects(execute([{ action: 'toggle' }]), /repeatable/)
  assert.equal(calls, 2)
})
