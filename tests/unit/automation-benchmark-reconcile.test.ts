import assert from 'node:assert/strict'
import { test } from 'node:test'

import type { Scope } from '../../src/modules/automation/diagnostics/types.js'
import {
  attemptGaps,
  referenceScope,
  sameWorkspace,
} from '../../src/modules/automation/maintenance/benchmark/reconcile.js'
import type { EvidenceRun } from '../../src/modules/automation/maintenance/model.js'

const scope: Scope = {
  organization: 'lab',
  product: 'reservas',
  environment: 'local',
  project: 'reservas-api',
  profile: 'api',
  testRevision: 'suite-1',
}

const attempt = (caseId: string, retry = 0) => ({ run: 'run-1', caseId, repeat: 0, retry })

function evidence(
  planned: ReturnType<typeof attempt>[],
  captured: ReturnType<typeof attempt>[],
  context: Scope = scope,
): EvidenceRun {
  return {
    id: 'run',
    batch: { scope: context, delivery: 'v1', expected: planned, traces: [] },
    attempts: captured.map((item) => ({
      attempt: item,
      terminal: { kind: 'passed' },
      nativeStatus: 'passed',
      phases: [],
      readings: [],
    })),
    foreignAttempts: 0,
    nativeProject: '',
    freshness: 'not-declared',
  }
}

const none = { missing: false, repeated: false, unplanned: false, unplannedRetry: false }

test('matches planned and captured attempts one to one', () => {
  const one = attempt('RES-01')
  const two = attempt('RES-02')
  const table: [string, EvidenceRun, object][] = [
    ['reconciled in any order', evidence([one, two], [two, one]), {}],
    ['missing', evidence([one, two], [one]), { missing: true }],
    ['planned twice', evidence([one, one], [one]), { repeated: true }],
    ['captured twice', evidence([one], [one, one]), { repeated: true }],
    ['extra first try', evidence([one], [one, two]), { unplanned: true }],
    ['extra retry', evidence([one], [one, attempt('RES-01', 1)]), { unplannedRetry: true }],
  ]
  for (const [name, run, gaps] of table)
    assert.deepEqual(attemptGaps(run), { ...none, ...gaps }, name)
})

test('compares every workspace dimension except the test revision', () => {
  assert.equal(sameWorkspace(scope, { ...scope }), true)
  assert.equal(sameWorkspace(scope, { ...scope, testRevision: 'suite-2' }), true)
  const changes: Partial<Scope>[] = [
    { organization: 'elsewhere' },
    { product: 'orders' },
    { environment: 'ci' },
    { project: 'orders-api' },
    { profile: 'ui' },
  ]
  for (const change of changes)
    assert.equal(sameWorkspace(scope, { ...scope, ...change }), false, JSON.stringify(change))
})

test('takes the reference scope, then the first captured one', () => {
  const run = (profile: string, testRevision: string | null) => ({
    request: {
      id: profile,
      profile,
      pair: 1,
      executor: { id: 'machine', kind: 'local' as const },
      playwright: 'run.json',
      warmup: false,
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
    evidence: testRevision === null ? null : evidence([], [], { ...scope, testRevision }),
  })
  const runs = [run('other', 'suite-2'), run('serial', null), run('serial', 'suite-3')]
  assert.equal(referenceScope('serial', runs)?.testRevision, 'suite-3')
  assert.equal(referenceScope('absent', runs)?.testRevision, 'suite-2')
  assert.equal(referenceScope('serial', runs.slice(0, 2))?.testRevision, 'suite-2')
  assert.equal(referenceScope('serial', [run('serial', null)]), undefined)
  assert.equal(referenceScope('serial', []), undefined)
})
