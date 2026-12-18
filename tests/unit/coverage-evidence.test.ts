import assert from 'node:assert/strict'
import { test } from 'node:test'

import type { ProofRole } from '../../src/modules/automation/diagnostics/coverage.js'
import { checkProof, resolveCoverage } from '../../src/modules/automation/diagnostics/coverage.js'
import { diagnoseForensics } from '../../src/modules/automation/diagnostics/forensics.js'
import type { Scalar } from '../../src/modules/automation/diagnostics/types.js'
import type { Custom, Step } from '../support/coverage-fixtures.js'
import {
  decode,
  defaultSeed,
  link,
  manifest,
  pointer,
  prove,
  replaceNth,
  steps,
} from '../support/coverage-fixtures.js'

// Evidence a proof must carry: equivalent mass (baseline), the expected failure reason,
// independent literal assertions and their order. Cycle and ledger rules live in coverage-cycle.

type Name = Step['name']

const without = (name: Name) => steps('persistence').filter((step) => step.name !== name)

const expecting = (name: Name, expected: Scalar | undefined) =>
  steps('persistence').map((step) => (step.name === name ? { ...step, expected } : step))

/** Move `name` right after `anchor`, keeping the rest of the spec in order. */
function moved(name: Name, anchor: Name, read?: Step['read']) {
  const rest = without(name)
  const step = steps('persistence').find((entry) => entry.name === name)
  assert.ok(step)
  const index = rest.findIndex((entry) => entry.name === anchor)
  rest.splice(index + 1, 0, read ? { ...step, read } : step)
  return rest
}

function resolve(defectiveRun: Custom = {}, correctedRun: Custom = {}) {
  const { ledger, store } = prove('persistence', defectiveRun, correctedRun)
  return resolveCoverage(ledger, store)
}

function single(role: ProofRole, raw: string) {
  return checkProof(link('persistence'), pointer(role, raw, 'M', 's'), raw, new Set())
}

const run = (role: ProofRole, custom: Custom) =>
  single(role, manifest('persistence', role, `run-${role}`, undefined, custom))

test('equal non-expected baseline on both builds closes the pair and Forensics still diagnoses', () => {
  const { ledger, store, defective } = prove('persistence')
  const result = resolveCoverage(ledger, store)
  assert.equal(result.verdict, 'covered')
  assert.equal(result.reason, 'detected-before-and-passed-after')
  assert.deepEqual(
    result.proofs.map((entry) => [entry.accepted, entry.baseline]),
    [
      [true, 'active'],
      [true, 'active'],
    ],
  )
  const [attempt] = diagnoseForensics(decode(defective)).attempts
  assert.equal(attempt?.verdict, 'divergence')
  assert.equal(attempt?.verdict === 'divergence' ? attempt.observed.value : undefined, 'active')
})

test('an absent or merely observed baseline leaves the effect undemonstrated', () => {
  const absent = resolve({ steps: without('baseline') }, { steps: without('baseline') })
  assert.deepEqual(
    absent.proofs.map((entry) => [entry.problem, entry.matrix['effect-before']]),
    [
      ['unexpected-outcome', 'absent'],
      ['unexpected-outcome', 'absent'],
    ],
  )
  assert.equal(absent.verdict, 'not-demonstrated')
  assert.equal(absent.reason, 'missing-contrast')
  const observed = run('corrected', { steps: expecting('baseline', undefined) })
  assert.equal(observed.problem, 'unexpected-outcome')
  assert.equal(observed.matrix['effect-before'], 'observed-only')
})

test('a baseline already equal to the expected effect proves nothing', () => {
  const custom: Custom = { seed: { 'REC-2': 'active' }, steps: steps('persistence', 'absent') }
  const corrected = run('corrected', custom)
  assert.equal(corrected.accepted, false)
  assert.equal(corrected.problem, 'unexpected-outcome')
  assert.equal(corrected.matrix['effect-before'], 'asserted-match')
  assert.equal(corrected.matrix.effect, 'asserted-match')
  assert.equal(run('defective', custom).problem, 'unexpected-outcome')
})

test('divergent mass between builds is refused even with both proofs accepted', () => {
  const archived: Custom = {
    seed: { ...defaultSeed, 'REC-1': 'archived' },
    steps: steps('persistence', 'archived'),
  }
  const result = resolve({}, archived)
  assert.deepEqual(
    result.proofs.map((entry) => [entry.accepted, entry.baseline]),
    [
      [true, 'active'],
      [true, 'archived'],
    ],
  )
  assert.equal(result.verdict, 'not-demonstrated')
  assert.equal(result.reason, 'divergent-baseline')
})

test('a defective run failing on status or control fails for the wrong reason', () => {
  const status = resolve({ status: 500 })
  assert.equal(status.proofs[0]?.problem, 'unexpected-outcome')
  assert.equal(status.proofs[0]?.matrix.effect, 'absent')
  assert.equal(status.verdict, 'not-demonstrated')
  assert.equal(status.reason, 'missing-contrast')
  const control = run('defective', { seed: { ...defaultSeed, 'REC-2': 'archived' } })
  assert.equal(control.problem, 'unexpected-outcome')
  assert.equal(control.matrix['control-before'], 'asserted-mismatch')
  assert.equal(control.matrix.effect, 'absent')
  const baseline = run('defective', { steps: steps('persistence', 'archived') })
  assert.equal(baseline.problem, 'unexpected-outcome')
  assert.equal(baseline.matrix['effect-before'], 'asserted-mismatch')
})

test('a wrong literal expectation for the effect is not the criterion', () => {
  const wrong: Custom = { steps: expecting('effect', 'deleted') }
  const result = resolve(wrong, wrong)
  assert.deepEqual(
    result.proofs.map((entry) => [entry.problem, entry.matrix.effect]),
    [
      ['unexpected-outcome', 'asserted-mismatch'],
      ['unexpected-outcome', 'asserted-mismatch'],
    ],
  )
  assert.equal(result.verdict, 'not-demonstrated')
})

test('a corrected run without the later control assertion is refused', () => {
  const result = resolve({}, { steps: without('control-after') })
  assert.equal(result.proofs[0]?.accepted, true)
  assert.equal(result.proofs[1]?.problem, 'unexpected-outcome')
  assert.equal(result.proofs[1]?.matrix['control-after'], 'absent')
  assert.equal(result.verdict, 'not-demonstrated')
  assert.equal(result.reason, 'missing-contrast')
})

test('baseline or control asserted after the effect is out of order', () => {
  const lateControl = run('corrected', { steps: moved('control-before', 'effect') })
  assert.equal(lateControl.problem, 'unexpected-outcome')
  assert.equal(lateControl.matrix['control-before'], 'asserted-match')
  const stale = () => 'active'
  const lateBaseline = run('corrected', { steps: moved('baseline', 'effect', stale) })
  assert.equal(lateBaseline.problem, 'unexpected-outcome')
  assert.equal(lateBaseline.matrix['effect-before'], 'asserted-match')
  const result = resolve({}, { steps: moved('baseline', 'effect', stale) })
  assert.equal(result.verdict, 'not-demonstrated')
})

test('baseline or control compared to another observation is not independent', () => {
  const { corrected } = prove('persistence')
  const literal = '"expected":{"kind":"literal","value":"active"}'
  const observed = '"expected":{"kind":"observed","sequence":1}'
  for (const nth of [1, 2]) {
    const altered = replaceNth(corrected, literal, nth, observed)
    assert.notEqual(altered, corrected)
    const check = single('corrected', altered)
    assert.equal(check.accepted, false)
    assert.equal(check.problem, 'unexpected-outcome')
  }
})
