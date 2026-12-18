import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { save, withRun } from '../../src/core/store.js'
import { beginEffect } from '../../src/modules/lifecycle/effect-proof.js'

const rule = { source: 'approved', target: 'item', from: 'initial', to: 'final', protected: [] }
const mission = {
  mode: 'explore' as const,
  environment: 'lab',
  authorized: true,
  prompt: 'Read the projected state',
  url: 'http://localhost:8080',
  retestEffects: { F1: rule },
}

test('a mission file retains its effect requirement and rejects unavailable or unrelated sources', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'qa-effect-rule-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  save(join(dir, 'mission.json'), mission)
  await withRun(dir, 'test', async (ctx) => {
    assert.deepEqual(ctx.mission.retestEffects, mission.retestEffects)
    const observer = {
      operation: 'test-operation',
      observe: async () => ({ source: 'unrelated', states: [], events: [] }),
    }
    assert.equal(await beginEffect(ctx.mission, 'F1', 'next', observer)?.capture(), false)
    assert.equal(
      await beginEffect(ctx.mission, 'F1', 'next', { ...observer, operation: '' })?.capture(),
      false,
    )
    assert.equal(
      await beginEffect(ctx.mission, 'F1', 'next', {
        ...observer,
        observe: async () => {
          throw Error('unavailable')
        },
      })?.capture(),
      false,
    )
    assert.throws(() => beginEffect(ctx.mission, 'F2', 'next'), /comprovação independente/)
    assert.throws(() => beginEffect({ mode: 'ticket' }, 'F1', 'next', observer), /Declare a regra/)
    assert.throws(
      () => beginEffect({ ...mission, retestEffects: { invalid: rule } }, 'F1', 'next'),
      /Identificador inválido/,
    )
  })
})
