import assert from 'node:assert/strict'
import test from 'node:test'

import fc from 'fast-check'

import { groupHistory, parseLedger } from '../../scripts/observatory/history.js'
import { buildObservatory } from '../../scripts/observatory/report.js'
import type { Measurement } from '../../scripts/observatory/types.js'

const baseline: Measurement = {
  skill: 'qa-investigar',
  metric: 'Detection',
  kind: 'outcome',
  model: 'example-model',
  date: '2026-01-01',
  version: '1',
  protocol: 'fixed-cases',
  passed: 5,
  total: 10,
  source: 'docs/validacao-v9.md',
  note: 'Synthetic test data',
}
const recent = { ...baseline, date: '2026-01-02', version: '2', passed: 8 }

test('the skill history reports percentage points in chronological order and exposes losses', () => {
  const [trend] = groupHistory([recent, baseline])
  assert.deepEqual(trend?.points, [baseline, recent])
  assert.equal(trend.delta, 30)
  assert.equal(groupHistory([baseline, { ...recent, passed: 0 }])[0]?.delta, -50)
  assert.equal(groupHistory([baseline])[0]?.delta, null)
  assert.deepEqual(groupHistory([]), [])
})

test('the dashboard never converts a change of protocol, model, denominator or capability into a gain', () => {
  for (const difference of [
    { skill: 'qa-metricas' },
    { metric: 'Stability' },
    { model: 'new' },
    { kind: 'behavior' as const },
    { protocol: 'new-cases' },
    { total: 11 },
  ]) {
    const groups = groupHistory([baseline, { ...recent, ...difference }])
    assert.deepEqual(
      groups.map((item) => item.delta),
      [null, null],
    )
  }
  assert.throws(() => groupHistory([baseline, { ...baseline, passed: 3 }]), /Duplicate measurement/)
})

test('reversing matched scores reverses the sign of the change for any valid denominator', () => {
  fc.assert(
    fc.property(fc.integer({ min: 1, max: 5000 }), fc.nat(), fc.nat(), (total, left, right) => {
      const first = left % (total + 1)
      const last = right % (total + 1)
      const change = (initial: number, final: number) =>
        groupHistory([
          { ...baseline, passed: initial, total },
          { ...recent, passed: final, total },
        ])[0]?.delta
      const forward = change(first, last)
      const reverse = change(last, first)
      assert.ok(typeof forward === 'number' && typeof reverse === 'number')
      assert.ok(Math.abs(forward) <= 100)
      assert.equal(forward + reverse, 0)
      assert.ok(Math.abs(forward - 100 * (last / total - first / total)) < 1e-10)
    }),
    { seed: 42, numRuns: 500 },
  )
})

test('the ledger rejects missing evidence, invalid dates, unknown skills and impossible sample sizes', () => {
  const read = (value: unknown) => parseLedger(process.cwd(), value, new Set([baseline.skill]))
  assert.deepEqual(read([baseline]), [baseline])
  for (const difference of [
    { skill: 'qa-absent' },
    { date: '2026-02-29' },
    { total: 0 },
    { passed: 11 },
    { total: 1.5 },
    { passed: -1 },
    { passed: '5' },
    { source: 'docs/non-existent-report.md' },
    { source: 'docs/../../outside.md' },
    { note: ' ' },
    { session: 'private' },
  ]) {
    assert.throws(() => read([{ ...baseline, ...difference }]))
  }
})

test('the documented round is kept separate from contract examples and product releases', () => {
  const report = buildObservatory(process.cwd())
  const investigation = report.skills.find((skill) => skill.name === 'qa-investigar')
  assert.ok(investigation)
  const detection = investigation.series.find(
    (series) =>
      series.protocol.startsWith('V9 · Rodada 50') && series.metric === 'Detecção por oportunidade',
  )
  assert.deepEqual(
    detection?.points.map(({ passed, total }) => [passed, total]),
    [
      [7, 9],
      [6, 9],
    ],
  )
  assert.ok(
    report.skills.every(
      (skill) => skill.checks.length > 0 && skill.checks.every((check) => check.passed),
    ),
  )
  assert.ok(report.skills.every((skill) => skill.cases.length >= 3))
})
