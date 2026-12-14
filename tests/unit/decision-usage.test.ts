import assert from 'node:assert/strict'
import test from 'node:test'

import { approved, passedGate, plan, type Result } from '../../scripts/gates/policy.js'
import { usageTotals } from '../../src/core/session/usage.js'

test('a complete approval has no missing, additional or contradictory results', () => {
  const rules = plan('release')
  const rows: Result[] = rules.map((gate) => ({
    ...gate,
    status: 'passed',
    exitCode: 0,
    warnings: [],
    durationMs: 1,
  }))
  assert.equal(approved(rules, rows), true)
  assert.equal(approved(rules, rows.concat(rows)), false)
  assert.equal(approved([], []), false)
  assert.equal(
    approved(
      rules,
      rows.map((row) => ({ ...row, command: 'other' })),
    ),
    false,
  )
  assert.equal(
    approved(
      rules,
      rows.map((row) => ({ ...row, status: 'unavailable' })),
    ),
    false,
  )
  for (const row of rows) {
    const duplicate = rows.map((other) =>
      other.command === row.command
        ? { ...row, command: row.command === 'test' ? 'example' : 'test' }
        : other,
    )
    assert.equal(approved(rules, duplicate), false)
    assert.equal(passedGate(row), true)
    assert.equal(passedGate({ ...row, status: 'failed' }), false)
    assert.equal(passedGate({ ...row, exitCode: 2 }), false)
    assert.equal(
      passedGate({ ...row, warnings: ['diagnostic'] }),
      row.command !== 'inspect:maintainability',
    )
    assert.equal(
      approved(rules, [
        ...rows.filter((item) => item !== row),
        { ...row, status: 'failed', warnings: ['message'], exitCode: 1 },
      ]),
      false,
    )
  }
})

test('advisory failures need the right exit and current evidence in a blocking profile', () => {
  const [gate] = plan('test')
  assert.ok(gate)
  const ok: Result = { ...gate, status: 'passed', exitCode: 0, warnings: [], durationMs: 0 }
  const note: Result = {
    ...ok,
    command: 'review',
    level: 'warning',
    status: 'failed',
    exitCode: 1,
    warnings: ['notice'],
  }
  const rules = [gate, note]
  assert.equal(approved([note], [note]), false)
  assert.equal(approved([gate, gate], [ok, note]), false)
  assert.equal(approved([gate], [ok, note]), false)
  assert.equal(approved([gate], [ok]), true)
  assert.equal(approved(rules, [ok, note]), true)
  for (const bad of [
    { ...note, exitCode: 2 },
    { ...note, warnings: [] },
    { ...note, status: 'unavailable' as const },
    { ...note, status: 'passed' as const },
  ])
    assert.equal(approved(rules, [ok, bad]), false)
})

test('usage rejects malformed samples and every invalid counter with an actionable field path', () => {
  const row = { agent: 'Agent_1-A', input: 4, cached: 4, output: 0, at: '2026-02-01T01:00:00Z' }
  for (const at of ['2024-02-29T23:59:59.999Z', '2026-01-31T23:59:59-03:00', '2026-03-01']) {
    assert.deepEqual(usageTotals([{ ...row, at }]), { total: 4, cached: 4 })
  }
  assert.deepEqual(usageTotals([]), { total: 0, cached: 0 })
  assert.deepEqual(
    usageTotals([row, { ...row, agent: 'a'.repeat(48), input: 5, cached: 3, output: 6 }]),
    { total: 15, cached: 7 },
  )
  assert.throws(() => usageTotals(null), /Invalid session usage: expected an array/)
  assert.throws(() => usageTotals([row, null]), /Invalid session usage\[1\]$/)
  assert.throws(() => usageTotals([row, row]), /usage\[1\]\.agent/)
  for (const [field, values] of Object.entries({
    agent: [3, '', 'a'.repeat(49), 'a/', ' a', 'a a', '!'],
    input: [-1, 0.1, '4', null, Infinity],
    output: [-1, 2.5, NaN, false],
    cached: [-1, 5, 0.1, undefined],
    at: [1, false, 'not-a-date', '', '2026-02-30T00:00:00Z', '2026-02-30T22:00:00.000Z'],
  })) {
    for (const value of values)
      assert.throws(
        () => usageTotals([{ ...row, [field]: value }]),
        new RegExp('Invalid session usage\\[0\\]\\.' + field),
      )
  }
  assert.throws(
    () => usageTotals([{ ...row, input: Number.MAX_SAFE_INTEGER, output: 1 }]),
    /Invalid session usage total/,
  )
})
