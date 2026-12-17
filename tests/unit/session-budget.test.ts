import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { loadRunState } from '../../src/core/session/state.js'
import { account, remaining } from '../../src/modules/planning.js'
import { stateFixture } from '../support/fixtures.js'

const sample = { agent: 'qa', input: 10, output: 20, cached: 5, at: '2026-01-01T00:00:00Z' }
const mission = {
  mode: 'ticket',
  url: 'http://localhost',
  prompt: 'test',
  environment: 'lab',
  authorized: true,
  budget: { maxTokens: 100 },
} as const

test('invalid session fields fail at load without changing the original evidence', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'session-budget-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const file = join(root, 'state.json')
  const base = stateFixture()
  const invalid: Record<string, unknown[]> = {
    usage: [
      null,
      {},
      [{}],
      [{ ...sample, output: undefined }],
      [{ ...sample, cached: 11 }],
      [{ ...sample, input: -1 }],
      [sample, sample],
      [{ ...sample, output: Number.MAX_SAFE_INTEGER }],
    ],
    comparisons: [{}, [{}], [{ id: 'x', runs: [{ steps: -1 }] }]],
    coverage: [[], { rules: [] }],
    jobs: [{}],
    batches: [{}],
    candidates: [{}],
    leads: [{}],
    operations: [{}],
    offeredLeads: [[true]],
    analysis: [{}],
    intelligence: [[]],
    omitted: [
      {},
      ...[
        null,
        {},
        { criteria: -1, impact: 0 },
        { criteria: 2, impact: 0 },
        { criteria: 0, impact: 2 },
      ].map((oversized) => ({ criteria: 1, impact: 1, oversized })),
    ],
    exploration: [{}],
    improvement: [{}],
    closed: [true],
    opened: ['not-a-date', '2026-02-30T00:00:00.000Z'],
  }
  for (const [key, values] of Object.entries(invalid))
    for (const value of values) {
      const json = JSON.stringify({ ...base, [key]: value })
      writeFileSync(file, json)
      assert.throws(
        () => loadRunState(file, base.missionHash),
        new RegExp(key, 'i'),
        key + ' ' + JSON.stringify(value),
      )
      assert.equal(readFileSync(file, 'utf8'), json)
    }
})

test('legacy sessions and valid usage preserve exact remaining tokens through reload', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'session-legacy-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const file = join(root, 'state.json')
  const base = stateFixture()
  writeFileSync(file, JSON.stringify({ ...base, schema: undefined }))
  const state = loadRunState(file, base.missionHash)
  assert.equal(remaining({ mission, state }).tokens, 100)
  account({ state }, sample)
  writeFileSync(file, JSON.stringify(state))
  const result = remaining({ mission, state: loadRunState(file, base.missionHash) })
  assert.equal(result.tokens, 70)
  assert.deepEqual(result.usage, { total: 30, cached: 5, uncachedAndOutput: 25 })
})

test('unsafe totals cannot be persisted or returned as an invalid budget', () => {
  const state = stateFixture({ usage: [sample] })
  assert.throws(
    () => account({ state }, { ...sample, agent: 'second', output: Number.MAX_SAFE_INTEGER }),
    /usage|total/i,
  )
  assert.deepEqual(state.usage, [sample])
  assert.throws(
    () => remaining({ mission, state: { ...state, usage: [{ ...sample, output: Infinity }] } }),
    /usage/i,
  )
  assert.throws(() => remaining({ mission, state: { ...state, opened: 'invalid' } }), /opened/i)
})
test('omission totals with and without a size breakdown remain readable', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'session-omitted-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const file = join(root, 'state.json')
  const base = stateFixture()
  const totals = { criteria: 3, impact: 2 }
  for (const omitted of [totals, { ...totals, oversized: { criteria: 1, impact: 2 } }]) {
    writeFileSync(file, JSON.stringify({ ...base, omitted }))
    assert.deepEqual(loadRunState(file, base.missionHash).omitted, omitted)
  }
})
