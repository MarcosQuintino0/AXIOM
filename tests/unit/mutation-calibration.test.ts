import assert from 'node:assert/strict'
import test from 'node:test'

import {
  enforceDecision,
  evaluatePilot,
  explainDecision,
} from '../../scripts/mutation/calibration.js'

function sample(fileName: string, killed: number, generated: number) {
  return Array.from({ length: generated }, (_, index) => ({
    fileName,
    status: index < killed ? 'Killed' : 'Survived',
  }))
}

function pilot(policyKills: number, policyTotal: number, toolKills: number, toolTotal: number) {
  return [
    ...sample('src/core/policy.ts', policyKills, policyTotal),
    ...sample('src/tools/form-signals.ts', toolKills, toolTotal),
  ]
}

test('both recorded selections meet the two targets while retaining the equivalent survivor', () => {
  const baseline = evaluatePilot(pilot(56, 61, 62, 65), true)
  const expanded = evaluatePilot(pilot(61, 61, 64, 65), false)
  assert.equal(baseline.decision.mode, 'advisory')
  assert.equal(expanded.decision.mode, 'enforced')
  assert.equal(baseline.total.killed, 118)
  assert.equal(expanded.total.killed, 125)
  assert.equal(expanded.total.survived, 1)
  for (const report of [baseline, expanded]) {
    assert.equal(report.decision.projectEvidence, 'insufficient')
    assert.equal(report.decision.outcome, 'meets-target')
    assert.equal(report.decision.blocking, false)
    assert.deepEqual(
      report.decision.criteria.map((row) => [row.generated, row.required]),
      [
        [126, 101],
        [61, 55],
      ],
    )
    assert.doesNotThrow(() => enforceDecision(report.decision))
  }
})

test('exact equality meets both criteria even when the secondary file alone is below 80 percent', () => {
  const { files, decision } = evaluatePilot(pilot(9, 10, 7, 10), false)
  assert.equal(files[1]?.meetsTarget, false)
  assert.deepEqual(
    decision.criteria.map((row) => [row.minimumPercent, row.meetsTarget, row.coarseSample]),
    [
      [80, true, false],
      [90, true, false],
    ],
  )
  assert.doesNotThrow(() => enforceDecision(decision))
})

test('a rounded 90 percent does not conceal a missed critical threshold', () => {
  const { files, decision } = evaluatePilot(pilot(2708, 3009, 10, 10), false)
  assert.equal(files[0]?.killedPercent, 90)
  assert.deepEqual(
    decision.criteria.map((row) => row.shortfall),
    [0, 1],
  )
  assert.match(
    explainDecision(decision),
    /MISSED src\/core\/policy\.ts: 2708\/3009 killed, target >= 90%, minimum 2709, shortfall 1/,
  )
  assert.throws(() => enforceDecision(decision), /below target for src\/core\/policy/)
})

test('a rounded 80 percent blocks a normal run but remains visible in the advisory baseline', () => {
  const sample = pilot(9, 10, 3994, 4994)
  const { total, decision } = evaluatePilot(sample, false)
  assert.equal(total.killedPercent, 80)
  assert.deepEqual(
    decision.criteria.map((row) => row.shortfall),
    [1, 0],
  )
  assert.throws(() => enforceDecision(decision), /below target for combined/)
  const reference = evaluatePilot(sample, true)
  assert.equal(reference.decision.outcome, 'below-target')
  assert.equal(reference.decision.blocking, false)
  assert.match(explainDecision(reference.decision), /MISSED combined: 4003\/5004/)
  assert.doesNotThrow(() => enforceDecision(reference.decision))
})

test('small samples are flagged separately from missing or incomplete evidence', () => {
  const tiny = evaluatePilot(pilot(1, 1, 1, 1), false)
  assert.deepEqual(
    tiny.decision.criteria.map((row) => row.coarseSample),
    [true, true],
  )
  assert.match(explainDecision(tiny.decision), /Small sample for combined/)
  assert.match(explainDecision(tiny.decision), /Insufficient sample for a project-wide decision/)
  assert.throws(() => evaluatePilot(pilot(0, 0, 2, 2), false), /No mutants/)
  for (const status of ['Timeout', 'Ignored', 'RuntimeError']) {
    const sample = [...pilot(10, 10, 10, 10), { fileName: 'src/tools/form-signals.ts', status }]
    for (const baseline of [true, false]) {
      const { decision } = evaluatePilot(sample, baseline)
      assert.equal(decision.outcome, 'incomplete')
      assert.equal(decision.blocking, true)
      assert.throws(() => enforceDecision(decision), /incomplete/)
    }
  }
})
