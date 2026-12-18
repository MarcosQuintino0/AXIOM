import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { digest } from '../../src/core/shared/hash.js'
import type {
  CoverageLedger,
  CoverageLink,
  ProofPointer,
  ProofRole,
} from '../../src/modules/automation/diagnostics/coverage.js'
import { checkProof, resolveCoverage } from '../../src/modules/automation/diagnostics/coverage.js'
import type {
  Checkpoint,
  ForensicsInput,
  Scalar,
  Subject,
  Terminal,
  Trace,
  TraceEvent,
} from '../../src/modules/automation/diagnostics/types.js'

/** Disposable synthetic lab: a record store whose defective build answers 200 without deleting. */
class DeletionLab {
  readonly records = new Map([
    ['REC-1', { name: 'synthetic target' }],
    ['REC-2', { name: 'synthetic control' }],
  ])
  constructor(readonly build: 'defective' | 'corrected') {}
  exists(id: string) {
    return this.records.has(id)
  }
  remove(id: string) {
    if (this.build === 'corrected') this.records.delete(id)
    return 200
  }
}

const effectSubject: Subject = { stage: 'persistence', target: 'records/REC-1', field: 'exists' }
const controlAfter: Subject = { stage: 'persistence', target: 'records/REC-2', field: 'exists' }
const controlBefore: Subject = { ...controlAfter, stage: 'api' }
const statusSubject: Subject = { stage: 'api', target: 'records/REC-1', field: 'httpStatus' }
const effect: Checkpoint = { subject: effectSubject, expected: false }
const control: Checkpoint = { subject: controlAfter, expected: true }

class Recorder {
  events: TraceEvent[] = []
  failure: number | undefined
  private next = 1
  check(subject: Subject, value: Scalar, expected: Scalar | undefined) {
    if (this.failure !== undefined) return
    const observed = this.next++
    this.events.push({ kind: 'observation', sequence: observed, subject, value })
    if (expected === undefined) return
    const sequence = this.next++
    const literal = { kind: 'literal' as const, value: expected }
    this.events.push({ kind: 'comparison', sequence, actual: observed, expected: literal })
    if (value !== expected) this.failure = sequence
  }
  terminal(): Terminal {
    const failure = this.failure
    return failure === undefined ? { kind: 'passed' } : { kind: 'failed', sequence: failure }
  }
}

type Spec = 'status-only' | 'persistence'

function runSpec(spec: Spec, lab: DeletionLab) {
  const recorder = new Recorder()
  recorder.check(controlBefore, lab.exists('REC-2'), spec === 'persistence' ? true : undefined)
  recorder.check(statusSubject, lab.remove('REC-1'), 200)
  const strict = spec === 'persistence'
  recorder.check(effectSubject, lab.exists('REC-1'), strict ? false : undefined)
  recorder.check(controlAfter, lab.exists('REC-2'), strict ? true : undefined)
  return recorder
}

function manifest(spec: Spec, build: 'defective' | 'corrected', run: string): string {
  const recorder = runSpec(spec, new DeletionLab(build))
  const scope = scopeOf(spec)
  const attempt = { run, caseId: 'DEL-01', repeat: 0, retry: 0 }
  const delivery = `records-${build}`
  const { events } = recorder
  const trace: Trace = { scope, delivery, attempt, events, terminal: recorder.terminal() }
  const input: ForensicsInput = {
    schema: 1,
    reference: { source: 'criteria/DELETE-REMOVES-ONLY-TARGET', revision: 'c1' },
    checkpoints: [effect, control],
    batch: { scope, delivery, expected: [attempt], traces: [trace] },
  }
  return JSON.stringify(input)
}

function scopeOf(spec: Spec) {
  return {
    organization: 'example',
    product: 'synthetic-records',
    environment: 'isolated-local',
    project: 'records-suite',
    profile: 'default',
    testRevision: `${spec}-v1`,
  }
}
function link(spec: Spec): CoverageLink {
  return {
    scope: scopeOf(spec),
    finding: { source: 'missions/M-INV-01/findings/F-1', revision: 'reviewed-1' },
    criterion: { source: 'criteria/DELETE-REMOVES-ONLY-TARGET', revision: 'c1' },
    test: {
      spec: { source: `specs/records/${spec}.spec.ts`, revision: `${spec}-v1` },
      caseId: 'DEL-01',
    },
    effect,
    control,
  }
}

function pointer(role: ProofRole, raw: string, mission: string, session: string): ProofPointer {
  return { role, mission, session, sha256: digest(raw) }
}

function prove(spec: Spec) {
  const defective = manifest(spec, 'defective', 'run-defective')
  const corrected = manifest(spec, 'corrected', 'run-corrected')
  const ledger: CoverageLedger = {
    schema: 1,
    link: link(spec),
    plan: { source: 'missions/M-AUT-02/plan.md', revision: 'p1' },
    proofs: [
      pointer('defective', defective, 'M-AUT-02', 'session-a'),
      pointer('corrected', corrected, 'M-RET-03', 'session-b'),
    ],
    revocations: [],
  }
  const store = new Map([defective, corrected].map((raw): [string, string] => [digest(raw), raw]))
  return { ledger, store, defective, corrected }
}

test('status-only spec passes on the defective build, so the effect is not demonstrated', () => {
  const { ledger, store } = prove('status-only')
  const result = resolveCoverage(ledger, store)
  assert.equal(result.verdict, 'not-demonstrated')
  const [defective] = result.proofs
  assert.equal(defective?.problem, 'unexpected-outcome')
  assert.equal(defective?.matrix.effect, 'observed-only')
  assert.equal(defective?.matrix['control-after'], 'observed-only')
})

test('persistence spec fails for the expected reason before and passes with control after', () => {
  const { ledger, store } = prove('persistence')
  const result = resolveCoverage(ledger, store)
  assert.equal(result.verdict, 'covered')
  assert.deepEqual(result.plan, { reference: ledger.plan, countsAsExecution: false })
  const [defective, corrected] = result.proofs
  assert.deepEqual(defective?.matrix, {
    effect: 'asserted-mismatch',
    'control-before': 'asserted-match',
    'control-after': 'absent',
  })
  assert.deepEqual(corrected?.matrix, {
    effect: 'asserted-match',
    'control-before': 'asserted-match',
    'control-after': 'asserted-match',
  })
  assert.notEqual(defective?.delivery, corrected?.delivery)
})

test('a plan alone or no proofs leaves coverage unknown', () => {
  const { ledger } = prove('persistence')
  const result = resolveCoverage({ ...ledger, proofs: [] }, new Map())
  assert.equal(result.verdict, 'unknown')
  assert.equal(result.plan?.countsAsExecution, false)
})

test('a new session revalidates by SHA from disk and a withdrawn proof stops sustaining coverage', () => {
  const folder = mkdtempSync(join(tmpdir(), 'coverage-cycle-'))
  try {
    const { ledger, defective, corrected } = prove('persistence')
    for (const raw of [defective, corrected])
      writeFileSync(join(folder, `${digest(raw)}.json`), raw)
    writeFileSync(join(folder, 'ledger.txt'), JSON.stringify(ledger))
    const read = (name: string) => readFileSync(join(folder, name), 'utf8')
    const reopen = () => {
      const files = readdirSync(folder).filter((name) => name.endsWith('.json'))
      const store = new Map(files.map((name): [string, string] => [name.slice(0, -5), read(name)]))
      const saved = JSON.parse(read('ledger.txt')) as CoverageLedger
      return { saved, store }
    }
    const first = reopen()
    assert.equal(resolveCoverage(first.saved, first.store).verdict, 'covered')
    const withdrawn = digest(corrected)
    const revoked = { ...first.saved, revocations: [{ sha256: withdrawn, reason: 'withdrawn' }] }
    const second = resolveCoverage(revoked, reopen().store)
    assert.notEqual(second.verdict, 'covered')
    assert.equal(second.proofs[1]?.problem, 'revoked')
    rmSync(join(folder, `${withdrawn}.json`))
    const third = reopen()
    const missing = resolveCoverage(third.saved, third.store)
    assert.notEqual(missing.verdict, 'covered')
    assert.equal(missing.proofs[1]?.problem, 'unavailable')
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
})

test('tampered, invalid, foreign, interrupted or same-delivery proofs never count', () => {
  const { ledger, defective, corrected } = prove('persistence')
  const link = ledger.link
  const none = new Set<string>()
  const check = (raw: string, served = raw) =>
    checkProof(link, pointer('corrected', raw, 'M', 's'), served, none)
  assert.equal(check(corrected, `${corrected} `).problem, 'digest-mismatch')
  assert.equal(check('{}').problem, 'invalid-manifest')
  assert.equal(check(manifest('status-only', 'corrected', 'run-x')).problem, 'foreign-test')
  assert.equal(check(defective).problem, 'unexpected-outcome')
  const parsed = JSON.parse(corrected) as ForensicsInput
  const trace = parsed.batch.traces[0]
  assert.ok(trace)
  trace.terminal = { kind: 'interrupted', code: 'offline' }
  assert.equal(check(JSON.stringify(parsed)).accepted, false)
  parsed.batch.expected = []
  assert.equal(check(JSON.stringify(parsed)).problem, 'foreign-test')
  const proofs = [
    pointer('defective', defective, 'M', 's'),
    pointer('corrected', defective, 'M', 's'),
  ]
  const twice = { ...ledger, proofs }
  const store = new Map([[digest(defective), defective]])
  assert.equal(resolveCoverage(twice, store).verdict, 'not-demonstrated')
})

test('missing or incomplete executions keep coverage unknown', () => {
  const { ledger, corrected } = prove('persistence')
  const parsed = JSON.parse(corrected) as ForensicsInput
  parsed.batch.expected.push({ run: 'run-corrected', caseId: 'DEL-01', repeat: 1, retry: 0 })
  const partial = JSON.stringify(parsed)
  const check = checkProof(ledger.link, pointer('corrected', partial, 'M', 's'), partial, new Set())
  assert.equal(check.problem, 'incomplete-execution')
  parsed.batch.traces = []
  parsed.batch.expected = parsed.batch.expected.slice(0, 1)
  const none = JSON.stringify(parsed)
  const absent = checkProof(ledger.link, pointer('corrected', none, 'M', 's'), none, new Set())
  assert.equal(absent.problem, 'not-executed')
  const ledgerUnknown = { ...ledger, proofs: [pointer('corrected', none, 'M', 's')] }
  assert.equal(resolveCoverage(ledgerUnknown, new Map([[digest(none), none]])).verdict, 'unknown')
})

test('a different product or criterion cannot reuse a recorded effect', () => {
  const { ledger, store } = prove('persistence')
  ledger.link.scope.product = 'other'
  assert.equal(resolveCoverage(ledger, store).verdict, 'unknown')
  ledger.link.scope.product = 'synthetic-records'
  ledger.link.criterion.revision = 'c2'
  assert.equal(resolveCoverage(ledger, store).verdict, 'unknown')
})
