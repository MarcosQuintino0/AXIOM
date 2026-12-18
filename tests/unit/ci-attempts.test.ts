import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { ciLimits, normalizeCi } from '../../src/modules/automation/diagnostics/ci.js'
import { diagnoseForensics } from '../../src/modules/automation/diagnostics/forensics.js'
import { diagnosticsCommand } from '../../src/modules/automation/diagnostics/index.js'
import type {
  Attempt,
  ForensicsInput,
  Observation,
  Scope,
  Trace,
} from '../../src/modules/automation/diagnostics/types.js'

const scope: Scope = {
  organization: 'example',
  product: 'orders',
  environment: 'isolated-lab',
  project: 'orders-api',
  profile: 'api',
  testRevision: 'spec-v3',
}
const reference = { source: 'requirements/orders-delete', revision: 'v2' }
const delivery = 'build-2026-12-18'
const origin = 'local-synthetic-ci/orders-e2e'
const method = { stage: 'request', target: '/orders/42', field: 'method' } as const
const status = { stage: 'api', target: '/orders/42', field: 'httpStatus' } as const
const state = { stage: 'persistence', target: 'orders/42', field: 'state' } as const
const checkpoints = [
  { subject: method, expected: 'DELETE' },
  { subject: status, expected: 200 },
  { subject: state, expected: 'deleted' },
]

function deletion(stored: string) {
  return [
    { step: 1, observe: 'request', target: '/orders/42', field: 'method', value: 'DELETE' },
    { step: 2, observe: 'api', target: '/orders/42', field: 'httpStatus', value: 200 },
    { step: 3, assert: 2, equals: 200 },
    { step: 4, observe: 'persistence', target: 'orders/42', field: 'state', value: stored },
    { step: 5, assert: 4, equals: 'deleted' },
  ]
}

function job(retry: number, jobStatus: string, steps?: unknown, caseId = 'ORD-DEL-1') {
  const row = { run: '101', caseId, repeat: 0, retry, status: jobStatus }
  return steps === undefined ? row : { ...row, steps }
}

function ciExport(jobs: unknown[], overrides: Record<string, unknown> = {}) {
  return {
    format: 'qa-ci-export',
    version: 1,
    provenance: {
      system: 'local-synthetic-ci',
      pipeline: 'orders-e2e',
      file: 'exports/orders-ci.json',
      sanitized: true,
    },
    reference,
    scope,
    delivery,
    checkpoints,
    jobs,
    ...overrides,
  }
}

const failed = job(0, 'failure', deletion('active'))
const healthy = job(1, 'success', deletion('deleted'))
const silent = job(0, 'failure', null, 'ORD-DEL-2')
const imported = ciExport([failed, failed, healthy, silent])

function attempt(retry: number, caseId = 'ORD-DEL-1'): Attempt {
  return { run: `${origin}/101`, caseId, repeat: 0, retry }
}

function observation(sequence: number, subject: Observation['subject'], value: string | number) {
  return { kind: 'observation', sequence, subject, value } as const
}

function originalTrace(retry: number, stored: string): Trace {
  return {
    scope,
    delivery,
    attempt: attempt(retry),
    events: [
      observation(1, method, 'DELETE'),
      observation(2, status, 200),
      { kind: 'comparison', sequence: 3, actual: 2, expected: { kind: 'literal', value: 200 } },
      observation(4, state, stored),
      {
        kind: 'comparison',
        sequence: 5,
        actual: 4,
        expected: { kind: 'literal', value: 'deleted' },
      },
    ],
    terminal: stored === 'deleted' ? { kind: 'passed' } : { kind: 'failed', sequence: 5 },
  }
}

const original: ForensicsInput = {
  schema: 1,
  reference,
  checkpoints,
  batch: {
    scope,
    delivery,
    expected: [attempt(0), attempt(1), attempt(0, 'ORD-DEL-2')],
    traces: [originalTrace(0, 'active'), originalTrace(0, 'active'), originalTrace(1, 'deleted')],
  },
}

test('A CI export of a DELETE with HTTP 200 and a wrong stored state matches the original report', () => {
  const manifest = normalizeCi(imported)
  assert.deepEqual(manifest, original)
  const diagnosis = diagnoseForensics(manifest)
  assert.deepEqual(diagnosis, diagnoseForensics(original))
  const [first, retry] = diagnosis.attempts
  assert.equal(first?.verdict, 'divergence')
  assert.deepEqual(first.attempt, attempt(0))
  assert.deepEqual(first.observed, observation(4, state, 'active'))
  assert.equal(first.verified.length, 2)
  assert.equal(retry?.verdict, 'no-observed-divergence')
  assert.equal(diagnosis.attempts.length, 2)
  const report = diagnosis.reconciliation
  assert.equal(report.expectedAttempts, 3)
  assert.equal(report.reconciledAttempts, 2)
  assert.deepEqual(report.duplicateExpectations, [])
  assert.equal(report.attempts[1]?.state, 'duplicate')
  assert.deepEqual(report.unstableCases, ['ORD-DEL-1'])
  assert.equal(report.verdict, 'incomplete')
  assert.deepEqual(diagnosis.unresolved, [
    {
      attempt: attempt(0, 'ORD-DEL-2'),
      verdict: 'inconclusive',
      reason: 'missing-valid-trace',
      checkpoint: checkpoints[0],
    },
  ])
})

test('The normalized manifest runs through the local Forensics command with provenance', async (context) => {
  const root = await mkdtemp(join(tmpdir(), 'qa-ci-attempts-'))
  context.after(() => rm(root, { recursive: true, force: true }))
  await writeFile(join(root, 'forensics.json'), JSON.stringify(normalizeCi(imported)))
  const result = await diagnosticsCommand(root, ['forensics', 'forensics.json'])
  assert.equal(result.mode, 'forensics')
  assert.equal(result.attempts[0]?.attempt.run, `${origin}/101`)
  assert.equal(result.attempts[0]?.verdict, 'divergence')
  assert.equal(result.unresolved[0]?.reason, 'missing-valid-trace')
})

test('Conflicting copies of one CI attempt stay inconclusive instead of choosing one', () => {
  const conflicting = job(0, 'failure', deletion('archived'))
  const diagnosis = diagnoseForensics(normalizeCi(ciExport([failed, conflicting, healthy])))
  assert.deepEqual(
    diagnosis.reconciliation.attempts.map(({ state: entry }) => entry),
    ['conflict', 'conflict', 'matched'],
  )
  assert.equal(diagnosis.unresolved[0]?.reason, 'conflicting-traces')
  assert.equal(diagnosis.attempts.length, 1)
})

test('Every missing observation form becomes a declared gap without a trace', () => {
  for (const gap of [job(0, 'failure'), job(0, 'failure', []), job(0, 'success', null)]) {
    const manifest = normalizeCi(ciExport([gap]))
    assert.deepEqual(manifest.batch.traces, [])
    const diagnosis = diagnoseForensics(manifest)
    assert.equal(diagnosis.unresolved[0]?.verdict, 'inconclusive')
    assert.equal(diagnosis.attempts.length, 0)
  }
  const empty = diagnoseForensics(normalizeCi(ciExport([job(0, 'success', [])])))
  const [unobserved] = empty.attempts
  assert.equal(unobserved?.verdict, 'inconclusive')
  assert.equal(unobserved.reason, 'checkpoint-missing')
})

test('Skipped and cancelled jobs remain pending and observed operands are preserved', () => {
  const observed = [
    { step: 1, observe: 'api', target: '/orders/42', field: 'httpStatus', value: 200 },
    { step: 2, observe: 'api', target: '/orders/42', field: 'expectedStatus', value: 200 },
    { step: 3, assert: 1, equalsStep: 2 },
  ]
  const manifest = normalizeCi(
    ciExport([
      job(0, 'skipped', []),
      job(1, 'cancelled', [observed[0]]),
      job(2, 'success', observed),
    ]),
  )
  assert.deepEqual(
    manifest.batch.traces.map(({ terminal }) => terminal),
    [
      { kind: 'skipped', code: 'ci-skipped' },
      { kind: 'interrupted', code: 'ci-cancelled' },
      { kind: 'passed' },
    ],
  )
  assert.deepEqual(manifest.batch.traces[2]?.events[2], {
    kind: 'comparison',
    sequence: 3,
    actual: 1,
    expected: { kind: 'observed', sequence: 2 },
  })
  assert.deepEqual(diagnoseForensics(manifest).reconciliation.pendingTraceIndexes, [0, 1])
})

test('The local limits accept their exact size and reject one more entry', () => {
  const gaps = Array.from({ length: ciLimits.jobs }, (_, retry) => job(retry, 'failure'))
  assert.equal(normalizeCi(ciExport(gaps)).batch.expected.length, ciLimits.jobs)
  assert.throws(() => normalizeCi(ciExport([...gaps, job(ciLimits.jobs, 'failure')])), /limit/)
  assert.throws(() => normalizeCi(ciExport([])), /limit/)

  const steps: unknown[] = Array.from({ length: ciLimits.steps - 1 }, (_, index) => ({
    step: index + 1,
    observe: 'api',
    target: '/orders/42',
    field: `f${String(index)}`,
    value: 1,
  }))
  steps.push({ step: ciLimits.steps, assert: 1, equals: 1 })
  assert.equal(normalizeCi(ciExport([job(0, 'success', steps)])).batch.traces.length, 1)
  const overflow = [...steps, { step: ciLimits.steps + 1, assert: 1, equals: 1 }]
  assert.throws(() => normalizeCi(ciExport([job(0, 'success', overflow)])), /limit/)
})

test('Unsanitized, foreign or malformed CI exports are rejected before diagnosis', () => {
  const provenance = imported.provenance
  const rawValue = { ...deletion('x')[0], value: { kind: 'object', raw: 1 } }
  const rejected: [unknown, RegExp][] = [
    [null, /Invalid CI export$/],
    [{ ...imported, logs: 'token=abc' }, /Invalid CI export$/],
    [ciExport([failed], { format: 'other' }), /Unsupported/],
    [ciExport([failed], { version: 2 }), /Unsupported/],
    [ciExport([failed], { provenance: { ...provenance, sanitized: false } }), /sanitized/],
    [ciExport([failed], { provenance: { ...provenance, env: {} } }), /provenance/],
    [ciExport([failed], { provenance: { ...provenance, file: '../ci.json' } }), /local relative/],
    [ciExport([failed], { provenance: { ...provenance, file: '/tmp/ci.json' } }), /local relative/],
    [ciExport([failed], { provenance: { ...provenance, file: 'ci.xml' } }), /local relative/],
    [ciExport([failed], { provenance: { ...provenance, system: 'https://ci' } }), /label/],
    [ciExport([{ ...failed, run: 'run 1' }]), /label/],
    [ciExport([{ ...failed, url: 'https://ci.example/run/1' }]), /job$/],
    [ciExport([job(0, 'flaky', [])]), /status/],
    [ciExport([job(0, 'success', {})]), /limit/],
    [ciExport([job(0, 'success', [{ step: 1, note: 'x' }])]), /step/],
    [ciExport([job(-1, 'failure', deletion('active'))]), /Forensics manifest/],
    [ciExport([failed], { scope: { ...scope, product: '' } }), /Forensics manifest/],
    [ciExport([failed], { checkpoints: [] }), /Forensics manifest/],
    [ciExport([job(0, 'success', [rawValue])]), /Forensics manifest/],
  ]
  for (const [input, message] of rejected) assert.throws(() => normalizeCi(input), message)
})

test('a conflicting missing copy keeps the observed failure and other attempts', () => {
  const manifest = normalizeCi(ciExport([failed, job(0, 'failure', null), healthy, silent]))
  assert.deepEqual(manifest.batch.traces[0], originalTrace(0, 'active'))
  const report = diagnoseForensics(manifest)
  assert.equal(report.attempts.length, 1)
  assert.equal(report.attempts[0]?.attempt.retry, 1)
  assert.equal(report.unresolved.length, 2)
  assert.ok(
    report.unresolved.some(
      (x) =>
        x.attempt.caseId === 'ORD-DEL-1' &&
        x.attempt.retry === 0 &&
        x.reason === 'conflicting-traces',
    ),
  )
  assert.ok(
    report.unresolved.some(
      (x) => x.attempt.caseId === 'ORD-DEL-2' && x.reason === 'missing-valid-trace',
    ),
  )
})
