import assert from 'node:assert/strict'
import test from 'node:test'

import { assessPlannedScope } from '../../src/modules/automation/planned-scope.js'
import {
  assessDelivery,
  documentAutomation,
  parseScope,
} from '../../src/modules/automation/review.js'

const delivery = {
  organization: 'QA',
  product: 'tickets',
  environment: 'local',
  profile: 'day',
  version: '3',
  components: { app: 'a', service: 'b' },
}
const rule = {
  id: 'R1',
  revision: '2',
  layer: 'frontend',
  module: 'Booking',
  area: 'Dates',
  expected: 'Closed',
  source: 'Rules 4',
  authority: 'approved',
  reviewer: 'Ada',
  mode: 'automated',
  risk: 'high',
}
const proof = {
  id: 'B1',
  criterion: 'R1',
  revision: '2',
  test: 'Close expired dates',
  kind: 'automated',
  status: 'reviewed',
  reviewer: 'Bea',
  assertion: 'Badge reads Closed',
  testRevision: 't1',
}
const run = {
  binding: 'B1',
  run: '01',
  testRevision: 't1',
  delivery,
  checked: true,
  outcome: 'passed',
}
const catalog = { schema: 1, delivery, criteria: [rule], bindings: [proof], observations: [run] }
const planned = {
  id: 'R1',
  revision: '2',
  layer: 'frontend',
  binding: 'B1',
  testRevision: 't1',
  runs: ['01'],
}
const scope = { delivery, required: [planned] }

test('a delivery requires a reviewed binding and exact planned attempts even after a retry', () => {
  assert.equal(assessDelivery(catalog, scope).passed, true)
  for (const observations of [
    [],
    [{ ...run, checked: false, outcome: 'inconclusive' }],
    [{ ...run, outcome: 'failed' }],
    [run, { ...run, run: '02', outcome: 'failed' }],
    [{ ...run, testRevision: 'other' }],
    [{ ...run, delivery: { ...delivery, profile: 'night' } }],
    [{ ...run, run: 'other' }],
  ]) {
    assert.equal(assessDelivery({ ...catalog, observations }, scope).passed, false)
  }
  assert.throws(() => assessDelivery({ ...catalog, observations: [run, run] }, scope), /Repeated/)
})

test('an omitted critical rule and a downgraded or incomplete comparison cannot pass', () => {
  const extra = { ...rule, id: 'R2', layer: 'backend' }
  assert.deepEqual(assessDelivery({ ...catalog, criteria: [rule, extra] }, scope).omitted, ['R2'])
  assert.equal(assessDelivery({ ...catalog, criteria: [rule, extra] }, scope).passed, false)
  assert.equal(
    assessDelivery({ ...catalog, bindings: [{ ...proof, status: 'declared' }] }, scope).passed,
    false,
  )
  assert.equal(
    assessDelivery(catalog, { delivery, required: [{ ...planned, runs: ['01', '02'] }] }).passed,
    false,
  )
  assert.throws(() => assessDelivery(catalog, { delivery, required: [] }))
  assert.throws(() =>
    assessDelivery(catalog, { ...scope, delivery: { ...delivery, product: 'other' } }),
  )
})

test('an unreviewed requirement explains the authority or missing binding credit', () => {
  for (const [criteria, bindings, reason] of [
    [[{ ...rule, authority: 'candidate' }], [proof], 'authority-candidate'],
    [[{ ...rule, authority: 'stale' }], [proof], 'authority-stale'],
    [[{ ...rule, authority: 'conflict' }], [proof], 'authority-conflict'],
    [[{ ...rule, reviewer: undefined }], [proof], 'missing-criterion-reviewer'],
    [[rule], [{ ...proof, status: 'declared' }], 'binding-not-credited'],
    [[rule], [], 'binding-not-credited'],
  ] as const) {
    const observations = bindings.length ? [run] : []
    const result = assessDelivery({ ...catalog, criteria, bindings, observations }, scope)
    assert.equal(result.passed, false)
    assert.deepEqual(result.results, [
      { id: rule.id, binding: proof.id, status: 'unreviewed', reason },
    ])
  }
})

test('an incomplete gate distinguishes an unchecked attempt from a checked inconclusive outcome', () => {
  const observations = [
    { ...run, checked: false },
    { ...run, run: '02', outcome: 'inconclusive' },
  ]
  const result = assessDelivery(
    { ...catalog, observations },
    { ...scope, required: [{ ...planned, runs: ['01', '02'] }] },
  )
  assert.equal(result.passed, false)
  assert.deepEqual(result.results, [
    {
      id: rule.id,
      binding: proof.id,
      status: 'incomplete',
      attemptIssues: [
        { run: '01', reason: 'comparison-not-checked' },
        { run: '02', reason: 'inconclusive-outcome' },
      ],
    },
  ])
})

test('a gate reports both missing and extra attempts when their counts match', () => {
  const result = assessDelivery({ ...catalog, observations: [{ ...run, run: 'extra' }] }, scope)
  assert.equal(result.passed, false)
  assert.deepEqual(result.results, [
    {
      id: rule.id,
      binding: proof.id,
      status: 'run-mismatch',
      missingRuns: ['01'],
      extraRuns: ['extra'],
    },
  ])
})

test('a passing retry preserves the original failed attempt in the gate diagnosis', () => {
  const observations = [
    { ...run, outcome: 'failed' },
    { ...run, run: '01-retry' },
  ]
  const result = assessDelivery({ ...catalog, observations }, scope)
  assert.equal(result.passed, false)
  assert.deepEqual(result.results, [
    {
      id: rule.id,
      binding: proof.id,
      status: 'unstable',
      extraRuns: ['01-retry'],
      attemptIssues: [{ run: '01', reason: 'comparison-failed' }],
    },
  ])
})

test('an attempt from a changed binding revision reports its run without revision values', () => {
  const input = {
    ...catalog,
    bindings: [{ ...proof, testRevision: 'replacement-revision' }],
    observations: [{ ...run, testRevision: 'replacement-revision' }],
  }
  const result = assessDelivery(input, scope)
  assert.equal(result.passed, false)
  assert.deepEqual(result.results, [
    {
      id: rule.id,
      binding: proof.id,
      status: 'revision-mismatch',
      attemptIssues: [{ run: '01', reason: 'test-revision-mismatch' }],
    },
  ])
})

test('historical required attempts explain mismatching delivery fields without replaying values', () => {
  const oldDelivery = {
    ...delivery,
    profile: 'shadow-history',
    environment: 'remote-history',
    version: 'old-history',
    components: { app: 'old-history', extra: 'old-history' },
  }
  const historical = { ...run, delivery: oldDelivery }
  const result = assessDelivery({ ...catalog, observations: [historical] }, scope)
  assert.equal(result.passed, false)
  assert.deepEqual(result.results, [
    {
      id: rule.id,
      binding: proof.id,
      status: 'run-mismatch',
      missingRuns: ['01'],
      deliveryMismatches: [
        'components.app',
        'components.extra',
        'components.service',
        'environment',
        'profile',
        'version',
      ],
    },
  ])
  assert.doesNotMatch(JSON.stringify(result.results), /-history/)

  const current = assessDelivery({ ...catalog, observations: [historical, run] }, scope)
  assert.equal(current.passed, true)
  assert.deepEqual(current.results, [{ id: rule.id, binding: proof.id, status: 'passed' }])
})

test('only a witness for the same planned attempt can explain a missing revision', () => {
  const old = { ...run, testRevision: 'other' }
  const lost = assessDelivery({ ...catalog, observations: [old] }, scope)
  assert.equal(lost.passed, false)
  assert.deepEqual(lost.results, [
    {
      id: rule.id,
      binding: proof.id,
      status: 'run-mismatch',
      missingRuns: ['01'],
      deliveryMismatches: ['testRevision'],
    },
  ])
  const extra = assessDelivery(
    {
      ...catalog,
      observations: [{ ...old, run: 'other', delivery: { ...delivery, profile: 'night' } }],
    },
    scope,
  )
  assert.deepEqual(extra.results, [
    { id: rule.id, binding: proof.id, status: 'run-mismatch', missingRuns: ['01'] },
  ])
  assert.equal(assessDelivery({ ...catalog, observations: [old, run] }, scope).passed, true)
})

test('a mismatching catalog delivery names changed fields without their values', () => {
  const other = {
    ...scope,
    delivery: { ...delivery, organization: 'contract-organization', product: 'contract-product' },
  }
  assert.throws(() => assessDelivery(catalog, other), {
    message: 'Unexpected delivery for this gate (organization, product)',
  })
})

test('the gate accepts a declared review path and keeps it out of the decision', () => {
  assert.equal(parseScope(scope).review, undefined)
  const review = 'reviews/' + 'r'.repeat(243) + '/' + 'r'.repeat(243) + '.json'
  assert.equal(review.length, 500)
  assert.equal(parseScope({ ...scope, review }).review, review)
  assert.deepEqual(
    assessDelivery(catalog, { ...scope, review: 'reviews/release.json' }),
    assessDelivery(catalog, scope),
  )
  for (const review of ['', '../review.json', 'C:/review.json', true, 'r'.repeat(501)]) {
    assert.throws(
      () => assessDelivery(catalog, { ...scope, review }),
      /Expected a declared relative source path/,
    )
  }
})

test('a long imported attempt ID can be pinned in the gate scope', () => {
  const importedRun = JSON.stringify(['r'.repeat(280), 0, 0])
  const input = { ...catalog, observations: [{ ...run, run: importedRun }] }
  const manifest = { ...scope, required: [{ ...planned, runs: [importedRun] }] }
  assert.equal(assessDelivery(input, manifest).passed, true)
  assert.throws(
    () => parseScope({ ...scope, required: [{ ...planned, runs: [importedRun, importedRun] }] }),
    /Expected unique planned runs/,
  )
})

test('the documentation draft distinguishes structural coverage and failed execution', () => {
  const { draft, sections } = documentAutomation({
    ...catalog,
    observations: [{ ...run, outcome: 'failed' }],
  })
  assert.equal(draft, true)
  assert.equal(sections[0]?.execution, 'failed')
  assert.equal(sections[0]?.covered, true)
  assert.equal(sections[0]?.proofs[0]?.comparison, proof.assertion)
  assert.equal(
    documentAutomation({ ...catalog, observations: [] }).sections[0]?.execution,
    'not-run',
  )
})

test('the delivery gate distinguishes a foreign organization from a foreign product', () => {
  for (const field of ['organization', 'product']) {
    const observations = [{ ...run, delivery: { ...delivery, [field]: 'unrelated' } }]
    assert.throws(
      () => assessDelivery({ ...catalog, observations }, scope),
      new RegExp('Observation belongs to a different ' + field + '$'),
    )
  }
})

const criterionPlan = { id: 'R1', revision: '2', layer: 'frontend', runs: ['01', '02'] }
const releasePlan = { schema: 1, delivery, planned: [criterionPlan] }

test('a separately frozen list retains missing cases and detects substitutions and lost repeats', () => {
  const against = parseScope(scope)
  const missing = { ...criterionPlan, id: 'R2' }
  assert.deepEqual(assessPlannedScope({ ...releasePlan, planned: [missing] }, against), {
    matched: false,
    planned: 1,
    required: 1,
    missing: ['R2'],
    unexpected: ['R1'],
    changed: [],
  })
  for (const delta of [
    {},
    { runs: ['02'] },
    { runs: ['01'], layer: 'backend' },
    { runs: ['01'], revision: '1' },
  ]) {
    const comparison = assessPlannedScope(
      { ...releasePlan, planned: [{ ...criterionPlan, ...delta }] },
      against,
    )
    assert.equal(comparison.matched, false)
    assert.deepEqual(comparison.changed, ['R1'])
  }
  const both = parseScope({ delivery, required: [{ ...planned, runs: ['02', '01'] }] })
  assert.equal(assessPlannedScope(releasePlan, both).matched, true)
})

test('an invalid plan cannot silently replace the pre-generation inventory', () => {
  for (const override of [
    { schema: 2 },
    { delivery: { ...delivery, product: 'elsewhere' } },
    { delivery: { ...delivery, components: { ...delivery.components, app: 'rev-4' } } },
    { planned: [] },
    { planned: [criterionPlan, criterionPlan] },
    { extra: true },
    ...[
      { runs: [] },
      { runs: ['01', '01'] },
      { layer: 'mobile' },
      { binding: 'already-generated' },
    ].map((delta) => ({ planned: [{ ...criterionPlan, ...delta }] })),
  ])
    assert.throws(() => assessPlannedScope({ ...releasePlan, ...override }, parseScope(scope)))
})
