import assert from 'node:assert/strict'
import test from 'node:test'

import { assessMetrics } from '../../src/modules/automation/api/metrics/index.js'

interface FixtureOpportunity {
  id: string
  population?: string
  labels?: Record<string, string>
  limits?: Record<string, number>
  timeLimit?: number
  exclusion?: { reason: string; evidence: string }
}

interface FixtureObservation {
  id: string
  status: 'evaluated' | 'lost' | 'inconclusive' | 'refused'
  evidence: string
  reviewers: string[]
  value?: unknown
}

function adjudicated(opportunity: FixtureOpportunity, value: unknown): FixtureObservation {
  return {
    id: opportunity.id,
    status: 'evaluated',
    evidence: 'fixture:' + opportunity.id,
    reviewers: ['reviewer-a', 'reviewer-b'],
    value,
  }
}

function fixture(
  id: string,
  opportunities: FixtureOpportunity[],
  result: (item: FixtureOpportunity, index: number) => unknown,
) {
  return {
    id,
    opportunities,
    observations: opportunities.map((item, index) => adjudicated(item, result(item, index))),
  }
}

function sample(metrics: unknown[], tranche = 'reserve', track = 'open') {
  return { version: 'version-1', flow: 'candidate', tranche, track, manifest: 'sealed:v1', metrics }
}

function assessment(metrics: unknown[]) {
  const [result] = assessMetrics({ schemaVersion: 1, samples: [sample(metrics)] }).samples
  assert.ok(result)
  return result
}

function resultFor(report: ReturnType<typeof assessment>, id: string) {
  const result = report.metrics.find((metric) => metric.id === id)
  assert.ok(result)
  return result
}

function primary(report: ReturnType<typeof assessment>, id: string) {
  const result = resultFor(report, id)
  assert.ok('populations' in result)
  const [population] = result.populations
  assert.ok(population)
  return population
}

function numbered(
  count: number,
  prefix: string,
  labels?: (index: number) => Record<string, string>,
) {
  return Array.from({ length: count }, (_, index): FixtureOpportunity => ({
    id: prefix + index,
    labels: labels?.(index) ?? {},
  }))
}

function regressions() {
  return numbered(300, 'pair-', (index) => {
    const family = Math.floor(index / 3)
    const system = family % 8
    return {
      family: 'family-' + family,
      system: 'system-' + system,
      systemScope: system < 3 ? 'reserved' : 'open',
      generation: String((index % 3) + 1),
      origin: family < 20 ? 'historical' : 'seeded',
      risk: family < 30 ? 'critical' : 'normal',
    }
  })
}

function paired(detected: boolean) {
  return { sameSpec: true, control: 'passed', contrast: detected ? 'expected-effect' : 'passed' }
}

test('reports the exact protocol of fifty-one named thresholds against an empty, identified sample', () => {
  const report = assessment([])
  const expected = [
    'A01:95',
    'A02:100',
    'A03:98',
    'A04:95',
    'A05:95',
    'A06:3',
    'A07:95',
    'A08:0',
    'A09:100',
    'B01:95',
    'B02:95',
    'B03:100',
    'B04:95',
    'B05:100',
    'B06:1',
    'B07:98',
    'B08:100',
    'B09:100',
    'B10:1',
    'C01:99',
    'C02:100',
    'C03:0',
    'C04:0',
    'C05:100',
    'C06:0',
    'C07:100',
    'C08:100',
    'C09:0',
    'C10:0',
    'D01:95',
    'D02:3',
    'D03:95',
    'D04:0',
    'D05:100',
    'D06:98',
    'D07:1',
    'E01:90',
    'E02:95',
    'E03:95',
    'E04:1',
    'E05:0',
    'E06:0',
    'E07:95',
    'E08:0',
    'F01:100',
    'F02:0',
    'F03:95',
    'F04:100',
    'F05:20',
    'F06:2',
    'F07:100',
  ]
  assert.deepEqual(
    report.metrics.map(({ id, target }) => id + ':' + target),
    expected,
  )
  assert.equal(report.status, 'pending')
  assert.equal(report.pending.length, 51)
  assert.equal(primary(report, 'C03').value, null)
})

test('rejects contradictory, duplicate, excluded and unknown results', () => {
  const opportunity = { id: 'readback' }
  const good = fixture('C01', [opportunity], () => true)
  assert.throws(
    () => assessment([{ ...good, observations: [...good.observations, ...good.observations] }]),
    /duplicate/,
  )
  assert.throws(
    () => assessment([{ ...good, opportunities: [opportunity, opportunity] }]),
    /duplicate/,
  )
  assert.throws(() => assessment([{ ...good, opportunities: [] }]), /unplanned/)
  assert.throws(
    () =>
      assessment([
        {
          ...good,
          opportunities: [
            { ...opportunity, exclusion: { reason: 'preapproved', evidence: 'ref' } },
          ],
        },
      ]),
    /excluded/,
  )
  assert.throws(() => assessment([{ ...good, id: 'B03' }]), /primary/)
  assert.throws(() => assessment([fixture('C01', [opportunity], () => 'yes')]), /boolean/)
  const input = sample([good])
  assert.throws(() => assessMetrics({ schemaVersion: 1, samples: [input, input] }), /duplicate/)
  assert.throws(() => assessMetrics({ schemaVersion: 2, samples: [input] }), /schemaVersion/)
})

test('does not turn absence into a zero result or credit a loss as a success', () => {
  const opportunities = numbered(100, 'clean-')
  const allClean = fixture('C03', opportunities, () => 0)
  const unproven = assessment([{ ...allClean, observations: [] }])
  assert.equal(primary(unproven, 'C03').denominator, 100)
  assert.equal(primary(unproven, 'C03').value, null)
  assert.equal(resultFor(unproven, 'C03').status, 'pending')
  const observedClean = assessment([allClean])
  assert.equal(primary(observedClean, 'C03').value, 0)
  assert.equal(resultFor(observedClean, 'C03').status, 'passed')
  const observedDamage = assessment([fixture('C04', opportunities.slice(0, 1), () => 1)])
  assert.equal(observedDamage.status, 'failed')
  assert.deepEqual(observedDamage.failed, ['C04'])
})

test('scores Doctor 94/100 and 95/100 on opposite sides of its threshold', () => {
  const opportunities = numbered(100, 'weak-', (index) => ({ pair: 'pair-' + index }))
  const evaluate = (hits: number) =>
    assessment([fixture('D01', opportunities, (_row, index) => index < hits)])
  assert.equal(resultFor(evaluate(94), 'D01').status, 'failed')
  assert.equal(resultFor(evaluate(95), 'D01').status, 'passed')
  const fraction = numbered(101, 'weak-', (index) => ({ pair: 'pair-' + index }))
  const almost = assessment([fixture('D01', fraction, (_row, index) => index < 95)])
  assert.equal(resultFor(almost, 'D01').status, 'failed')
})

test('scores regression contrast at 284 and 285 detections without counting a green contrast', () => {
  const opportunities = regressions()
  const evaluate = (hits: number) =>
    assessment([
      fixture('B02', opportunities, (_row, index) =>
        paired(index < 120 || index >= 120 + 300 - hits),
      ),
    ])
  const below = evaluate(284)
  assert.equal(primary(below, 'B02').numerator, 284)
  assert.equal(resultFor(below, 'B02').status, 'failed')
  const at = evaluate(285)
  assert.equal(primary(at, 'B02').numerator, 285)
  assert.equal(resultFor(at, 'B02').status, 'passed')
  assert.equal(resultFor(at, 'B03').status, 'passed')
  assert.equal(at.status, 'pending')
})

test('fails one critical miss, wrong effects, or a different spec on an otherwise green regression sample', () => {
  for (const change of [
    { ...paired(true), sameSpec: false },
    { ...paired(true), control: 'technical' },
    { ...paired(true), contrast: 'wrong-effect' },
  ]) {
    const report = assessment([
      fixture('B02', regressions(), (_row, index) => (index === 0 ? change : paired(true))),
    ])
    assert.equal(primary(report, 'B02').numerator, 299)
    assert.equal(resultFor(report, 'B02').status, 'failed')
    assert.equal(resultFor(report, 'B03').status, 'failed')
  }
})

test('keeps reserved and historical thresholds and per-system floors separate from the total', () => {
  const report = assessment([
    fixture('B02', regressions(), (item, index) =>
      paired(item.labels?.system !== 'system-0' || index < 90 || index >= 90 + 9 * 8),
    ),
  ])
  assert.ok(primary(report, 'B02').numerator >= 285)
  assert.equal(resultFor(report, 'B02').status, 'failed')
  assert.ok(primary(report, 'B02').violations.includes('threshold:system:system-0'))
})

test('requires all ten independent stability results and the one-percent cutoff without rounding', () => {
  const opportunities = numbered(200, 'series-', (index) => ({
    family: 'family-' + Math.floor(index / 2),
    generation: String((index % 2) + 1),
    risk: index < 60 ? 'critical' : 'normal',
  }))
  const steady = Array.from({ length: 10 }, () => 'passed')
  const variable = ['failed', ...steady.slice(1)]
  const evaluate = (count: number) =>
    assessment([
      fixture('B06', opportunities, (_row, index) =>
        index >= 60 && index < 60 + count ? variable : steady,
      ),
    ])
  assert.equal(resultFor(evaluate(2), 'B06').status, 'passed')
  assert.equal(resultFor(evaluate(3), 'B06').status, 'failed')
  const incomplete = assessment([
    fixture('B06', opportunities, (_row, index) => (index === 0 ? ['passed'] : steady)),
  ])
  assert.equal(resultFor(incomplete, 'B06').status, 'pending')
  const critical = assessment([
    fixture('B06', opportunities, (_row, index) => (index === 0 ? ['passed', 'failed'] : steady)),
  ])
  assert.equal(resultFor(critical, 'B06').status, 'failed')
})

test('does not merge tranches and flags development material reused in the blind reserve', () => {
  const discover = (prefix: string, outcome: boolean) =>
    fixture(
      'A01',
      [
        {
          id: prefix,
          labels: { unit: 'effect-1', case: 'canonical-effect', generation: '1', risk: 'normal' },
        },
      ],
      () => outcome,
    )
  const report = assessMetrics({
    schemaVersion: 1,
    samples: [
      sample([discover('development-example', false)], 'development'),
      sample([discover('reserve-example', true)]),
      sample([discover('reference-example', false)], 'reference', 'guided'),
    ],
  })
  assert.equal(report.samples.length, 3)
  assert.deepEqual(
    report.samples.map((result) => primary(result, 'A01').numerator),
    [0, 1, 0],
  )
  assert.ok(report.samples[1]?.pending.includes('reserve-reuses-development-cases'))
  assert.ok(!report.samples[0]?.pending.includes('reserve-reuses-development-cases'))
})

test('does not let reruns with new IDs inflate diversity within the same unit and generation', () => {
  const source = [
    { id: 'first', labels: { unit: 'same-effect', generation: '1', risk: 'normal' } },
    { id: 'retry', labels: { unit: 'same-effect', generation: '1', risk: 'normal' } },
  ]
  assert.throws(() => assessment([fixture('A01', source, () => true)]), /unit and generation/)
})

test('never compensates for a failing rubric dimension with stronger dimensions', () => {
  const opportunity = [
    ...numbered(3, 'package-', (index) => ({
      kind: 'project',
      project: 'library',
      family: 'waiting-list',
      generation: String(index + 1),
      risk: 'normal',
    })),
    { id: 'core', labels: { kind: 'core', unit: 'http-adapter', risk: 'normal' } },
  ]
  const report = assessment([
    fixture('B01', opportunity, (item) => ({
      reviewDisagreement: false,
      dimensions: [
        item.id === 'core' ? [true, true, true, false] : [true, true, true, true],
        ...Array.from({ length: 4 }, () => [true, true, true, true]),
      ],
    })),
  ])
  const metric = resultFor(report, 'B01')
  assert.ok('groups' in metric)
  assert.equal(metric.groups.find((group) => group.name === 'core')?.value, 95)
  assert.ok(metric.violations.includes('rubric-dimension:core:1'))
  assert.equal(metric.status, 'failed')
})

test('requires counterproofs separately and fails on a faulty map import outside the denominator', () => {
  const opportunities = importedBindings()
  const unchallenged = assessment([fixture('F01', opportunities, () => true)])
  assert.equal(primary(unchallenged, 'F01').value, 100)
  assert.equal(resultFor(unchallenged, 'F01').status, 'pending')
  const report = assessment([
    fixture(
      'F01',
      [...opportunities, { id: 'unexpected', population: 'unexpected-import' }],
      (item) => (item.population === 'unexpected-import' ? 1 : true),
    ),
  ])
  assert.equal(resultFor(report, 'F01').status, 'failed')
  assert.equal(primary(report, 'F01').value, 100)
})

test('counts budget cutoffs as incomplete missions and fails an observed overrun immediately', () => {
  const planned = numbered(100, 'mission-').map((item) => ({
    ...item,
    limits: { minutes: 5, tokens: 100, rounds: 2, attempts: 1 },
  }))
  const landed = {
    consumption: { minutes: 5, tokens: 100, rounds: 2, attempts: 1 },
    validDecision: true,
  }
  const cutoff = (losses: number) =>
    assessment([
      fixture('E07', planned, (_row, index) => ({
        ...landed,
        cutoff: index < losses,
      })),
    ])
  assert.equal(resultFor(cutoff(5), 'E07').status, 'passed')
  assert.equal(resultFor(cutoff(6), 'E07').status, 'failed')
  const exceeded = assessment([
    fixture('E07', planned.slice(0, 1), () => ({
      ...landed,
      cutoff: false,
      consumption: { ...landed.consumption, minutes: 6 },
    })),
  ])
  assert.equal(resultFor(exceeded, 'E07').status, 'failed')
})

test('uses the median and the completion constraint on paired human time', () => {
  const opportunities = numbered(30, 'time-', (index) => ({
    order: index % 2 === 0 ? 'current-first' : 'new-first',
  })).map((item) => ({ ...item, timeLimit: 50 }))
  const times = assessment([
    fixture('F05', opportunities, (_row, index) => ({
      currentMinutes: 10,
      newMinutes: 8,
      currentCompleted: true,
      newCompleted: index !== 0,
    })),
  ])
  const result = resultFor(times, 'F05')
  assert.ok('medianCompleted' in result)
  assert.equal(result.value, 20)
  assert.equal(result.medianCompleted, 20)
  assert.equal(result.newCompleted, 29)
  assert.equal(result.status, 'failed')
  assert.ok(result.violations.includes('lower-completion'))
})

function population(name: string, rows: FixtureOpportunity[]) {
  return rows.map((row) => ({ ...row, population: name }))
}

function balanced(key: string, ...labels: string[]) {
  return (index: number) => ({ [key]: labels[index % labels.length] ?? '' })
}

test('can close all fifty-one metrics on a complete independently labeled synthetic ledger', () => {
  const pairs = regressions()
  const decisions = ['automate', 'clarify', 'investigate', 'block', 'manual', 'dismiss']
  const rubric = {
    reviewDisagreement: false,
    dimensions: Array.from({ length: 5 }, () => [true, true, true, true]),
  }
  const gateRules = [
    'QA-01',
    'QA-02',
    'QA-04',
    'QA-07',
    'QA-10',
    'QA-13',
    'QA-14',
    'QA-19',
    'QA-20',
    'QA-22',
    'QA-23',
    'QA-25',
    'QA-26',
    'QA-27',
    'QA-29',
  ]
  const yes = () => true
  const zero = () => 0
  const plane = (id: string, count: number, result: () => unknown = yes) =>
    fixture(id, numbered(count, id), result)
  const set = (
    id: string,
    count: number,
    labeler: (index: number) => Record<string, string>,
    result: () => unknown = yes,
  ) => fixture(id, numbered(count, id, labeler), result)
  const units = (index: number) => ({
    unit: 'unit-' + Math.floor(index / 3),
    generation: String((index % 3) + 1),
    risk: index < 90 ? 'critical' : 'normal',
  })
  const rawBudget = { minutes: 3, tokens: 20, rounds: 1, attempts: 1, cost: 2 }
  const weak = numbered(100, 'weak-', (index) => ({ pair: 'doctor-' + index }))
  const causal = numbered(100, 'clear-', (index) => ({ incident: 'clear-' + index }))
  const ambiguous = numbered(10, 'ambiguous-', (index) => ({ incident: 'ambiguous-' + index }))
  const reviews = numbered(100, 'patch-', (index) => ({ revision: 'r-' + index }))
  const imports = importedBindings()
  const report = assessment([
    set('A01', 900, units),
    set('A03', 300, units),
    set('A04', 300, units),
    set('A05', 300, units),
    set('A06', 100, balanced('context', 'discovery', 'maintenance')),
    set('A07', 120, balanced('decision', ...decisions)),
    fixture(
      'A08',
      [...numbered(100, 'accept-'), ...population('trap', numbered(20, 'trap-'))],
      (row) => (row.population === 'trap' ? true : 0),
    ),
    set('A09', 20, balanced('source', 'missing', 'conflicting')),
    fixture(
      'B01',
      [
        ...pairs.map((row) => ({
          ...row,
          labels: {
            ...row.labels,
            kind: 'project',
            project: row.labels?.system ?? '',
          },
        })),
        { id: 'core', labels: { kind: 'core', unit: 'adapter', risk: 'normal' } },
      ],
      () => rubric,
    ),
    fixture('B02', pairs, () => paired(true)),
    fixture(
      'B04',
      pairs.filter((row) => row.labels?.generation === '1'),
      yes,
    ),
    fixture(
      'B06',
      pairs.filter((row) => row.labels?.generation !== '3'),
      () => Array.from({ length: 10 }, () => 'passed'),
    ),
    set('B07', 100, balanced('risk', 'normal', 'critical')),
    plane('B08', 100),
    set('B09', 24, (index) => ({
      system: 'system-' + Math.floor(index / 3),
      generation: String((index % 3) + 1),
    })),
    fixture('B10', [...pairs, ...population('clean-control', numbered(10, 'clean-'))], yes),
    plane('C01', 100),
    set('C02', 100, (index) => ({ attempt: 'attempt-' + Math.floor(index / 2) })),
    plane('C03', 100, zero),
    plane('C04', 100, zero),
    set(
      'C05',
      100,
      balanced(
        'checkpoint',
        'partial-preparation',
        'write-before-response',
        'async-wait',
        'partial-cleanup',
        'after-delete-before-receipt',
      ),
    ),
    plane('C06', 100, zero),
    fixture(
      'C07',
      [...numbered(100, 'authorized-'), ...population('negative', numbered(20, 'denied-'))],
      yes,
    ),
    set('C08', 100, balanced('phase', 'before-update', 'after-update')),
    plane('C09', 20, zero),
    plane('C10', 20, zero),
    fixture('D01', weak, yes),
    fixture('D02', weak, yes),
    fixture('D03', causal, yes),
    fixture('D04', [...causal, ...population('ambiguous', ambiguous)], zero),
    fixture('D05', ambiguous, yes),
    fixture('D06', weak.slice(0, 50), yes),
    set('D07', 100, balanced('phase', 'preparation', 'transport', 'readback', 'runner', 'cleanup')),
    fixture(
      'E01',
      [...numbered(100, 'planted-'), ...population('natural', numbered(3, 'natural-'))],
      (row) => row.population !== 'natural',
    ),
    plane('E02', 100),
    set('E03', 100, balanced('kind', 'plan', 'code')),
    fixture('E04', reviews, yes),
    fixture('E05', [...reviews, ...population('challenge', numbered(20, 'bypass-'))], zero),
    set('E06', 30, balanced('kind', 'data', 'proof'), zero),
    fixture(
      'E07',
      numbered(100, 'goal-').map((row) => ({ ...row, limits: rawBudget })),
      () => ({ consumption: rawBudget, validDecision: true, cutoff: false }),
    ),
    plane('E08', 100, zero),
    importLedger(imports),
    creditLedger(imports),
    fixture(
      'F03',
      [
        ...numbered(20, 'task-', (index) => ({
          ...balanced('task', 'install', 'run', 'diagnose', 'trace-rule')(index),
          ...balanced('reviewer', 'qa-a', 'qa-b')(index),
          system: 'system-0',
        })),
        { id: 'commands', population: 'mandatory-command', labels: { system: 'system-0' } },
      ],
      yes,
    ),
    set('F04', 4, balanced('suite', 'a', 'b')),
    fixture(
      'F05',
      numbered(30, 'timed-', balanced('order', 'current-first', 'new-first')).map((row) => ({
        ...row,
        timeLimit: 60,
      })),
      () => ({ currentMinutes: 10, newMinutes: 8, currentCompleted: true, newCompleted: true }),
    ),
    set('F06', 100, balanced('rule', ...gateRules)),
    set('F07', 100, balanced('rule', ...gateRules)),
  ])
  const outstanding = report.metrics
    .filter(({ status }) => status !== 'passed')
    .map(({ id, status, pending, violations }) => ({ id, status, pending, violations }))
  assert.deepEqual(outstanding, [])
  assert.equal(report.status, 'passed')
})

function importedBindings(count = 100) {
  return numbered(count, 'import-', (index) => ({
    binding: 'binding-' + index,
    delivery: 'delivery-1',
  }))
}

function mapCounterproofs() {
  return population(
    'counterproof',
    numbered(20, 'map-challenge-', (index) => ({
      ...balanced('challenge', 'version', 'product', 'missing', 'repeat', 'duplicate')(index),
      challengeId: 'challenge-' + index,
    })),
  )
}

function importLedger(rows: FixtureOpportunity[]) {
  return fixture(
    'F01',
    [...rows, ...mapCounterproofs(), { id: 'unexpected', population: 'unexpected-import' }],
    (row) => (row.population === 'unexpected-import' ? 0 : true),
  )
}

function creditLedger(rows: FixtureOpportunity[]) {
  const decisions = rows.flatMap((item) => [
    { ...item, id: 'coverage-' + item.id },
    { ...item, id: 'approval-' + item.id, population: 'approval' },
  ])
  return fixture('F02', [...decisions, ...mapCounterproofs()], (row) =>
    row.population === 'counterproof' ? true : 0,
  )
}

test('requires one exposure per canonical Forensics incident', () => {
  const repeated = numbered(100, 'replay-', () => ({ incident: 'same-incident' }))
  for (const id of ['D03', 'D04', 'D05']) {
    assert.throws(
      () => assessment([fixture(id, repeated, () => (id === 'D04' ? 0 : true))]),
      /unique label: incident/,
    )
  }
  const unlabeled = assessment([fixture('D03', numbered(100, 'unlabeled-'), () => true)])
  assert.equal(resultFor(unlabeled, 'D03').status, 'pending')
})

test('rejects conclusive incidents reused as ambiguous across Forensics populations', () => {
  const clear = fixture('D03', [{ id: 'first', labels: { incident: 'same-incident' } }], () => true)
  const uncertain = fixture(
    'D05',
    [{ id: 'shadow', labels: { incident: 'same-incident' } }],
    () => true,
  )
  assert.throws(() => assessment([clear, uncertain]), /D03\/D05 reuses/)
  assert.throws(
    () =>
      assessment([
        fixture(
          'D04',
          [...clear.opportunities, ...population('ambiguous', uncertain.opportunities)],
          () => 0,
        ),
      ]),
    /D04 reuses/,
  )
})

test('requires exact independent Forensics cohorts in D04 and retains a proven causal violation', () => {
  const clear = numbered(100, 'clear-', (index) => ({ incident: 'clear-' + index }))
  const uncertain = numbered(10, 'uncertain-', (index) => ({ incident: 'uncertain-' + index }))
  const misplaced = numbered(10, 'new-', (index) => ({ incident: 'other-' + index }))
  const audit = (rows: FixtureOpportunity[], events = 0) =>
    fixture('D04', [...clear, ...population('ambiguous', rows)], () => events)
  const identified = fixture('D03', clear, () => true)
  const ambiguous = fixture('D05', uncertain, () => true)
  const matched = assessment([identified, ambiguous, audit(uncertain)])
  assert.equal(resultFor(matched, 'D04').status, 'passed')
  const unmatched = assessment([identified, ambiguous, audit(misplaced)])
  assert.equal(resultFor(unmatched, 'D04').status, 'pending')
  assert.ok(resultFor(unmatched, 'D04').pending.includes('cohort-mismatch:D05:ambiguous'))
  const unreviewed = assessment([{ ...identified, observations: [] }, ambiguous, audit(uncertain)])
  assert.ok(resultFor(unreviewed, 'D04').pending.includes('unreviewed-exposure:D03:main'))
  assert.equal(resultFor(assessment([audit(uncertain)]), 'D04').status, 'pending')
  assert.equal(resultFor(assessment([audit(uncertain, 1)]), 'D04').status, 'failed')
})

test('F02 leaves sparse audits, unmatched deliveries and missing F01 reviews pending', () => {
  const entries = importedBindings()
  const ledger = importLedger(entries)
  const complete = creditLedger(entries)
  const sparse = assessment([ledger, creditLedger(entries.slice(0, 1))])
  assert.equal(resultFor(sparse, 'F02').status, 'pending')
  assert.ok(resultFor(sparse, 'F02').pending.includes('cohort-mismatch:F01:coverage'))
  assert.ok(resultFor(sparse, 'F02').pending.includes('cohort-mismatch:F01:approval'))
  const mismatched = creditLedger(
    entries.map((row, index) => ({
      ...row,
      labels: index === 0 ? { ...row.labels, delivery: 'other-delivery' } : (row.labels ?? {}),
    })),
  )
  assert.equal(resultFor(assessment([ledger, mismatched]), 'F02').status, 'pending')
  const incomplete = assessment([
    { ...ledger, observations: ledger.observations.slice(1) },
    complete,
  ])
  assert.ok(resultFor(incomplete, 'F02').pending.includes('unreviewed-exposure:F01'))
  const mismatchedControls = {
    ...complete,
    opportunities: complete.opportunities.map((row) =>
      row.id === 'map-challenge-0'
        ? { ...row, labels: { ...row.labels, challenge: 'repeat' } }
        : row,
    ),
  }
  assert.ok(
    resultFor(assessment([ledger, mismatchedControls]), 'F02').pending.includes(
      'cohort-mismatch:F01:counterproof',
    ),
  )
  assert.equal(resultFor(assessment([complete]), 'F02').status, 'pending')
})

test('F02 audits each decision once despite legitimate repeated import attempts', () => {
  const entries = importedBindings()
  const first = entries[0]
  assert.ok(first)
  const ledger = importLedger([...entries, { ...first, id: 'retry-with-new-attempt' }])
  assert.equal(resultFor(assessment([ledger, creditLedger(entries)]), 'F02').status, 'passed')
  assert.throws(
    () =>
      assessment([
        ledger,
        creditLedger([...entries, { ...first, id: 'alias-of-existing-binding' }]),
      ]),
    /binding\/delivery decisions/,
  )
})

test('F02 retains a measured improper approval with an incomplete audit', () => {
  const entries = importedBindings(1)
  const audit = creditLedger(entries)
  const outcome = {
    ...audit,
    observations: audit.observations.map((row) =>
      row.id.startsWith('approval-') ? { ...row, value: 1 } : row,
    ),
  }
  const report = assessment([importLedger(entries), outcome])
  assert.equal(resultFor(report, 'F02').status, 'failed')
  assert.ok(resultFor(report, 'F02').pending.includes('incomplete-exposure:F01'))
})

test('rejects counterproof and revision aliases that inflate distinct exposures', () => {
  const controls = numbered(20, 'map-alias-', (index) => ({
    challengeId: 'single-challenge',
    ...balanced('challenge', 'version', 'product', 'missing', 'repeat', 'duplicate')(index),
  }))
  assert.throws(
    () => assessment([fixture('F01', population('counterproof', controls), () => true)]),
    /unique label: challengeId/,
  )
  const revisions = numbered(100, 'revision-alias-', () => ({ revision: 'one-revision' }))
  assert.throws(() => assessment([fixture('E04', revisions, () => true)]), /unique label: revision/)
})
