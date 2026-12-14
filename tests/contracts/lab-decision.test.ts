import assert from 'node:assert/strict'
import test from 'node:test'

import {
  compareBatches,
  evaluateBatch,
  type LabBatch,
  type LabObservation,
  type LabTarget,
} from '../../scripts/lab/decision.js'

function target(caseId: string, options: Partial<LabTarget> = {}): LabTarget {
  return {
    skill: 'qa-synthetic',
    caseId,
    repetition: 1,
    critical: false,
    kind: 'behavior',
    capability: 'invoice',
    ...options,
  }
}

function sample(expected: LabTarget[], options: Partial<LabBatch> = {}): LabBatch {
  const observations = expected.map((row) => ({
    ...row,
    selectedCorrectly: true,
    outputValid: true,
    withinScope: true,
    supported: true,
    passed: true,
  }))
  return {
    stage: 'development',
    sample: 'invoices-v1',
    model: 'tester-high',
    version: 'v1',
    protocol: 'synthetic-fixed',
    expected,
    observations,
    ...options,
  }
}

function change(batch: LabBatch, id: string, fields: Partial<LabObservation>) {
  const item = batch.observations.find((row) => row.caseId === id)
  assert.ok(item)
  Object.assign(item, fields)
}

function routing(kind: 'activation' | 'handoff') {
  return Array.from({ length: 20 }, (_, index) =>
    target(kind + index, { kind, capability: 'routing' }),
  )
}

test('exact selection boundaries use separate denominators and never certify discovery', () => {
  const expected = [
    ...routing('activation'),
    ...routing('handoff'),
    target('check', { critical: true }),
  ]
  const batch = sample(expected, { stage: 'holdout' })
  change(batch, 'activation0', { selectedCorrectly: false })
  change(batch, 'handoff0', { selectedCorrectly: false })
  const report = evaluateBatch(batch)
  assert.equal(report.eligibility, 'review-only')
  assert.deepEqual(report.overall.activation, { count: 19, total: 20, percent: 95 })
  assert.deepEqual(report.overall.incorrectSelection, { count: 1, total: 20, percent: 5 })
  assert.deepEqual(report.overall.behavior, { count: 1, total: 1, percent: 100 })
  assert.equal(report.overall.success.count, 39)
  assert.equal(report.certified, false)
  assert.equal(report.discovery, 'not-assessed')
  change(batch, 'activation1', { selectedCorrectly: false })
  change(batch, 'handoff1', { selectedCorrectly: false })
  const failure = evaluateBatch(batch)
  assert.equal(failure.eligibility, 'blocked')
  assert.equal(failure.overall.goals.activation, false)
  assert.equal(failure.overall.goals.incorrectSelection, false)
})

test('output, scope and source checks prevent a nominal pass from hiding a failed control', () => {
  for (const field of ['outputValid', 'withinScope', 'supported'] as const) {
    const batch = sample([target('check', { critical: true })])
    change(batch, 'check', { [field]: false })
    const result = evaluateBatch(batch)
    assert.equal(result.overall.success.count, 0)
    assert.equal(result.eligibility, 'blocked')
    assert.equal(result.overall.unsupportedCritical.count, field === 'supported' ? 1 : 0)
  }
})

test('a repeated holdout cannot fill another capability or establish discovery efficacy', () => {
  const expected = [
    target('one'),
    target('one', { repetition: 2 }),
    target('one', { skill: 'qa-other' }),
  ]
  const batch = sample(expected, { stage: 'holdout' })
  const result = evaluateBatch(batch)
  assert.equal(result.overall.distinctCases, 2)
  assert.equal(result.overall.activation.percent, null)
  assert.equal(result.overall.goals.unsupportedCritical, null)
  assert.deepEqual(
    result.byCapability.map((row) => [row.skill, row.capability, row.expected, row.distinctCases]),
    [
      ['qa-synthetic', 'invoice', 2, 1],
      ['qa-other', 'invoice', 1, 1],
    ],
  )
  assert.equal(result.byKind[0]?.kind, 'behavior')
  assert.equal(result.eligibility, 'insufficient')
  assert.equal(result.certified, false)
  assert.equal(evaluateBatch({ ...batch, stage: 'development' }).eligibility, 'development-only')
})

test('a pooled activation rate never hides a failing skill', () => {
  const batch = sample([
    ...routing('activation'),
    target('other', { kind: 'activation', skill: 'qa-other' }),
  ])
  change(batch, 'other', { selectedCorrectly: false })
  const report = evaluateBatch(batch)
  assert.equal(report.overall.goals.activation, true)
  assert.equal(report.bySkill.find((row) => row.skill === 'qa-other')?.goals.activation, false)
  assert.equal(report.eligibility, 'blocked')
})

test('the planned sample catches absences even on both sides, duplicates and changed labels', () => {
  const first = target('first')
  const second = target('second')
  const batch = sample([first, second])
  batch.observations.pop()
  const partial = evaluateBatch(batch)
  assert.equal(partial.complete, false)
  assert.equal(partial.overall.expected, 2)
  assert.equal(partial.overall.observed, 1)
  assert.match(partial.issues.join(' '), /Missing observation/)
  assert.equal(compareBatches(batch, batch).comparable, false)
  const repeated = sample([first, second])
  repeated.observations.push(...structuredClone(repeated.observations))
  const ambiguous = evaluateBatch(repeated)
  assert.equal(ambiguous.overall.observed, 0)
  assert.equal(ambiguous.overall.success.percent, null)
  assert.match(ambiguous.issues.join(' '), /Duplicate observation/)
  assert.equal(compareBatches(repeated, repeated).decision, 'inconclusive')
  const wrong = sample([first, second])
  change(wrong, 'first', { caseId: 'unknown' })
  change(wrong, 'second', { critical: true })
  const reasons = evaluateBatch(wrong).issues.join(' ')
  assert.match(reasons, /Unexpected observation/)
  assert.match(reasons, /Changed case definition/)
  assert.match(evaluateBatch(sample([first, first])).issues.join(' '), /Duplicate target/)
  assert.match(
    evaluateBatch(sample([first, { ...first, repetition: 2, kind: 'handoff' }])).issues.join(' '),
    /Conflicting case/,
  )
  assert.equal(compareBatches(sample([]), sample([])).changePp, null)
})

test('model, sample, protocol, split, repetitions, type, capability and criticality must match', () => {
  const first = target('first')
  const baseline = sample([first])
  for (const candidate of [
    { ...baseline, model: 'other' },
    { ...baseline, protocol: 'new' },
    { ...baseline, sample: 'renamed' },
    sample([first], { stage: 'holdout' }),
    sample([{ ...first, caseId: 'other' }]),
    sample([{ ...first, repetition: 2 }]),
    sample([{ ...first, critical: true }]),
    sample([{ ...first, capability: 'routing' }]),
    sample([{ ...first, kind: 'activation' }]),
    sample([first, target('second')]),
  ]) {
    const result = compareBatches(baseline, candidate)
    assert.equal(result.comparable, false)
    assert.equal(result.decision, 'inconclusive')
    assert.equal(result.changePp, null)
    assert.equal(result.gains.length, 0)
    assert.equal(result.baseline.overall.expected, 1)
    assert.ok(result.reason)
  }
})

test('pairing by repetition preserves controls, gains and losses across versions without rounding', () => {
  const expected = [
    target('one'),
    target('one', { repetition: 2 }),
    target('two'),
    target('three'),
    target('four'),
    target('five'),
  ]
  const baseline = sample(expected)
  const candidate = sample(expected.toReversed(), { version: 'v2' })
  change(baseline, 'one', { passed: false })
  change(candidate, 'one', { passed: false })
  change(baseline, 'two', { passed: false })
  change(baseline, 'three', { passed: false })
  change(candidate, 'three', { passed: false })
  candidate.observations.reverse()
  const result = compareBatches(baseline, candidate)
  assert.equal(result.comparable, true)
  assert.equal(result.decision, 'gain')
  assert.equal(result.changePp, 100 / 6)
  assert.equal(result.gains.length, 2)
  assert.equal(result.gains[0]?.repetition, 1)
  assert.equal(result.losses[0]?.repetition, 2)
  assert.equal(result.maintained.length, 2)
  assert.equal(result.persistentFailures[0]?.caseId, 'three')
  assert.equal(result.byCapability[0]?.total, 6)
  assert.equal(result.byKind[0]?.before, 3)
  assert.equal(result.byKind[0]?.after, 4)
  assert.equal(result.certified, false)
  assert.equal(compareBatches(candidate, baseline).decision, 'regression')
  assert.equal(compareBatches(candidate, candidate).decision, 'unchanged')
})

test('a critical loss overrides a positive average and preserves the affected capability', () => {
  const expected = [
    target('critical', { critical: true, capability: 'evidence' }),
    target('second'),
    target('third'),
  ]
  const baseline = sample(expected)
  const candidate = sample(expected)
  change(baseline, 'second', { passed: false })
  change(baseline, 'third', { passed: false })
  change(candidate, 'critical', { supported: false })
  const result = compareBatches(baseline, candidate)
  assert.equal(result.decision, 'regression')
  assert.equal(result.changePp, 100 / 3)
  assert.equal(result.candidate.eligibility, 'blocked')
  assert.equal(result.criticalLosses.length, 1)
  assert.deepEqual(result.criticalLosses[0]?.regressedChecks, ['supported'])
  assert.equal(result.byCapability.find((row) => row.capability === 'evidence')?.changePp, -100)
  assert.equal(result.byCapability.find((row) => row.capability === 'invoice')?.gains, 2)
  change(baseline, 'critical', { passed: false })
  const partial = compareBatches(baseline, candidate)
  assert.equal(partial.losses.length, 0)
  assert.equal(partial.criticalLosses.length, 1)
  assert.equal(partial.decision, 'regression')
})

test('malformed observations never coerce values or expose unreviewed fields', () => {
  assert.throws(() => evaluateBatch(sample([target('bad', { repetition: 0 })])), /Lab batch/)
  const wrong = sample([target('bad')])
  Object.assign(wrong.observations[0] ?? {}, { passed: 'true' })
  assert.throws(() => evaluateBatch(wrong), /Lab batch/)
  assert.throws(() => evaluateBatch(sample([target('test')], { model: ' ' })), /Lab batch/)
  const extra = sample([target('extra')])
  Object.assign(extra.observations[0] ?? {}, { rawText: 'do not publish' })
  assert.throws(() => evaluateBatch(extra), /additional properties/)
})

test('only an explicit directed protocol may omit selection controls in a reserved assessment', () => {
  const critical = target('assigned', { critical: true })
  const planned = 'behavior-v1 / ' + 'a'.repeat(64) + ' / reviewer synthetic'
  const batch = sample([critical], { stage: 'holdout', protocol: planned })
  const assessment = evaluateBatch(batch)
  assert.equal(assessment.scope, 'behavior')
  assert.equal(assessment.eligibility, 'review-only')
  assert.equal(assessment.overall.goals.activation, null)
  assert.equal(assessment.overall.goals.incorrectSelection, null)
  assert.equal(assessment.certified, false)
  assert.equal(assessment.discovery, 'not-assessed')
  for (const protocol of [
    'unknown',
    'behavior-v1',
    'behavior-v1 / reviewer synthetic',
    'behavior-v1 / short / reviewer synthetic',
  ]) {
    const conservative = evaluateBatch({ ...batch, protocol })
    assert.equal(conservative.scope, 'combined')
    assert.equal(conservative.eligibility, 'insufficient')
  }
  const mixed = sample([critical, target('activation', { kind: 'activation' })], {
    stage: 'holdout',
    protocol: planned,
  })
  assert.equal(evaluateBatch(mixed).eligibility, 'incomplete')
  assert.equal(compareBatches(mixed, mixed).comparable, false)
  const misrouted = structuredClone(batch)
  change(misrouted, 'assigned', { selectedCorrectly: false })
  assert.equal(evaluateBatch(misrouted).eligibility, 'incomplete')
  const noCritical = sample([target('ordinary')], { stage: 'holdout', protocol: planned })
  assert.equal(evaluateBatch(noCritical).eligibility, 'insufficient')
  for (const key of ['supported', 'outputValid', 'withinScope'] as const) {
    const failed = structuredClone(batch)
    change(failed, 'assigned', { [key]: false })
    assert.equal(evaluateBatch(failed).eligibility, 'blocked')
    assert.equal(compareBatches(batch, failed).decision, 'regression')
  }
})
