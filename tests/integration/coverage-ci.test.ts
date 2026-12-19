import assert from 'node:assert/strict'
import test from 'node:test'

import { digest } from '../../src/core/shared/hash.js'
import { normalizeCi } from '../../src/modules/automation/diagnostics/ci.js'
import { resolveCoverage } from '../../src/modules/automation/diagnostics/coverage.js'
import { diagnoseDoctor } from '../../src/modules/automation/diagnostics/doctor.js'
import { requireDoctorInput } from '../../src/modules/automation/diagnostics/validation.js'
import { buildProductReport } from '../../src/modules/product-map/engine/index.js'

const scope = {
  organization: 'example',
  product: 'records',
  environment: 'lab',
  project: 'records-suite',
  profile: 'default',
  testRevision: 'regression-v1',
}
const reference = { source: 'criteria/delete', revision: 'c1' }
const effect = {
  subject: { stage: 'persistence', target: 'records/1', field: 'exists' },
  expected: false,
}
const control = { subject: { ...effect.subject, target: 'records/2' }, expected: true }
const link = {
  scope,
  finding: { source: 'missions/1/bug', revision: 'r1' },
  criterion: reference,
  test: { spec: { source: 'specs/delete', revision: scope.testRevision }, caseId: 'del' },
  effect,
  control,
}

function fromCi(defective: boolean, weak: boolean) {
  const delivery = defective ? 'old' : 'new'
  const status = { observe: 'api', target: effect.subject.target, field: 'httpStatus', value: 200 }
  const after = {
    observe: 'persistence',
    target: effect.subject.target,
    field: 'exists',
    value: defective,
  }
  const steps = weak
    ? [
        { step: 1, ...status },
        { step: 2, assert: 1, equals: 200 },
        { step: 3, ...after },
      ]
    : [
        { step: 1, observe: 'api', target: effect.subject.target, field: 'exists', value: true },
        { step: 2, assert: 1, equals: true },
        { step: 3, observe: 'api', target: control.subject.target, field: 'exists', value: true },
        { step: 4, assert: 3, equals: true },
        { step: 5, ...status },
        { step: 6, assert: 5, equals: 200 },
        { step: 7, ...after },
        { step: 8, assert: 7, equals: false },
        ...(defective
          ? []
          : [
              {
                step: 9,
                observe: 'persistence',
                target: control.subject.target,
                field: 'exists',
                value: true,
              },
              { step: 10, assert: 9, equals: true },
            ]),
      ]
  return normalizeCi({
    format: 'qa-ci-export',
    version: 1,
    provenance: { system: 'lab', pipeline: 'delete', file: delivery + '.json', sanitized: true },
    reference,
    scope,
    delivery,
    checkpoints: [effect, control],
    jobs: [
      {
        run: delivery,
        caseId: 'del',
        repeat: 0,
        retry: 0,
        status: defective && !weak ? 'failure' : 'success',
        steps,
      },
    ],
  })
}

function contrast(weak: boolean) {
  const old = fromCi(true, weak),
    current = fromCi(false, weak)
  const input = { schema: 1, reference, effect, baseline: current.batch, contrast: old.batch }
  requireDoctorInput(input)
  const doctor = diagnoseDoctor(input)
  const store = new Map<string, string>()
  const proofs = [old, current].map((manifest, i) => {
    const { batch } = manifest
    const raw = JSON.stringify(manifest)
    const sha256 = digest(raw)
    store.set(sha256, raw)
    return {
      role: i === 0 ? 'defective' : 'corrected',
      mission: 'mission-' + batch.delivery,
      session: batch.delivery,
      sha256,
    }
  })
  return { doctor, current, store, ledger: { schema: 1, link, proofs, revocations: [] } }
}

// A local projection of the reviewed criterion for the corrected delivery only.
function project(result: ReturnType<typeof resolveCoverage>, sample: ReturnType<typeof contrast>) {
  const { doctor, current } = sample
  const [trace] = current.batch.traces
  assert.ok(trace)
  const proof = result.proofs.find(
    (p) =>
      p.accepted &&
      p.pointer.role === 'corrected' &&
      p.pointer.sha256 === digest(JSON.stringify(current)),
  )
  const prior = result.proofs.find((p) => p.accepted && p.pointer.role === 'defective')
  const verified =
    result.verdict === 'covered' &&
    doctor.verdict === 'demonstrated' &&
    proof?.delivery === trace.delivery &&
    prior &&
    prior.baseline === proof.baseline &&
    prior.delivery !== proof.delivery

  const { organization, product, profile, environment, testRevision } = scope
  const delivery = {
    organization,
    product,
    profile,
    environment,
    version: trace.delivery,
    components: { api: 'new' },
  }
  const { source, revision } = result.criterion
  const test = result.test.caseId

  return buildProductReport({
    schema: 1,
    delivery,
    criteria: [
      {
        id: 'delete',
        revision,
        layer: 'backend',
        module: 'Records',
        area: 'Delete',
        expected: 'Only record 1 disappears',
        source,
        authority: 'approved',
        reviewer: 'rules',
        mode: 'automated',
        risk: 'high',
      },
    ],
    bindings: [
      {
        id: 'binding',
        criterion: 'delete',
        revision,
        test,
        kind: 'automated',
        status: 'reviewed',
        reviewer: 'tests',
        assertion: 'Record 1 gone and record 2 present',
        testRevision,
      },
    ],
    observations: verified
      ? [
          {
            binding: 'binding',
            run: trace.attempt.run,
            testRevision,
            delivery,
            checked: true,
            outcome: 'passed',
          },
        ]
      : [],
  }).backend
}

test('CI, Test Doctor and coverage distinguish a status check from a persistence regression', () => {
  const weak = contrast(true)
  assert.equal(weak.doctor.verdict, 'weakened')
  const rejected = resolveCoverage(weak.ledger, weak.store)
  assert.equal(rejected.verdict, 'not-demonstrated')
  assert.equal(rejected.reason, 'missing-contrast')
  assert.equal(project(resolveCoverage(weak.ledger, weak.store), weak).verified, 0)
  const strong = contrast(false)
  assert.equal(strong.doctor.verdict, 'demonstrated')
  const result = resolveCoverage(strong.ledger, strong.store)
  assert.equal(result.verdict, 'covered')
  assert.equal(project(result, strong).verified, 1)
  const [first] = strong.ledger.proofs
  assert.ok(first)
  const withdrawn = resolveCoverage(
    { ...strong.ledger, revocations: [{ sha256: first.sha256, reason: 'withdrawn' }] },
    strong.store,
  )
  assert.equal(withdrawn.verdict, 'not-demonstrated')
  assert.equal(project(withdrawn, strong).verified, 0)
})

// The caller supplies the authorized catalog and only the raw proofs it can still read.
test('another mission recovers the granted reference and reports a withdrawn file', () => {
  const { ledger, store } = contrast(false)
  const persisted = JSON.stringify(ledger)
  const catalog = new Map([['records/retest', persisted]])
  function readReport(mission: string) {
    const raw = catalog.get(mission)
    if (!raw) return undefined
    const entry: unknown = JSON.parse(raw)
    const report = resolveCoverage(entry, new Map(store))
    return {
      finding: report.finding,
      criterion: report.criterion,
      verdict: report.verdict,
      missing: report.proofs
        .filter((p) => p.problem === 'unavailable')
        .map((p) => p.pointer.mission),
    }
  }
  assert.equal(readReport('other/retest'), undefined)
  assert.deepEqual(readReport('records/retest'), {
    finding: link.finding,
    criterion: reference,
    verdict: 'covered',
    missing: [],
  })
  const [first] = ledger.proofs
  assert.ok(first)
  store.delete(first.sha256)
  assert.deepEqual(readReport('records/retest'), {
    finding: link.finding,
    criterion: reference,
    verdict: 'not-demonstrated',
    missing: ['mission-old'],
  })
})
