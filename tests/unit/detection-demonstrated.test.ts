import assert from 'node:assert/strict'
import { test } from 'node:test'

import { digest } from '../../src/core/shared/hash.js'
import type {
  CoverageLedger,
  CoverageLink,
} from '../../src/modules/automation/diagnostics/coverage.js'
import { normalizeCypressSample } from '../../src/modules/automation/diagnostics/cypress-sample.js'
import {
  assessDetection,
  detectionProof,
} from '../../src/modules/automation/diagnostics/detection.js'
import { normalizePlaywright } from '../../src/modules/automation/diagnostics/playwright.js'
import { decode, manifest, pointer, prove } from '../support/coverage-fixtures.js'

// Detection demonstrated on top of the coverage cycle. All data is synthetic.

const causes = (result: ReturnType<typeof assessDetection>) =>
  result.attempts.map(({ role, retry, cause }) => `${role}:${retry}:${cause}`)

test('detection is demonstrated and links every attempt to its artifact', () => {
  const { ledger, store, defective } = prove('persistence')
  const result = assessDetection({ ledger, store, delivery: 'records-corrected' })
  assert.equal(result.state, 'demonstrated')
  assert.equal(result.product, 'synthetic-records')
  assert.deepEqual(result.rule, ledger.link.criterion)
  assert.deepEqual(result.assertion.effect, ledger.link.effect)
  assert.deepEqual(causes(result), [
    'defective:0:expected-failure',
    'corrected:0:passed-with-control',
  ])
  const [first] = result.attempts
  assert.equal(first?.artifact.sha256, digest(defective))
  assert.equal(first?.version, 'records-defective')
  assert.equal(first?.run, 'run-defective')
})

test('a new delivery withdraws the credit until the test runs again', () => {
  const { ledger, store } = prove('persistence')
  const result = assessDetection({ ledger, store, delivery: 'records-next' })
  assert.deepEqual([result.state, result.reason], ['revoked', 'delivery-changed'])
  assert.equal(result.coverage.verdict, 'covered')
})

test('a revoked proof withdraws the credit but keeps its attempts visible', () => {
  const { ledger, store, defective } = prove('persistence')
  const revoked = { ...ledger, revocations: [{ sha256: digest(defective), reason: 'lab reset' }] }
  const result = assessDetection({ ledger: revoked, store, delivery: 'records-corrected' })
  assert.deepEqual([result.state, result.reason], ['revoked', 'proof-withdrawn'])
  assert.equal(result.attempts[0]?.accepted, false)
  assert.equal(result.attempts[0]?.cause, 'expected-failure')
})

test('a plan without execution is only a suggestion', () => {
  const { ledger, store } = prove('persistence')
  const planned = assessDetection({ ledger: { ...ledger, proofs: [] }, store, delivery: 'v1' })
  assert.deepEqual([planned.state, planned.reason], ['suggestion', 'planned-only'])
  const bare = { schema: 1, link: ledger.link, proofs: [], revocations: [] }
  const empty = assessDetection({ ledger: bare, store, delivery: 'v1' })
  assert.deepEqual([empty.state, empty.reason], ['suggestion', 'no-valid-execution'])
  assert.deepEqual(empty.attempts, [])
})

test('a status-only test is preventive: it passes on the defective build without control', () => {
  const { ledger, store } = prove('status-only')
  const result = assessDetection({ ledger, store, delivery: 'records-corrected' })
  assert.equal(result.state, 'preventive')
  assert.equal(result.attempts[0]?.cause, 'passed-without-control')
})

test('a preparation failure or a failure for the wrong reason never counts', () => {
  const unprepared = prove('persistence', { seed: { 'REC-1': 'active', 'REC-2': 'archived' } })
  const first = assessDetection({ ...unprepared, delivery: 'records-corrected' })
  assert.equal(first.state, 'preventive')
  assert.equal(first.attempts[0]?.cause, 'preparation-failure')
  const wrong = prove('persistence', { status: 500 })
  const second = assessDetection({ ...wrong, delivery: 'records-corrected' })
  assert.equal(second.state, 'preventive')
  assert.equal(second.attempts[0]?.cause, 'wrong-reason')
  const silent = decode(manifest('persistence', 'corrected', 'run-silent', 'records-defective'))
  const [trace] = silent.batch.traces
  assert.ok(trace)
  trace.terminal = { kind: 'failed', sequence: trace.events.length }
  const raw = JSON.stringify(silent)
  const proofs = [pointer('defective', raw, 'M-1', 's-1')]
  const store = new Map([[digest(raw), raw]])
  const third = assessDetection({ ledger: { ...wrong.ledger, proofs }, store, delivery: 'v1' })
  assert.deepEqual(causes(third), ['defective:0:not-executed'])
})

test('an interrupted attempt is not an execution and a missing proof lists no attempt', () => {
  const { ledger, corrected } = prove('persistence')
  const halted = decode(manifest('persistence', 'defective', 'run-defective'))
  const [trace] = halted.batch.traces
  assert.ok(trace)
  trace.terminal = { kind: 'interrupted', code: 'lab-setup' }
  const raw = JSON.stringify(halted)
  const proofs = [pointer('defective', raw, 'M-1', 's-1'), ledger.proofs[1]]
  const store = new Map([[digest(raw), raw]])
  const result = assessDetection({ ledger: { ...ledger, proofs }, store, delivery: 'v1' })
  assert.equal(result.state, 'suggestion')
  assert.equal(result.reason, 'no-valid-execution')
  assert.deepEqual(causes(result), ['defective:0:not-executed'])
  assert.ok(!store.has(digest(corrected)))
})

test('a green retry keeps the earlier failure and blocks the defective proof', () => {
  const { ledger, store } = prove('persistence')
  const flaky = decode(manifest('persistence', 'defective', 'run-flaky'))
  const green = decode(manifest('persistence', 'corrected', 'run-flaky', 'records-defective'))
  const [trace] = green.batch.traces
  assert.ok(trace)
  const retry = { ...trace.attempt, retry: 1 }
  flaky.batch.expected.push(retry)
  flaky.batch.traces.push({ ...trace, attempt: retry })
  const raw = JSON.stringify(flaky)
  const proofs = [pointer('defective', raw, 'M-1', 's-1'), ledger.proofs[1]]
  store.set(digest(raw), raw)
  const result = assessDetection({
    ledger: { ...ledger, proofs },
    store,
    delivery: 'records-corrected',
  })
  assert.equal(result.state, 'preventive')
  assert.deepEqual(causes(result).slice(0, 2), [
    'defective:0:expected-failure',
    'defective:1:passed-with-control',
  ])
})

test('a later green run on the corrected build preserves the demonstrated failure', () => {
  const { ledger, store } = prove('persistence')
  const again = manifest('persistence', 'corrected', 'run-again')
  store.set(digest(again), again)
  const proofs = [...ledger.proofs, pointer('corrected', again, 'M-4', 's-4')]
  const result = assessDetection({
    ledger: { ...ledger, proofs },
    store,
    delivery: 'records-corrected',
  })
  assert.equal(result.state, 'demonstrated')
  assert.equal(result.attempts.filter(({ cause }) => cause === 'expected-failure').length, 1)
})

test('invalid ledger or delivery is refused before reading proofs', () => {
  const { ledger, store } = prove('persistence')
  assert.throws(
    () => assessDetection({ ledger: {}, store, delivery: 'v1' }),
    /Invalid coverage ledger/,
  )
  assert.throws(() => assessDetection({ ledger, store, delivery: ' v1' }), /Invalid delivery/)
})

// Report adapters: synthetic qa-observation attachments, never a real product.

const criterion = { source: 'criteria/DELETE-REMOVES-ONLY-TARGET', revision: 'c1' }
const path = (id: string) => ['records', id, 'state']
const subject = (stage: 'api' | 'ui', id: string) => ({
  stage,
  target: criterion.source,
  field: JSON.stringify(path(id)),
})

function scopeFor(project: string) {
  return {
    organization: 'example',
    product: 'synthetic-records',
    environment: 'isolated-local',
    project,
    profile: 'default',
    testRevision: 'report-v1',
  }
}

type Read = [channel: 'api' | 'ui', id: string, actual: string, expected: string]

function bodies(project: string, delivery: string, reads: Read[]) {
  return reads.map(([channel, id, actual, expected]) => {
    const value = {
      criterion,
      scope: scopeFor(project),
      delivery,
      channel,
      path: path(id),
      actual,
      expected,
    }
    return Buffer.from(JSON.stringify(value)).toString('base64')
  })
}

const prepared: Read[] = [
  ['api', 'REC-2', 'active', 'active'],
  ['api', 'REC-1', 'active', 'active'],
]
const failing: Read[] = [...prepared, ['ui', 'REC-1', 'active', 'absent']]
const passing: Read[] = [
  ...prepared,
  ['ui', 'REC-1', 'absent', 'absent'],
  ['ui', 'REC-2', 'active', 'active'],
]

function playwrightReport(delivery: string, status: string, reads: Read[]) {
  const attachments = bodies('chromium', delivery, reads).map((body) => ({
    name: 'qa-observation',
    contentType: 'application/json',
    body,
  }))
  const results = [{ retry: 0, status, attachments }]
  const spec = { id: 'S-1', file: 'records.spec.ts', title: 'removes only the target' }
  return { suites: [{ specs: [{ ...spec, tests: [{ projectName: 'chromium', results }] }] }] }
}

function reportLink(project: string, caseId: string): CoverageLink {
  return {
    scope: scopeFor(project),
    finding: { source: 'missions/M-INV-01/findings/F-1', revision: 'reviewed-1' },
    criterion,
    test: { spec: { source: 'specs/records.spec.ts', revision: 'report-v1' }, caseId },
    effect: { subject: subject('ui', 'REC-1'), expected: 'absent' },
    control: { subject: subject('ui', 'REC-2'), expected: 'active' },
  }
}

function ledgerOf(link: CoverageLink, defective: string, corrected: string) {
  const ledger: CoverageLedger = {
    schema: 1,
    link,
    proofs: [
      pointer('defective', defective, 'M-1', 's-1'),
      pointer('corrected', corrected, 'M-2', 's-2'),
    ],
    revocations: [],
  }
  const entries = [defective, corrected].map((raw): [string, string] => [digest(raw), raw])
  return { ledger, store: new Map(entries) }
}

const identity = (version: string, run: string) => ({
  organization: 'example',
  product: 'synthetic-records',
  version,
  run,
  reference: criterion,
})

test('a Playwright report proves detection after projecting the linked assertion', () => {
  const link = reportLink(
    'chromium',
    JSON.stringify(['S-1', 'records.spec.ts', 'removes only the target']),
  )
  const before = normalizePlaywright(
    playwrightReport('v1', 'failed', failing),
    identity('v1', 'pw-1'),
  )
  const after = normalizePlaywright(
    playwrightReport('v2', 'passed', passing),
    identity('v2', 'pw-2'),
  )
  const { ledger, store } = ledgerOf(
    link,
    detectionProof(link, before).raw,
    detectionProof(link, after).raw,
  )
  const result = assessDetection({ ledger, store, delivery: 'v2' })
  assert.equal(result.state, 'demonstrated')
  assert.deepEqual(causes(result), [
    'defective:0:expected-failure',
    'corrected:0:passed-with-control',
  ])
})

const playwrightLink = () =>
  reportLink('chromium', JSON.stringify(['S-1', 'records.spec.ts', 'removes only the target']))

function playwrightProof(
  link: CoverageLink,
  role: 'defective' | 'corrected',
  [version, run, status, reads]: [string, string, string, Read[]],
) {
  const { raw } = detectionProof(
    link,
    normalizePlaywright(playwrightReport(version, status, reads), identity(version, run)),
  )
  return { raw, proof: pointer(role, raw, `M-${run}`, `s-${run}`) }
}

test('a proven delivery contradicted later is preventive, not a delivery change', () => {
  const link = playwrightLink()
  const entries = [
    playwrightProof(link, 'defective', ['v1', 'pw-1', 'failed', failing]),
    playwrightProof(link, 'corrected', ['v3', 'pw-3', 'passed', passing]),
    playwrightProof(link, 'corrected', ['v2', 'pw-2', 'passed', passing]),
    playwrightProof(link, 'corrected', ['v2', 'pw-2b', 'failed', failing]),
  ]
  const ledger: CoverageLedger = {
    schema: 1,
    link,
    proofs: entries.map(({ proof }) => proof),
    revocations: [],
  }
  const store = new Map(entries.map(({ raw }): [string, string] => [digest(raw), raw]))
  const contradicted = assessDetection({ ledger, store, delivery: 'v2' })
  assert.equal(contradicted.coverage.verdict, 'covered')
  assert.deepEqual(
    [contradicted.state, contradicted.reason],
    ['preventive', 'contradictory-delivery'],
  )
  const proven = assessDetection({ ledger, store, delivery: 'v3' })
  assert.equal(proven.state, 'demonstrated')
  const changed = assessDetection({ ledger, store, delivery: 'v4' })
  assert.deepEqual([changed.state, changed.reason], ['revoked', 'delivery-changed'])
})

// Baseline B: the effect target starts `pending` instead of `active`.
const preparedB: Read[] = [
  ['api', 'REC-2', 'active', 'active'],
  ['api', 'REC-1', 'pending', 'pending'],
]
const failingB: Read[] = [...preparedB, ['ui', 'REC-1', 'pending', 'absent']]
const passingB: Read[] = [
  ...preparedB,
  ['ui', 'REC-1', 'absent', 'absent'],
  ['ui', 'REC-2', 'active', 'active'],
]

type ProofSpec = [role: 'defective' | 'corrected', [string, string, string, Read[]]]

function ledgerFrom(link: CoverageLink, specs: ProofSpec[]) {
  const entries = specs.map(([role, spec]) => playwrightProof(link, role, spec))
  const ledger: CoverageLedger = {
    schema: 1,
    link,
    proofs: entries.map(({ proof }) => proof),
    revocations: [],
  }
  const store = new Map(entries.map(({ raw }): [string, string] => [digest(raw), raw]))
  return { ledger, store }
}

test('restricting credit to the evaluated delivery keeps contradictions of other deliveries', () => {
  const link = playwrightLink()
  const shared: ProofSpec[] = [
    ['defective', ['v0', 'pw-0', 'failed', failingB]],
    ['corrected', ['v3', 'pw-3', 'passed', passingB]],
    ['defective', ['v1', 'pw-1', 'failed', failing]],
    ['corrected', ['v2', 'pw-2', 'passed', passing]],
  ]
  // v1 failed and passed: its only contrast with v2 comes from a contradictory delivery.
  const passed = ledgerFrom(link, [...shared, ['corrected', ['v1', 'pw-1b', 'passed', passing]]])
  const contradicted = assessDetection({ ...passed, delivery: 'v2' })
  assert.equal(contradicted.coverage.verdict, 'covered')
  assert.deepEqual(
    [contradicted.state, contradicted.reason],
    ['preventive', 'contradictory-delivery'],
  )
  // A corrected proof of v1 refused as unexpected-outcome disputes v1 the same way.
  const refused = ledgerFrom(link, [...shared, ['corrected', ['v1', 'pw-1b', 'failed', failing]]])
  const disputed = assessDetection({ ...refused, delivery: 'v2' })
  assert.equal(disputed.coverage.verdict, 'covered')
  assert.deepEqual([disputed.state, disputed.reason], ['preventive', 'contradictory-delivery'])
  // The pair v0/v3 is untouched by the dispute on v1.
  const other = assessDetection({ ...passed, delivery: 'v3' })
  assert.deepEqual(
    [other.state, other.reason],
    ['demonstrated', 'detected-before-and-passed-after'],
  )
})

test('without the contradiction the evaluated delivery keeps its credit', () => {
  const link = playwrightLink()
  const ledger = ledgerFrom(link, [
    ['defective', ['v0', 'pw-0', 'failed', failingB]],
    ['corrected', ['v3', 'pw-3', 'passed', passingB]],
    ['defective', ['v1', 'pw-1', 'failed', failing]],
    ['corrected', ['v2', 'pw-2', 'passed', passing]],
  ])
  const result = assessDetection({ ...ledger, delivery: 'v2' })
  assert.deepEqual(
    [result.state, result.reason],
    ['demonstrated', 'detected-before-and-passed-after'],
  )
  // Only the baseline-B corrected proof exists for v3, so v2 cannot borrow it.
  const divergent = ledgerFrom(link, [
    ['defective', ['v1', 'pw-1', 'failed', failing]],
    ['corrected', ['v3', 'pw-3', 'passed', passing]],
    ['corrected', ['v2', 'pw-2', 'passed', passingB]],
  ])
  const split = assessDetection({ ...divergent, delivery: 'v2' })
  assert.deepEqual([split.state, split.reason], ['preventive', 'divergent-baseline'])
})

test('a green attempt reading the control out of order is not passed with control', () => {
  const link = playwrightLink()
  const swapped: Read[] = [
    ...prepared,
    ['ui', 'REC-2', 'active', 'active'],
    ['ui', 'REC-1', 'absent', 'absent'],
  ]
  const defective = playwrightProof(link, 'defective', ['v1', 'pw-1', 'failed', failing])
  const corrected = playwrightProof(link, 'corrected', ['v2', 'pw-2', 'passed', swapped])
  const { ledger, store } = ledgerOf(link, defective.raw, corrected.raw)
  const result = assessDetection({ ledger, store, delivery: 'v2' })
  assert.deepEqual([result.state, result.reason], ['preventive', 'missing-contrast'])
  assert.deepEqual(causes(result), [
    'defective:0:expected-failure',
    'corrected:0:passed-without-control',
  ])
  assert.equal(result.attempts[1]?.accepted, false)
})

test('a report with another assertion or an unrelated checkpoint is refused', () => {
  const link = reportLink('chromium', 'unused')
  const rival: Read[] = [...prepared, ['ui', 'REC-1', 'active', 'archived']]
  const other = normalizePlaywright(playwrightReport('v1', 'failed', rival), identity('v1', 'pw-1'))
  assert.throws(() => detectionProof(link, other), /differs from the linked one/)
  const extra: Read[] = [...failing, ['ui', 'REC-9', 'active', 'active']]
  const loose = normalizePlaywright(playwrightReport('v1', 'failed', extra), identity('v1', 'pw-1'))
  assert.throws(() => detectionProof(link, loose), /outside the linked assertion/)
  const partial = normalizePlaywright(
    playwrightReport('v1', 'failed', prepared),
    identity('v1', 'pw-1'),
  )
  assert.throws(() => detectionProof(link, partial), /does not assert the linked effect/)
  const uncontrolled: Read[] = [
    ['api', 'REC-1', 'active', 'active'],
    ['ui', 'REC-1', 'active', 'absent'],
  ]
  const blind = normalizePlaywright(
    playwrightReport('v1', 'failed', uncontrolled),
    identity('v1', 'pw-1'),
  )
  assert.throws(() => detectionProof(link, blind), /does not assert the linked effect and control/)
})

function cypressSample(delivery: string, attempts: [state: string, reads: Read[]][]) {
  return {
    format: 'qa-cypress-sample',
    version: 1,
    spec: 'cypress/e2e/records.cy.ts',
    project: 'cypress-sample',
    tests: [
      {
        title: ['records', 'removes only the target'],
        attempts: attempts.map(([state, reads]) => ({
          state,
          qaObservations: bodies('cypress-sample', delivery, reads),
        })),
      },
    ],
  }
}

test('the limited Cypress sample keeps a failed attempt before its green retry', () => {
  const caseId = JSON.stringify([
    'records > removes only the target',
    'cypress/e2e/records.cy.ts',
    'removes only the target',
  ])
  const link = reportLink('cypress-sample', caseId)
  const flaky = cypressSample('v1', [
    ['failed', failing],
    ['passed', passing],
  ])
  const fixed = cypressSample('v2', [['passed', passing]])
  const before = detectionProof(link, normalizeCypressSample(flaky, identity('v1', 'cy-1')))
  const after = detectionProof(link, normalizeCypressSample(fixed, identity('v2', 'cy-2')))
  const { ledger, store } = ledgerOf(link, before.raw, after.raw)
  const result = assessDetection({ ledger, store, delivery: 'v2' })
  assert.equal(result.state, 'preventive')
  assert.deepEqual(causes(result), [
    'defective:0:expected-failure',
    'defective:1:passed-with-control',
    'corrected:0:passed-with-control',
  ])
})

test('the Cypress sample rejects shapes outside its declared limits', () => {
  const valid = cypressSample('v1', [['pending', failing]])
  const skipped = normalizeCypressSample(valid, identity('v1', 'cy-1'))
  assert.equal(skipped.batch.traces[0]?.terminal.kind, 'skipped')
  const expected = identity('v1', 'cy-1')
  assert.throws(
    () => normalizeCypressSample({ ...valid, format: 'cypress' }, expected),
    /Unsupported/,
  )
  const [single] = valid.tests
  assert.ok(single)
  const two = { ...valid, tests: [single, single] }
  assert.throws(() => normalizeCypressSample(two, expected), /one spec, one project and one test/)
  const running = cypressSample('v1', [['running', failing]])
  assert.throws(() => normalizeCypressSample(running, expected), /Invalid Cypress sample attempt/)
  const collision = { ...valid, tests: [{ ...single, title: ['a > b', 'c'] }] }
  assert.throws(() => normalizeCypressSample(collision, expected), /Invalid Cypress sample test/)
  const untitled = { ...valid, tests: [{ ...single, title: [] }] }
  assert.throws(() => normalizeCypressSample(untitled, expected), /Invalid Cypress sample test/)
  const tooMany = cypressSample(
    'v1',
    Array.from({ length: 6 }, (): [string, Read[]] => ['failed', failing]),
  )
  assert.throws(() => normalizeCypressSample(tooMany, expected), /Invalid Cypress sample test/)
  const loose = {
    ...valid,
    tests: [{ ...single, attempts: [{ state: 'failed', qaObservations: [1] }] }],
  }
  assert.throws(() => normalizeCypressSample(loose, expected), /Invalid Cypress sample attempt/)
})

test('withdrawal targets a corrected delivery even while another delivery remains covered', () => {
  const { ledger, store } = ledgerFrom(playwrightLink(), [
    ['defective', ['v1', 'pw-1', 'failed', failing]],
    ['corrected', ['v2', 'pw-2', 'passed', passing]],
    ['corrected', ['v3', 'pw-3', 'passed', passing]],
  ])
  const target = ledger.proofs[2]
  assert.ok(target)
  const revoked = {
    ...ledger,
    revocations: [{ sha256: target.sha256, reason: 'proof withdrawn' }],
  }
  const assess = (delivery: string) => assessDetection({ ledger: revoked, store, delivery })
  const result = assess('v3')
  assert.equal(result.coverage.verdict, 'covered')
  assert.deepEqual([result.state, result.reason], ['revoked', 'proof-withdrawn'])
  assert.equal(assess('v2').state, 'demonstrated')
  assert.equal(assess('v4').reason, 'delivery-changed')
})

test('withdrawal of the defective side can also remove only the requested contrast', () => {
  const { ledger, store } = ledgerFrom(playwrightLink(), [
    ['defective', ['v1', 'pw-1', 'failed', failing]],
    ['defective', ['v0', 'pw-0', 'failed', failingB]],
    ['corrected', ['v2', 'pw-2', 'passed', passingB]],
    ['corrected', ['v3', 'pw-3', 'passed', passing]],
  ])
  const target = ledger.proofs[0]
  assert.ok(target)
  const query = { ledger, store, delivery: 'v3' }
  assert.equal(assessDetection(query).state, 'demonstrated')
  const revoked = {
    ...ledger,
    revocations: [{ sha256: target.sha256, reason: 'withdrawn counterexample' }],
  }
  const result = assessDetection({ ...query, ledger: revoked })
  assert.equal(result.coverage.verdict, 'covered')
  assert.deepEqual([result.state, result.reason], ['revoked', 'proof-withdrawn'])
  assert.equal(assessDetection({ ...query, ledger: revoked, delivery: 'v2' }).state, 'demonstrated')
})

test('an unrelated withdrawal cannot explain an already divergent baseline', () => {
  const { ledger, store } = ledgerFrom(playwrightLink(), [
    ['defective', ['v1', 'pw-1', 'failed', failingB]],
    ['defective', ['v0', 'pw-0', 'failed', failingB]],
    ['corrected', ['v2', 'pw-2', 'passed', passingB]],
    ['corrected', ['v3', 'pw-3', 'passed', passing]],
  ])
  const target = ledger.proofs[0]
  assert.ok(target)
  const revoked = {
    ...ledger,
    revocations: [{ sha256: target.sha256, reason: 'unrelated withdrawal' }],
  }
  for (const current of [ledger, revoked]) {
    const result = assessDetection({ ledger: current, store, delivery: 'v3' })
    assert.deepEqual([result.state, result.reason], ['preventive', 'divergent-baseline'])
  }
})
