import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { digest } from '../../src/core/shared/hash.js'
import type { CoverageLedger } from '../../src/modules/automation/diagnostics/coverage.js'
import { checkProof, resolveCoverage } from '../../src/modules/automation/diagnostics/coverage.js'
import { requireCoverageLedger } from '../../src/modules/automation/diagnostics/coverage-validation.js'
import type { Terminal } from '../../src/modules/automation/diagnostics/types.js'
import { decode, manifest, pointer, prove } from '../support/coverage-fixtures.js'

// Cycle, revalidation by SHA and ledger contract. Evidence rules live in coverage-evidence.test.ts.

test('status-only spec passes on the defective build, so the effect is not demonstrated', () => {
  const { ledger, store } = prove('status-only')
  const result = resolveCoverage(ledger, store)
  assert.equal(result.verdict, 'not-demonstrated')
  const [defective] = result.proofs
  assert.equal(defective?.problem, 'unexpected-outcome')
  assert.equal(defective?.matrix['effect-before'], 'observed-only')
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
    'effect-before': 'asserted-match',
    effect: 'asserted-mismatch',
    'control-before': 'asserted-match',
    'control-after': 'absent',
  })
  assert.deepEqual(corrected?.matrix, {
    'effect-before': 'asserted-match',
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
      const saved: unknown = JSON.parse(read('ledger.txt'))
      requireCoverageLedger(saved)
      return { saved, store }
    }
    const first = reopen()
    assert.equal(resolveCoverage(first.saved, first.store).verdict, 'covered')
    const withdrawn = digest(corrected)
    const revoked = { ...first.saved, revocations: [{ sha256: withdrawn, reason: 'withdrawn' }] }
    const second = resolveCoverage(revoked, reopen().store)
    assert.equal(second.verdict, 'not-demonstrated')
    assert.equal(second.proofs[1]?.problem, 'revoked')
    rmSync(join(folder, `${withdrawn}.json`))
    const third = reopen()
    const missing = resolveCoverage(third.saved, third.store)
    assert.equal(missing.verdict, 'not-demonstrated')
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
  assert.throws(
    () =>
      checkProof(
        { ...link, control: link.effect },
        pointer('corrected', corrected, 'M', 's'),
        corrected,
        none,
      ),
    /Invalid coverage ledger/,
  )
  assert.equal(check(corrected, `${corrected} `).problem, 'digest-mismatch')
  assert.equal(check('{}').problem, 'invalid-manifest')
  assert.equal(check(manifest('status-only', 'corrected', 'run-x')).problem, 'foreign-test')
  assert.equal(check(defective).problem, 'unexpected-outcome')
  const parsed = decode(corrected)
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

function haltedProof(terminal: Terminal) {
  const { ledger, corrected } = prove('persistence')
  const parsed = decode(corrected)
  const trace = parsed.batch.traces[0]
  assert.ok(trace)
  trace.terminal = terminal
  if (terminal.kind === 'skipped') trace.events = []
  const raw = JSON.stringify(parsed)
  const only = { ...ledger, proofs: [pointer('corrected', raw, 'M', 's')] }
  return resolveCoverage(only, new Map([[digest(raw), raw]]))
}

test('skipped or interrupted runs are not executions and keep coverage unknown', () => {
  const skipped = haltedProof({ kind: 'skipped', code: 'x' })
  assert.equal(skipped.proofs[0]?.problem, 'not-executed')
  assert.equal(skipped.proofs[0]?.accepted, false)
  assert.equal(skipped.verdict, 'unknown')
  assert.equal(skipped.reason, 'no-valid-execution')
  const interrupted = haltedProof({ kind: 'interrupted', code: 'offline' })
  assert.equal(interrupted.proofs[0]?.problem, 'interrupted')
  assert.equal(interrupted.proofs[0]?.accepted, false)
  assert.equal(interrupted.verdict, 'unknown')
})

test('two accepted proofs from the same delivery never demonstrate the contrast', () => {
  const { ledger, defective } = prove('persistence')
  const corrected = manifest('persistence', 'corrected', 'run-corrected', 'records-defective')
  const proofs = [
    pointer('defective', defective, 'M-AUT-02', 'session-a'),
    pointer('corrected', corrected, 'M-RET-03', 'session-b'),
  ]
  const store = new Map([defective, corrected].map((raw): [string, string] => [digest(raw), raw]))
  const result = resolveCoverage({ ...ledger, proofs }, store)
  assert.deepEqual(
    result.proofs.map((entry) => [entry.accepted, entry.delivery]),
    [
      [true, 'records-defective'],
      [true, 'records-defective'],
    ],
  )
  assert.equal(result.verdict, 'not-demonstrated')
  assert.equal(result.reason, 'missing-contrast')
})

function invalidLinks(ledger: CoverageLedger): unknown[] {
  const { link } = ledger
  const subject = link.effect.subject
  const withLink = (patch: Record<string, unknown>) => ({ ...ledger, link: { ...link, ...patch } })
  const withEffect = (patch: Record<string, unknown>) =>
    withLink({ effect: { ...link.effect, ...patch } })
  const withControl = (patch: Record<string, unknown>) =>
    withLink({ control: { ...link.control, subject: { ...link.control.subject, ...patch } } })
  return [
    withLink({ extra: true }),
    withLink({ scope: { ...link.scope, product: '' } }),
    withLink({ scope: { ...link.scope, extra: 'x' } }),
    withLink({ finding: { source: 'missions/M/findings/F' } }),
    withLink({ criterion: { source: 'c', revision: 'x'.repeat(501) } }),
    withLink({ test: { ...link.test, caseId: '' } }),
    withLink({ test: { ...link.test, spec: null } }),
    withLink({ control: link.effect }),
    withEffect({ subject: { ...subject, stage: 'database' } }),
    withEffect({ subject: { ...subject, stage: 'api' } }),
    withEffect({ subject: { ...subject, target: '' } }),
    withEffect({ subject: { ...subject, field: 7 } }),
    withEffect({ subject: { ...subject, extra: 'x' } }),
    withEffect({ expected: { kind: 'object' } }),
    withEffect({ expected: Number.NaN }),
    withEffect({ expected: 'x'.repeat(2001) }),
    withControl({ stage: 'api' }),
    withControl({ target: subject.target, field: subject.field, stage: 'ui' }),
  ]
}

function invalidLedgers(ledger: CoverageLedger): unknown[] {
  const [first] = ledger.proofs
  const withProof = (patch: Record<string, unknown>) => ({
    ...ledger,
    proofs: [{ ...first, ...patch }],
  })
  return [
    null,
    [],
    { ...ledger, schema: 2 },
    { ...ledger, extra: true },
    { ...ledger, plan: undefined },
    { ...ledger, plan: { source: 'missions/M/plan.md' } },
    { ...ledger, proofs: 'none' },
    { ...ledger, revocations: undefined },
    { ...ledger, revocations: [{ sha256: 'abc', reason: 'withdrawn' }] },
    { ...ledger, revocations: [{ sha256: first?.sha256, reason: '' }] },
    withProof({ role: 'plan' }),
    withProof({ mission: ' M' }),
    withProof({ session: '' }),
    withProof({ sha256: first?.sha256.toUpperCase() }),
    withProof({ sha256: 'a'.repeat(63) }),
    withProof({ extra: true }),
    ...invalidLinks(ledger),
  ]
}

test('an unknown ledger is refused before any proof is read', () => {
  const { ledger } = prove('persistence')
  for (const value of invalidLedgers(ledger))
    assert.throws(() => resolveCoverage(value, new Map()), /Invalid coverage ledger/)
})

test('a valid ledger accepts every scalar expectation and an absent plan', () => {
  const { ledger } = prove('persistence')
  const { schema, proofs, revocations } = ledger
  for (const expected of [null, 0, 'absent', true]) {
    const link = { ...ledger.link, effect: { ...ledger.link.effect, expected } }
    const result = resolveCoverage({ schema, link, proofs, revocations }, new Map())
    assert.equal(result.plan, undefined)
    assert.equal(result.verdict, 'unknown')
  }
})

test('missing or incomplete executions keep coverage unknown', () => {
  const { ledger, corrected } = prove('persistence')
  const parsed = decode(corrected)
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
  ledger.link.criterion.revision = 'c1'
  ledger.link.test.spec.revision = 'persistence-v2'
  const result = resolveCoverage(ledger, store)
  assert.deepEqual(
    result.proofs.map((entry) => entry.problem),
    ['foreign-test', 'foreign-test'],
  )
  assert.equal(result.verdict, 'unknown')
})

for (const side of ['corrected', 'defective'] as const) {
  test('a contradictory run on the ' + side + ' delivery prevents credit for that pair', () => {
    for (const role of ['defective', 'corrected'] as const) {
      const { ledger, store } = prove('persistence')
      const opposite = side === 'corrected' ? 'defective' : 'corrected'
      const raw = manifest('persistence', opposite, 'run-later', 'records-' + side)
      const extra = pointer(role, raw, 'M-later', 'later')
      store.set(extra.sha256, raw)
      const mixed = { ...ledger, proofs: [extra, ...ledger.proofs] }
      const report = resolveCoverage(mixed, store)
      assert.equal(report.proofs[0]?.accepted, role === opposite)
      assert.equal(report.proofs[0]?.problem, role === side ? 'unexpected-outcome' : undefined)
      assert.equal(report.verdict, 'not-demonstrated')
      assert.equal(report.reason, 'contradictory-delivery')
      const restored = resolveCoverage(
        { ...mixed, revocations: [{ sha256: extra.sha256, reason: 'withdrawn' }] },
        store,
      )
      assert.equal(restored.verdict, 'covered')
      const clean = manifest('persistence', side, 'run-clean', 'records-independent')
      const alternative = pointer(side, clean, 'M-independent', 'independent')
      store.set(alternative.sha256, clean)
      const independent = resolveCoverage(
        { ...mixed, proofs: [...mixed.proofs, alternative] },
        store,
      )
      assert.equal(independent.verdict, 'covered')
    }
  })
}
