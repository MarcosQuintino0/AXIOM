import assert from 'node:assert/strict'
import test from 'node:test'

import type { Terminal } from '../../src/modules/automation/diagnostics/types.js'
import type {
  LoadedLaboratory,
  LoadedRun,
  NativeReport,
  NativeResult,
  NativeStatus,
} from '../../src/modules/automation/maintenance/benchmark/model.js'
import {
  findInfrastructure,
  findUnstable,
} from '../../src/modules/automation/maintenance/benchmark/stability.js'
import type { EvidenceRun } from '../../src/modules/automation/maintenance/model.js'

function result(
  caseId: string,
  status: NativeStatus,
  extra: Partial<NativeResult> = {},
): NativeResult {
  return {
    caseId,
    file: 'orders.spec.ts',
    repeat: 0,
    retry: 0,
    status,
    expectedStatus: 'passed',
    workerIndex: 0,
    parallelIndex: 0,
    startedAt: 0,
    durationMs: 10,
    ...extra,
  }
}

function native(results: NativeResult[], globalErrors = 0): NativeReport {
  return {
    fingerprint: 'synthetic',
    startedAt: 0,
    durationMs: 100,
    workers: 1,
    fullyParallel: false,
    globalErrors,
    results,
    unidentified: 0,
    foreign: 0,
  }
}

function evidence(entries: [string, Terminal][]): EvidenceRun {
  const scope = {
    organization: 'acme',
    product: 'orders',
    environment: 'local',
    project: '',
    profile: 'serial',
    testRevision: 'r1',
  }
  return {
    id: 'capture',
    batch: { scope, delivery: 'v1', expected: [], traces: [] },
    attempts: entries.map(([caseId, terminal]) => ({
      attempt: { run: 'capture', caseId, repeat: 0, retry: 0 },
      terminal,
      nativeStatus: 'failed',
      phases: [],
      readings: [],
    })),
    foreignAttempts: 0,
    freshness: 'current',
  }
}

function run(
  id: string,
  profile: string,
  results: NativeResult[],
  extra: { warmup?: boolean; errors?: number; evidence?: EvidenceRun } = {},
): LoadedRun {
  return {
    request: {
      id,
      profile,
      pair: 1,
      warmup: extra.warmup ?? false,
      executor: { id: 'machine', kind: 'synthetic' },
      playwright: id + '.json',
      capture: null,
      job: {
        setup: null,
        runner: null,
        artifacts: null,
        calls: null,
        cpuMs: null,
        peakMemoryMb: null,
        tokens: null,
      },
      phases: { preparation: null, transport: null, readback: null, cleanup: null },
      residue: null,
    },
    native: native(results, extra.errors),
    evidence: extra.evidence ?? null,
    issues: [],
  }
}

function laboratory(runs: LoadedRun[], history: NativeReport[] = []): LoadedLaboratory {
  return {
    request: {
      id: 'lab',
      product: 'orders',
      version: 'v1',
      environment: 'local',
      nativeProject: '',
      capacity: { cores: 4, maxWorkers: 2, memoryMb: null, workerMemoryMb: null },
      reference: 'serial',
      profiles: [],
      runs: runs.map(({ request }) => request),
      history: [],
      groups: [],
      controls: [],
      defects: [],
    },
    runs,
    history,
    controls: [],
    defects: [],
  }
}

test('reports no instability when results agree or are only skipped', () => {
  const lab = laboratory([
    run('a', 'serial', [result('ORD-1', 'passed'), result('ORD-2', 'failed')]),
    run('b', 'quad', [result('ORD-1', 'skipped'), result('ORD-2', 'failed')]),
  ])
  assert.deepEqual(findUnstable(lab), [])
})

test('reports a status that changes between retries regardless of result order', () => {
  const lab = laboratory([
    run('a', 'serial', [result('ORD-1', 'passed', { retry: 1 }), result('ORD-1', 'failed')]),
  ])
  assert.deepEqual(findUnstable(lab), [
    { caseId: 'ORD-1', kinds: ['retry'], sources: ['serial'], attempts: 2, unsuccessful: 1 },
  ])
})

test('does not treat equal retries or a skipped retry as instability', () => {
  const lab = laboratory([
    run('a', 'serial', [
      result('ORD-1', 'failed'),
      result('ORD-1', 'failed', { retry: 1 }),
      result('ORD-2', 'passed'),
      result('ORD-2', 'skipped', { retry: 1 }),
    ]),
  ])
  assert.deepEqual(findUnstable(lab), [])
})

test('compares the final status across profiles and history, sorted by case', () => {
  const lab = laboratory(
    [
      run('a', 'serial', [result('ORD-2', 'passed'), result('ORD-1', 'passed')]),
      run('b', 'quad', [result('ORD-2', 'timedOut'), result('ORD-1', 'passed')]),
    ],
    [native([result('ORD-1', 'interrupted')]), native([result('ORD-1', 'passed')])],
  )
  assert.deepEqual(findUnstable(lab), [
    {
      caseId: 'ORD-1',
      kinds: ['between-runs'],
      sources: ['history'],
      attempts: 4,
      unsuccessful: 1,
    },
    { caseId: 'ORD-2', kinds: ['between-runs'], sources: ['quad'], attempts: 2, unsuccessful: 1 },
  ])
})

test('reports both kinds and keeps repeats apart', () => {
  const flaky = [result('ORD-1', 'failed'), result('ORD-1', 'passed', { retry: 1 })]
  const lab = laboratory([
    run('a', 'serial', flaky),
    run('b', 'quad', [result('ORD-1', 'failed')]),
    run('c', 'quad', [result('ORD-3', 'passed'), result('ORD-3', 'failed', { repeat: 1 })]),
  ])
  assert.deepEqual(findUnstable(lab), [
    {
      caseId: 'ORD-1',
      kinds: ['retry', 'between-runs'],
      sources: ['quad', 'serial'],
      attempts: 3,
      unsuccessful: 2,
    },
  ])
})

test('leaves warmup runs out of instability', () => {
  const lab = laboratory([
    run('a', 'serial', [result('ORD-1', 'passed')]),
    run('w', 'serial', [result('ORD-1', 'failed')], { warmup: true }),
  ])
  assert.deepEqual(findUnstable(lab), [])
})

test('lists runner errors, timeouts and interruptions of every run including warmup', () => {
  const lab = laboratory(
    [
      run('b', 'serial', [result('ORD-2', 'interrupted'), result('ORD-1', 'timedOut')]),
      run('a', 'serial', [result('ORD-1', 'failed')], { warmup: true, errors: 2 }),
    ],
    [native([result('ORD-9', 'timedOut')], 1)],
  )
  assert.deepEqual(findInfrastructure(lab), [
    { run: 'a', caseId: null, code: 'runner-error' },
    { run: 'b', caseId: 'ORD-1', code: 'timed-out' },
    { run: 'b', caseId: 'ORD-2', code: 'interrupted' },
  ])
})

test('adds interrupted evidence codes without echoing native ones or functional failures', () => {
  const capture = evidence([
    ['ORD-1', { kind: 'interrupted', code: 'native-timeout' }],
    ['ORD-2', { kind: 'interrupted', code: 'native-interrupted' }],
    ['ORD-3', { kind: 'interrupted', code: 'cleanup-failed' }],
    ['ORD-3', { kind: 'interrupted', code: 'cleanup-failed' }],
    ['ORD-4', { kind: 'failed', sequence: 2 }],
    ['ORD-5', { kind: 'skipped', code: 'native-skipped' }],
    ['ORD-6', { kind: 'passed' }],
    ['ORD-8', { kind: 'interrupted', code: 'entity-mismatch' }],
    ['ORD-8', { kind: 'interrupted', code: 'native-comparison-unconfirmed' }],
    ['ORD-8', { kind: 'interrupted', code: 'transport-comparison-failed' }],
    ['ORD-7', { kind: 'interrupted', code: 'native-timeout' }],
    ['ORD-1', { kind: 'interrupted', code: 'preparation-failed' }],
  ])
  const lab = laboratory([
    run(
      'a',
      'serial',
      [result('ORD-1', 'timedOut'), result('ORD-2', 'interrupted'), result('ORD-4', 'failed')],
      { evidence: capture },
    ),
  ])
  assert.deepEqual(findInfrastructure(lab), [
    { run: 'a', caseId: 'ORD-1', code: 'preparation-failed' },
    { run: 'a', caseId: 'ORD-1', code: 'timed-out' },
    { run: 'a', caseId: 'ORD-2', code: 'interrupted' },
    { run: 'a', caseId: 'ORD-3', code: 'cleanup-failed' },
    { run: 'a', caseId: 'ORD-7', code: 'native-timeout' },
  ])
})

test('reports nothing for a clean laboratory', () => {
  const lab = laboratory([run('a', 'serial', [result('ORD-1', 'passed')])])
  assert.deepEqual(findInfrastructure(lab), [])
  assert.deepEqual(findUnstable(laboratory([])), [])
})
