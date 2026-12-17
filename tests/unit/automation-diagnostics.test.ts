import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { digest } from '../../src/core/shared/hash.js'
import { reconcile } from '../../src/modules/automation/diagnostics/attempts.js'
import { diagnoseDoctor } from '../../src/modules/automation/diagnostics/doctor.js'
import { diagnoseForensics } from '../../src/modules/automation/diagnostics/forensics.js'
import { diagnosticsCommand } from '../../src/modules/automation/diagnostics/index.js'
import type {
  Attempt,
  Batch,
  Checkpoint,
  Comparison,
  DoctorInput,
  ForensicsInput,
  Observation,
  ObservedValue,
  Operand,
  Scope,
  Subject,
  Terminal,
  Trace,
  TraceEvent,
} from '../../src/modules/automation/diagnostics/types.js'

const scope: Scope = {
  organization: 'example',
  product: 'demo-store',
  environment: 'isolated-local',
  project: 'checkout-suite',
  profile: 'default',
  testRevision: 'spec-a',
}
const quote: Subject = { stage: 'api', target: 'checkout-quote', field: 'shippingCents' }
const badge: Subject = { stage: 'ui', target: 'cart-summary.shipping', field: 'text' }
const status: Subject = { stage: 'api', target: 'checkout-quote', field: 'httpStatus' }
const reference = { source: 'requirements/FREE-SHIPPING#threshold', revision: 'v3' }

function attempt(run = 'run-1', repeat = 0, retry = 0): Attempt {
  return { run, caseId: 'SHIP-01', repeat, retry }
}

function observation(sequence: number, subject: Subject, value: ObservedValue): Observation {
  return { kind: 'observation', sequence, subject, value }
}

function comparison(
  sequence: number,
  actual: number,
  expected: Operand = { kind: 'literal', value: 0 },
): Comparison {
  return { kind: 'comparison', sequence, actual, expected }
}

function trace(
  events: TraceEvent[] = [observation(1, quote, 0), comparison(2, 1)],
  terminal: Terminal = { kind: 'passed' },
  delivery = 'reference-delivery',
  identity = attempt(),
): Trace {
  return { scope, delivery, attempt: identity, events, terminal }
}

function batch(trace: Trace): Batch {
  return { scope, delivery: trace.delivery, expected: [trace.attempt], traces: [trace] }
}

function doctorInput(
  baseline = trace(),
  contrast = trace(
    [observation(1, quote, 1500), comparison(2, 1)],
    { kind: 'failed', sequence: 2 },
    'defect-delivery',
    attempt('run-2'),
  ),
  effect: Checkpoint = { subject: quote, expected: 0 },
): DoctorInput {
  return { schema: 1, reference, effect, baseline: batch(baseline), contrast: batch(contrast) }
}

test('Doctor flags a central failure on the control and success on the defective build without flipping the pair', () => {
  const pair = doctorInput()
  const reversed = diagnoseDoctor({ ...pair, baseline: pair.contrast, contrast: pair.baseline })
  assert.equal(reversed.verdict, 'inconclusive')
  assert.partialDeepStrictEqual(reversed.pairs[0], { reason: 'reversed-control' })
  const interrupted = trace([], { kind: 'interrupted', code: 'offline' }, 'interruption')
  const incomplete = diagnoseDoctor(doctorInput(interrupted, trace()))
  assert.notEqual(Reflect.get(incomplete.pairs[0] ?? {}, 'reason'), 'reversed-control')
})

test('Doctor demonstrates the same exact behavioral assertion on both versions', () => {
  const diagnosis = diagnoseDoctor(doctorInput())
  assert.equal(diagnosis.verdict, 'demonstrated')
  const [pair] = diagnosis.pairs
  assert.equal(pair?.verdict, 'demonstrated')
  assert.ok(pair?.verdict === 'demonstrated')
  assert.equal(pair.baselineComparison.actual.value, 0)
  assert.equal(pair.contrastComparison.actual.value, 1500)
  assert.equal(pair.contrastComparison.expected, 0)
  assert.equal(pair.contrastComparison.comparison.sequence, 2)
})

test('Doctor identifies HTTP success despite a demonstrated wrong value', () => {
  const readStatus = observation(1, status, 200)
  const checkStatus = comparison(3, 1, { kind: 'literal', value: 200 })
  const baseline = trace([readStatus, observation(2, quote, 0), checkStatus])
  const contrast = trace(
    [readStatus, observation(2, quote, 1500), checkStatus],
    { kind: 'passed' },
    'wrong-price',
  )
  const diagnosis = diagnoseDoctor(doctorInput(baseline, contrast))
  assert.equal(diagnosis.verdict, 'weakened')
  const [pair] = diagnosis.pairs
  assert.equal(pair?.verdict, 'weakened')
  assert.ok(pair?.verdict === 'weakened')
  assert.equal(pair.reason, 'transport-only')
  assert.equal(pair.contrastValue.value, 1500)
})

test('Doctor distinguishes text on the wrong visible target from the intended effect', () => {
  const other = { ...badge, target: 'promotion-banner' }
  const baseline = trace([
    observation(1, badge, 'Free'),
    observation(2, other, 'Free'),
    comparison(3, 2, { kind: 'literal', value: 'Free' }),
  ])
  const contrast = trace(
    [observation(1, badge, '$15'), ...baseline.events.slice(1)],
    { kind: 'passed' },
    'wrong-text',
  )
  const diagnosis = diagnoseDoctor(
    doctorInput(baseline, contrast, { subject: badge, expected: 'Free' }),
  )
  assert.equal(diagnosis.verdict, 'weakened')
  const [pair] = diagnosis.pairs
  assert.equal(pair?.verdict, 'weakened')
  assert.ok(pair?.verdict === 'weakened' && 'comparison' in pair)
  assert.equal(pair.reason, 'wrong-target')
  assert.deepEqual(pair.comparison.actual.subject, other)
  assert.equal(pair.contrastValue.value, '$15')
})

test('Doctor identifies an expected value copied from the same product observation', () => {
  const copied = comparison(2, 1, { kind: 'observed', sequence: 1 })
  const baseline = trace([observation(1, quote, 0), copied])
  const contrast = trace([observation(1, quote, 1500), copied], { kind: 'passed' }, 'wrong-price')
  const diagnosis = diagnoseDoctor(doctorInput(baseline, contrast))
  assert.equal(diagnosis.verdict, 'weakened')
  assert.equal(
    diagnosis.pairs[0]?.verdict === 'weakened' && diagnosis.pairs[0].reason,
    'observed-expectation',
  )
})

test('Doctor requires concrete contrasting values despite a failed transport or a passed summary', () => {
  const interrupted = trace(
    [observation(1, status, 503)],
    { kind: 'interrupted', code: 'HTTP_503' },
    'unavailable',
  )
  const silent = trace([], { kind: 'passed' }, 'unavailable')
  const identical = trace(
    [observation(1, quote, 0), comparison(2, 1)],
    { kind: 'passed' },
    'unavailable',
  )
  for (const contrast of [interrupted, silent, identical]) {
    const diagnosis = diagnoseDoctor(doctorInput(trace(), contrast))
    assert.equal(diagnosis.verdict, 'inconclusive')
    assert.deepEqual(diagnosis.pairs, [
      {
        verdict: 'inconclusive',
        reason: 'effect-contrast-unproven',
        baselineTraceIndex: 0,
        contrastTraceIndex: 0,
      },
    ])
  }
})

test('Doctor distinguishes a recorded missing field from a missing capture', () => {
  const contrast = trace(
    [observation(1, quote, { kind: 'missing' }), comparison(2, 1)],
    { kind: 'failed', sequence: 2 },
    'missing-price',
  )
  const diagnosis = diagnoseDoctor(doctorInput(trace(), contrast))
  assert.equal(diagnosis.verdict, 'demonstrated')
  const [pair] = diagnosis.pairs
  assert.ok(pair?.verdict === 'demonstrated')
  assert.deepEqual(pair.contrastComparison.actual.value, { kind: 'missing' })
  assert.equal(pair.contrastComparison.expected, 0)
})

test('Doctor refuses to credit a failure raised outside the main comparison', () => {
  const contrast = trace(
    [
      observation(1, quote, 1500),
      observation(2, status, 503),
      comparison(3, 2, { kind: 'literal', value: 200 }),
    ],
    { kind: 'failed', sequence: 3 },
    'wrong-price',
  )
  const diagnosis = diagnoseDoctor(doctorInput(trace(), contrast))
  assert.equal(diagnosis.verdict, 'inconclusive')
  const [pair] = diagnosis.pairs
  assert.equal(pair?.verdict === 'inconclusive' && pair.reason, 'failed-outside-effect')
})

test('Doctor refuses contrast from another profile or an unpaired retry', () => {
  const profile = doctorInput()
  profile.contrast.scope = { ...scope, profile: 'other-profile' }
  profile.contrast.traces = profile.contrast.traces.map((entry) => ({
    ...entry,
    scope: profile.contrast.scope,
  }))
  const diagnosis = diagnoseDoctor(profile)
  assert.equal(diagnosis.verdict === 'inconclusive' && diagnosis.reason, 'incompatible-versions')

  const retry = doctorInput()
  retry.contrast.expected = [attempt('run-2', 0, 1)]
  retry.contrast.traces = retry.contrast.traces.map((entry) => ({
    ...entry,
    attempt: attempt('run-2', 0, 1),
  }))
  const retryDiagnosis = diagnoseDoctor(retry)
  assert.equal(
    retryDiagnosis.verdict === 'inconclusive' && retryDiagnosis.reason,
    'unpaired-attempts',
  )
})

const requested: Checkpoint = {
  subject: { stage: 'request', target: 'checkout-quote', field: 'subtotalCents' },
  expected: 20000,
}
const stored: Checkpoint = {
  subject: { stage: 'persistence', target: 'cart-after-quote', field: 'shippingCents' },
  expected: 0,
}
const checkpoints: Checkpoint[] = [
  requested,
  { subject: quote, expected: 0 },
  stored,
  { subject: badge, expected: 'Free' },
]

function forensicsInput(events: TraceEvent[]): ForensicsInput {
  return { schema: 1, reference, checkpoints, batch: batch(trace(events)) }
}

test('Forensics locates the first discrepant checkpoint with the preceding evidence', () => {
  for (const [index, checkpoint] of checkpoints.entries()) {
    const events = checkpoints.map(({ subject, expected }, position) =>
      observation(position + 1, subject, position >= index ? 'wrong' : expected),
    )
    const diagnosis = diagnoseForensics(forensicsInput(events))
    assert.equal(diagnosis.reconciliation.verdict, 'complete')
    assert.deepEqual(diagnosis.attempts, [
      {
        traceIndex: 0,
        attempt: attempt(),
        verdict: 'divergence',
        checkpoint,
        observed: events[index],
        verified: events.slice(0, index),
      },
    ])
  }
})

test('Forensics withholds the earliest location when earlier evidence is missing, ambiguous or out of order', () => {
  const request = observation(1, requested.subject, requested.expected)
  const later = observation(3, badge, '$15')
  const earlyCases: [TraceEvent[], string][] = [
    [[later], 'checkpoint-missing'],
    [[request, observation(2, requested.subject, 1), later], 'checkpoint-ambiguous'],
    [[observation(1, quote, 0), { ...request, sequence: 2 }, later], 'checkpoint-out-of-order'],
  ]
  for (const [events, reason] of earlyCases) {
    const [result] = diagnoseForensics(forensicsInput(events)).attempts
    assert.equal(result?.verdict, 'inconclusive')
    assert.equal(result?.verdict === 'inconclusive' && result.reason, reason)
  }
})

test('Forensics records that all supplied checkpoints match without declaring a cause', () => {
  const events = checkpoints.map(({ subject, expected }, index) =>
    observation(index + 1, subject, expected),
  )
  const [result] = diagnoseForensics(forensicsInput(events)).attempts
  assert.deepEqual(result, {
    traceIndex: 0,
    attempt: attempt(),
    verdict: 'no-observed-divergence',
    verified: events,
  })
})

test('Forensics retains the first observed divergence before a later technical interruption', () => {
  const events = [observation(1, requested.subject, 20000), observation(2, quote, 1500)]
  const input = forensicsInput(events)
  input.batch.traces = [trace(events, { kind: 'interrupted', code: 'PERSISTENCE_TIMEOUT' })]
  const result = diagnoseForensics(input)
  assert.equal(result.attempts[0]?.verdict, 'divergence')
  assert.deepEqual(result.reconciliation.pendingTraceIndexes, [0])
})

test('Reconciliation retains all attempts across runs, repeats and retries in report order', () => {
  const original = trace()
  const records = Array.from({ length: 100 }, (_, index) =>
    attempt('run-' + Math.floor(index / 20), Math.floor(index / 2) % 10, index % 2),
  )
  const traces = records.toReversed().map((identity) => ({ ...original, attempt: identity }))
  const result = reconcile({ ...batch(original), expected: records, traces })
  assert.equal(result.report.verdict, 'complete')
  assert.equal(result.report.reconciledAttempts, 100)
  assert.deepEqual(
    result.report.attempts.map(({ attempt }) => attempt),
    records.toReversed(),
  )
})

test('Reconciliation distinguishes excluded, conflicting, duplicate, missing, extra and invalid attempts', () => {
  const current = trace()
  const primaryBatch = batch(current)
  const extra = { ...current, attempt: attempt('other-run') }
  const badSequence = trace([observation(2, quote, 0), comparison(2, 2)])
  const missingObservedValue = trace([comparison(1, 2)])
  const contradictoryPass = trace([observation(1, quote, 1500), comparison(2, 1)])
  const contradictoryFailure = trace(current.events, { kind: 'failed', sequence: 2 })
  const wrongFailure = trace(contradictoryPass.events, { kind: 'failed', sequence: 3 })
  const afterFailure = trace([...contradictoryPass.events, observation(3, status, 200)], {
    kind: 'failed',
    sequence: 2,
  })
  const variants: [Trace[], string[], number][] = [
    [[], [], 0],
    [[current, current], ['matched', 'duplicate'], 1],
    [[current, trace([])], ['conflict', 'conflict'], 0],
    [[current, extra], ['matched', 'extra'], 1],
    [[extra], ['extra'], 0],
    [[{ ...current, attempt: attempt('run-1', 1, 0) }], ['extra'], 0],
    [[{ ...current, attempt: attempt('run-1', 0, 1) }], ['extra'], 0],
    [[{ ...current, delivery: 'old-delivery' }], ['historical'], 0],
    [[{ ...current, scope: { ...scope, testRevision: 'old-spec' } }], ['historical'], 0],
    [[{ ...current, scope: { ...scope, profile: 'other' } }], ['historical'], 0],
    [[{ ...current, scope: { ...scope, environment: 'other' } }], ['historical'], 0],
    [[{ ...current, scope: { ...scope, project: 'other' } }], ['historical'], 0],
    [[{ ...current, scope: { ...scope, product: 'other' } }], ['foreign'], 0],
    [[{ ...current, scope: { ...scope, organization: 'other' } }], ['foreign'], 0],
    [[badSequence], ['invalid'], 0],
    [[missingObservedValue], ['invalid'], 0],
    [[contradictoryPass], ['invalid'], 0],
    [[contradictoryFailure], ['invalid'], 0],
    [[wrongFailure], ['invalid'], 0],
    [[afterFailure], ['invalid'], 0],
  ]
  for (const [traces, states, reconciled] of variants) {
    const { report } = reconcile({ ...primaryBatch, traces })
    assert.equal(report.verdict, 'incomplete')
    assert.deepEqual(
      report.attempts.map(({ state }) => state),
      states,
    )
    assert.equal(report.reconciledAttempts, reconciled)
    assert.deepEqual(report.unmatchedExpected, reconciled > 0 ? [] : primaryBatch.expected)
  }
})

test('Reconciliation exposes an unstable retry and a later skipped attempt even with a pass', () => {
  const traces = [
    trace([observation(1, quote, 1500), comparison(2, 1)], { kind: 'failed', sequence: 2 }),
    trace(undefined, undefined, undefined, attempt('run-1', 0, 1)),
    trace([], { kind: 'skipped', code: 'RUNNER_SKIP' }, undefined, attempt('run-1', 1, 0)),
  ]
  const { report } = reconcile({
    scope,
    delivery: 'reference-delivery',
    expected: traces.map(({ attempt }) => attempt),
    traces,
  })
  assert.equal(report.verdict, 'complete')
  assert.deepEqual(report.unstableCases, ['SHIP-01'])
  assert.deepEqual(report.pendingTraceIndexes, [2])
})

test('An empty manifest and duplicate expected identities are incomplete', () => {
  const current = trace()
  const { report: empty } = reconcile({ ...batch(current), expected: [], traces: [] })
  assert.equal(empty.verdict, 'incomplete')
  const { report: duplicate } = reconcile({
    ...batch(current),
    expected: [current.attempt, current.attempt],
  })
  assert.equal(duplicate.verdict, 'incomplete')
  assert.equal(duplicate.reconciledAttempts, 0)
  assert.deepEqual(
    duplicate.duplicateExpectations.map(({ count }) => count),
    [2],
  )
})

test('Forensics never diagnoses an unbound historical or cross-product observation', () => {
  const input = forensicsInput([observation(1, requested.subject, 0)])
  input.batch.traces = [
    { ...trace(), scope: { ...scope, product: 'another-store' } },
    { ...trace(), delivery: 'previous-version' },
  ]
  const result = diagnoseForensics(input)
  assert.equal(result.reconciliation.verdict, 'incomplete')
  assert.deepEqual(result.attempts, [])
})

test('Diagnostics reads a scoped manifest, hashes the input, and rejects an unsupported claim', async (context) => {
  const root = mkdtempSync(join(tmpdir(), 'qa-diagnostics-'))
  context.after(() => rmSync(root, { recursive: true, force: true }))
  const canonical = doctorInput()
  const raw = JSON.stringify(canonical)
  writeFileSync(join(root, 'doctor.json'), raw)
  writeFileSync(join(root, 'forensics.json'), JSON.stringify(forensicsInput([])))
  writeFileSync(join(root, 'unverified.json'), JSON.stringify({ ...canonical, checked: true }))
  writeFileSync(join(root, 'wrong-kind.json'), JSON.stringify({ ...canonical, contrast: {} }))
  const result = await diagnosticsCommand(root, ['doctor', 'doctor.json'])
  assert.equal(result.mode, 'doctor')
  assert.deepEqual(result.input, { file: 'doctor.json', sha256: digest(raw) })
  assert.equal(result.mode === 'doctor' && result.verdict, 'demonstrated')
  assert.equal((await diagnosticsCommand(root, ['forensics', 'forensics.json'])).mode, 'forensics')
  for (const file of ['unverified.json', 'wrong-kind.json'])
    await assert.rejects(diagnosticsCommand(root, ['doctor', file]), /Invalid Test Doctor manifest/)
  await assert.rejects(diagnosticsCommand(root, ['doctor', '../doctor.json']), /workspace-relative/)
  await assert.rejects(
    diagnosticsCommand(root, ['doctor', 'doctor.json', '--write']),
    /Expected automation/,
  )
})

test('Doctor separates checks of another stage or field from missing comparisons', () => {
  for (const other of [
    { ...quote, stage: 'ui' as const },
    { ...quote, field: 'subtotal' },
  ]) {
    const events = (value: number) => [
      observation(1, quote, value),
      observation(2, other, 0),
      comparison(3, 2),
    ]
    const pair = diagnoseDoctor(
      doctorInput(trace(events(0)), trace(events(40), { kind: 'passed' }, 'contrast')),
    ).pairs[0]
    assert.ok(pair?.verdict === 'weakened' && pair.reason === 'wrong-target')
  }
})

test('A proven unrelated assertion in both runs cannot explain the missed business effect', () => {
  const events = (value: number, label: string) => [
    observation(1, quote, value),
    observation(2, badge, label),
    comparison(3, 2, { kind: 'literal', value: 'ok' }),
  ]
  const pair = diagnoseDoctor(
    doctorInput(
      trace(events(0, 'ok')),
      trace(events(40, 'error'), { kind: 'failed', sequence: 3 }, 'contrast'),
    ),
  ).pairs[0]
  assert.ok(pair?.verdict === 'weakened' && pair.reason === 'wrong-target' && 'failure' in pair)
  assert.equal(pair.failure.actual.subject, badge)
})

test('Historical deliveries cannot replace a missing run or cancel the matching current trace', () => {
  const current = trace()
  const old = { ...current, delivery: 'old' }
  const input = { ...batch(current), traces: [old, current] }
  const { report, matched } = reconcile(input)
  assert.equal(report.verdict, 'complete')
  assert.deepEqual(report.pendingTraceIndexes, [0])
  assert.deepEqual(
    matched.map((entry) => entry.traceIndex),
    [1],
  )
  assert.equal(reconcile({ ...input, traces: [old] }).report.verdict, 'incomplete')
  assert.equal(
    reconcile({ ...input, traces: [current, { ...old, attempt: attempt('extra') }] }).report
      .verdict,
    'incomplete',
  )
})

test('Conflicting traces produce an explicit inconclusive decision without attributing either trace', () => {
  const input = forensicsInput([observation(1, requested.subject, 0)])
  input.batch.traces.push({ ...input.batch.traces[0]!, events: [] })
  const result = diagnoseForensics(input)
  assert.deepEqual(result.attempts, [])
  assert.deepEqual(result.unresolved, [
    {
      attempt: input.batch.expected[0],
      verdict: 'inconclusive',
      reason: 'conflicting-traces',
      checkpoint: input.checkpoints[0],
    },
  ])
})

test('Repeated matching captures must precede the next checkpoint, a duplicated plan has one unresolved identity', () => {
  const initial = observation(1, requested.subject, requested.expected)
  const repeat = { ...initial, sequence: 2 }
  const failed = observation(3, quote, 1200)
  const input = forensicsInput([initial, repeat, failed])
  assert.equal(diagnoseForensics(input).attempts[0]?.verdict, 'divergence')
  const mixed = forensicsInput([initial, { ...failed, sequence: 2 }, { ...repeat, sequence: 3 }])
  assert.equal(diagnoseForensics(mixed).attempts[0]?.verdict, 'inconclusive')
  input.batch.expected.push(attempt())
  const result = diagnoseForensics(input)
  assert.equal(result.unresolved.length, 1)
  assert.equal(result.reconciliation.duplicateExpectations[0]?.count, 2)
})

test('An interruption and an inconsistent literal on the right subject have distinct diagnoses', () => {
  const stopped = trace(
    [observation(1, quote, 50)],
    { kind: 'interrupted', code: 'timeout' },
    'contrast',
  )
  const wrong = trace(
    [observation(1, quote, 50), comparison(2, 1, { kind: 'literal', value: 3 })],
    { kind: 'failed', sequence: 2 },
    'contrast',
  )
  const reasons = [stopped, wrong].map((entry) => {
    const pair = diagnoseDoctor(doctorInput(trace(), entry)).pairs[0]
    assert.ok(pair?.verdict === 'inconclusive')
    return pair.reason
  })
  assert.deepEqual(reasons, ['interrupted-before-comparison', 'inconsistent-effect-comparison'])
})

test('Doctor names a different compared field without inventing evidence for the missing effect', () => {
  const other = { ...quote, field: 'taxCents' }
  const control = trace([observation(1, other, 0), comparison(2, 1)])
  const defect = trace(
    [observation(1, other, 9), comparison(2, 1)],
    { kind: 'failed', sequence: 2 },
    'other',
  )
  const report = diagnoseDoctor(doctorInput(control, defect))
  assert.equal(report.verdict, 'inconclusive')
  const gap = { detail: 'wrong-target', expectedSubject: quote, compared: [other] }
  assert.partialDeepStrictEqual(report.pairs[0], {
    reason: 'effect-contrast-unproven',
    targets: { baseline: gap, contrast: gap },
  })
})
