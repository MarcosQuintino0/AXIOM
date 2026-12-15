import assert from 'node:assert/strict'
import test from 'node:test'

import fc from 'fast-check'

import type {
  Binding,
  Criterion,
  Delivery,
  MapCounts,
  MapLayer,
  MapRow,
  Observation,
  ProductInput,
  ProductReport,
} from '../../src/contracts/product-map.js'
import { buildProductReport } from '../../src/modules/product-map/engine/index.js'
import { present } from '../support/fixtures.js'

const delivery: Delivery = {
  organization: 'north',
  product: 'orders',
  version: '4.8',
  environment: 'lab',
  profile: 'new-order',
  components: { web: '82', api: '31' },
}

function criterion(id: string, overrides: Partial<Criterion> = {}): Criterion {
  return {
    id,
    revision: 'rev-1',
    layer: 'frontend',
    module: 'Orders',
    area: 'Edit order',
    expected: 'Saving a 400 BRL total persists 40,000 cents',
    source: 'policy-12 section 3',
    authority: 'approved',
    reviewer: 'rule-reviewer',
    mode: 'automated',
    risk: 'high',
    ...overrides,
  }
}

function binding(id: string, criterion: string, overrides: Partial<Binding> = {}): Binding {
  return {
    id,
    criterion,
    revision: 'rev-1',
    test: 'save total',
    kind: 'automated',
    status: 'reviewed',
    reviewer: 'assertion-reviewer',
    assertion: 'Persisted total is 40,000 cents',
    testRevision: 'automation-11',
    ...overrides,
  }
}

function observation(
  binding: string,
  run: string,
  overrides: Partial<Observation> = {},
): Observation {
  return {
    binding,
    run,
    testRevision: 'automation-11',
    delivery,
    checked: true,
    outcome: 'passed',
    ...overrides,
  }
}

function input(
  criteria: Criterion[],
  bindings: Binding[] = [],
  observations: Observation[] = [],
): ProductInput {
  return { schema: 1, delivery, criteria, bindings, observations }
}

function findRow(report: ProductReport, id: string): MapRow {
  return present(
    [report.frontend, report.backend]
      .flatMap(({ modules }) => modules.flatMap(({ areas }) => areas.flatMap(({ rows }) => rows)))
      .find((row) => row.id === id),
  )
}

function measures({
  eligible,
  covered,
  percent,
  pending,
  approved,
  verified,
  failures,
  unstable,
}: MapCounts) {
  return { eligible, covered, percent, pending, approved, verified, failures, unstable }
}

function treeCounts(layer: MapLayer): MapCounts[] {
  return [
    measures(layer),
    ...layer.modules.flatMap((module) => [measures(module), ...module.areas.map(measures)]),
  ]
}

test('counts distinct reviewed criteria by layer, module, screen, endpoint, and operation', () => {
  const persisted = (id: string, operation: string) =>
    criterion(id, { layer: 'backend', area: '/orders', operation })
  const report = buildProductReport(
    input(
      [
        criterion('screen-value'),
        criterion('display-credit'),
        criterion('search', { area: 'Search' }),
        criterion('invoice', { module: 'Billing', area: 'Invoice', mode: 'manual' }),
        persisted('saved-value', 'PUT'),
        persisted('read-value', 'GET'),
      ],
      [
        binding('screen-1', 'screen-value'),
        binding('screen-2', 'screen-value'),
        binding('credit', 'display-credit', { kind: 'manual' }),
        binding('search-1', 'search'),
        binding('invoice-1', 'invoice', { kind: 'manual' }),
        binding('put-1', 'saved-value'),
        binding('get-1', 'read-value'),
      ],
      [
        observation('screen-1', 'run-1', { outcome: 'failed' }),
        observation('screen-2', 'run-2', { outcome: 'failed' }),
        observation('credit', 'manual-1'),
        observation('invoice-1', 'manual-2'),
        observation('put-1', 'run-1', { outcome: 'failed' }),
        observation('get-1', 'run-1'),
      ],
    ),
  )

  assert.deepEqual(measures(report.frontend), {
    eligible: 3,
    covered: 2,
    percent: (2 / 3) * 100,
    pending: 0,
    approved: 4,
    verified: 3,
    failures: 1,
    unstable: 0,
  })
  assert.deepEqual(
    report.frontend.modules.map(({ name, eligible, covered, areas }) => ({
      name,
      eligible,
      covered,
      screens: areas.map((area) => [area.name, area.eligible, area.covered]),
    })),
    [
      { name: 'Billing', eligible: 0, covered: 0, screens: [['Invoice', 0, 0]] },
      {
        name: 'Orders',
        eligible: 3,
        covered: 2,
        screens: [
          ['Edit order', 2, 1],
          ['Search', 1, 1],
        ],
      },
    ],
  )
  const backendModule = present(report.backend.modules[0])
  assert.deepEqual(measures(backendModule), measures(report.backend))
  assert.deepEqual(
    backendModule.areas.map(({ name, operation, covered, failures }) => [
      name,
      operation,
      covered,
      failures,
    ]),
    [
      ['/orders', 'GET', 1, 0],
      ['/orders', 'PUT', 1, 1],
    ],
  )
  assert.equal(findRow(report, 'screen-value').execution, 'failed')
  assert.equal(findRow(report, 'search').execution, 'not-run')
  assert.equal(findRow(report, 'display-credit').execution, 'passed')
  assert.equal(findRow(report, 'display-credit').covered, false)
  assert.equal(findRow(report, 'invoice').eligible, false)
})

test('requires a reviewed comparison at the current criterion revision for automation credit', () => {
  const { reviewer: _reviewer, ...withoutReviewer } = binding('no-reviewer', 'save-total')
  const { assertion: _assertion, ...withoutAssertion } = binding('no-assertion', 'save-total')
  const bindings = [
    binding('name-only', 'save-total', { status: 'declared', test: 'save-total' }),
    withoutReviewer,
    withoutAssertion,
    binding('blank-assertion', 'save-total', { assertion: '  ' }),
    binding('weak-http-status', 'save-total', {
      status: 'rejected',
      assertion: 'HTTP status is 200',
    }),
    binding('old-criterion', 'save-total', { revision: 'rev-0' }),
    binding('manual', 'save-total', { kind: 'manual' }),
  ]
  const report = buildProductReport(
    input(
      [criterion('save-total')],
      bindings,
      bindings
        .filter(({ id }) => id !== 'manual')
        .map(({ id }) => observation(id, 'pass-in-provider')),
    ),
  )
  const row = findRow(report, 'save-total')

  assert.equal(report.frontend.eligible, 1)
  assert.equal(report.frontend.covered, 0)
  assert.equal(report.frontend.verified, 0)
  assert.equal(row.execution, 'inconclusive')
  assert.ok(row.tests.every(({ credited }) => !credited))
  assert.equal(row.tests.find(({ id }) => id === 'old-criterion')?.execution, 'historical')
  assert.ok(row.reasons.includes('Vínculo rejeitado na revisão.'))
  assert.ok(row.reasons.includes('Vínculo sem revisão completa da comparação.'))
})

test('shows conflicts, expired sources, and unreviewed expectations as pending authority', () => {
  const { reviewer: _reviewer, ...withoutReviewer } = criterion('claimed-approval')
  const criteria = [
    criterion('conflict', { authority: 'conflict' }),
    criterion('expired', { authority: 'stale' }),
    criterion('candidate', { authority: 'candidate' }),
    withoutReviewer,
  ]
  const bindings = criteria.map(({ id }) => binding(id, id))
  const report = buildProductReport(
    input(
      criteria,
      bindings,
      bindings.map(({ id }) => observation(id, 'delivery-run')),
    ),
  )

  assert.deepEqual(measures(report.frontend), {
    eligible: 0,
    covered: 0,
    percent: null,
    pending: 4,
    approved: 0,
    verified: 0,
    failures: 0,
    unstable: 0,
  })
  assert.ok(findRow(report, 'conflict').reasons.includes('Fontes da expectativa em conflito.'))
  assert.ok(findRow(report, 'expired').reasons.includes('Fonte ou parecer perdeu vigência.'))
  assert.ok(
    findRow(report, 'claimed-approval').reasons.includes('Aprovação sem revisor identificado.'),
  )
  assert.equal(findRow(report, 'conflict').execution, 'inconclusive')
})

test('treats a changed test revision or any delivery mismatch as historical within the current product', () => {
  const variants: Partial<Observation>[] = [
    { testRevision: 'automation-10' },
    { delivery: { ...delivery, version: '4.7' } },
    { delivery: { ...delivery, environment: 'unknown' } },
    { delivery: { ...delivery, profile: 'imported-order' } },
    { delivery: { ...delivery, components: { web: '81', api: '31' } } },
    { delivery: { ...delivery, components: { web: '82' } } },
    { delivery: { ...delivery, components: { web: '82', service: '31' } } },
    { delivery: { ...delivery, components: { web: '82', api: '31', worker: '60' } } },
  ]

  for (const variant of variants) {
    const report = buildProductReport(
      input(
        [criterion('total')],
        [binding('total-check', 'total')],
        [observation('total-check', 'historical-run', variant)],
      ),
    )
    const row = findRow(report, 'total')

    assert.equal(row.covered, true, JSON.stringify(variant))
    assert.equal(row.execution, 'historical', JSON.stringify(variant))
    assert.equal(report.frontend.verified, 0, JSON.stringify(variant))
    assert.deepEqual(row.tests[0]?.runs, ['historical-run'])
  }
})

test('excludes even run references from another organization or product', () => {
  const criteria = [criterion('total')]
  const bindings = [binding('total-check', 'total')]
  const report = buildProductReport(
    input(criteria, bindings, [
      observation('total-check', 'other-org-secret', {
        delivery: { ...delivery, organization: 'south' },
      }),
      observation('total-check', 'other-product-secret', {
        delivery: { ...delivery, product: 'returns' },
      }),
    ]),
  )

  assert.deepEqual(report, buildProductReport(input(criteria, bindings)))
  assert.equal(findRow(report, 'total').execution, 'not-run')
})

test('preserves inconclusive attempts and current instability independently of historical failures', () => {
  const criteria = [criterion('total')]
  const bindings = [binding('total-check', 'total')]
  const incomplete = observation('total-check', 'timeout', { checked: false, outcome: 'failed' })
  const unknown = observation('total-check', 'unknown', { outcome: 'inconclusive' })
  const passed = observation('total-check', 'current-pass')
  const failed = observation('total-check', 'current-fail', { outcome: 'failed' })
  const historical = observation('total-check', 'old-fail', {
    outcome: 'failed',
    delivery: { ...delivery, profile: 'older-mass' },
  })
  const reportFor = (...observations: Observation[]) =>
    buildProductReport(input(criteria, bindings, observations))
  const inconclusive = reportFor(incomplete, unknown)
  const current = reportFor(incomplete, passed, historical, unknown)
  const mixed = reportFor(passed, failed, incomplete, historical, unknown)

  assert.equal(findRow(inconclusive, 'total').execution, 'inconclusive')
  assert.equal(inconclusive.frontend.verified, 0)
  assert.equal(findRow(current, 'total').execution, 'passed')
  assert.equal(current.frontend.verified, 1)
  assert.equal(current.frontend.failures, 0)
  assert.equal(findRow(mixed, 'total').execution, 'unstable')
  assert.equal(mixed.frontend.verified, 1)
  assert.equal(mixed.frontend.failures, 0)
  assert.equal(mixed.frontend.unstable, 1)
  assert.equal(mixed.frontend.covered, 1)
  assert.deepEqual(findRow(mixed, 'total').tests[0]?.runs, [
    'current-fail',
    'current-pass',
    'old-fail',
    'timeout',
    'unknown',
  ])
  assert.ok(findRow(mixed, 'total').reasons.includes('Há execuções sem comprovação conclusiva.'))
  assert.ok(findRow(mixed, 'total').reasons.includes('Há execuções de outra revisão ou contexto.'))
})

test('keeps attempts distinct when a provider reuses a run ID across contexts and revisions', () => {
  const criteria = [criterion('total')]
  const bindings = [binding('total-check', 'total')]
  const current = observation('total-check', 'shared-run')
  const otherProfile = observation('total-check', 'shared-run', {
    delivery: { ...delivery, profile: 'historical-mass' },
    outcome: 'failed',
  })
  const otherRevision = observation('total-check', 'shared-run', {
    testRevision: 'automation-10',
    checked: false,
    outcome: 'inconclusive',
  })
  const clone = {
    ...current,
    delivery: { ...delivery, components: { api: '31', web: '82' } },
  }
  const report = buildProductReport(
    input(criteria, bindings, [current, otherProfile, clone, otherRevision]),
  )
  const evidence = present(findRow(report, 'total').tests[0])

  assert.deepEqual(evidence.runs, ['shared-run'])
  assert.equal(evidence.execution, 'passed')
  assert.deepEqual(
    evidence.attempts.map(({ run, testRevision, delivery, checked, outcome, execution }) => ({
      run,
      testRevision,
      profile: delivery.profile,
      checked,
      outcome,
      execution,
    })),
    [
      {
        run: 'shared-run',
        testRevision: 'automation-10',
        profile: 'new-order',
        checked: false,
        outcome: 'inconclusive',
        execution: 'historical',
      },
      {
        run: 'shared-run',
        testRevision: 'automation-11',
        profile: 'historical-mass',
        checked: true,
        outcome: 'failed',
        execution: 'historical',
      },
      {
        run: 'shared-run',
        testRevision: 'automation-11',
        profile: 'new-order',
        checked: true,
        outcome: 'passed',
        execution: 'passed',
      },
    ],
  )
  assert.equal(report.frontend.verified, 1)
  assert.equal(report.frontend.failures, 0)
  assert.equal(report.frontend.unstable, 0)
})

test('reports no percentage when the scope or area has no eligible automation criteria', () => {
  const empty = buildProductReport(input([]))
  assert.deepEqual(empty.frontend.modules, [])
  assert.deepEqual(empty.backend.modules, [])
  assert.equal(empty.frontend.percent, null)
  assert.equal(empty.backend.percent, null)

  const criteria = [criterion('manual-total', { mode: 'manual' })]
  const bindings = [binding('manual-check', 'manual-total', { kind: 'manual' })]
  const report = buildProductReport(
    input(criteria, bindings, [observation('manual-check', 'manual-run')]),
  )
  assert.ok(treeCounts(report.frontend).every(({ percent }) => percent === null))
  assert.ok(
    treeCounts(report.frontend).every(({ approved, verified }) => approved === 1 && verified === 1),
  )
  assert.equal(report.frontend.covered, 0)
})

test('permutations preserve serialized reports and component order does not age current evidence', () => {
  const criteria = [
    criterion('print-total', { area: 'Receipts' }),
    criterion('saved-total', { layer: 'backend', operation: 'PUT', area: '/orders' }),
    criterion('screen-total'),
    criterion('discount', { authority: 'conflict' }),
  ]
  const bindings = [
    binding('screen-2', 'screen-total'),
    binding('screen-1', 'screen-total'),
    binding('saved-1', 'saved-total'),
    binding('discount-1', 'discount'),
  ]
  const observations = [
    observation('screen-1', 'run-4'),
    observation('screen-1', 'run-4', { delivery: { ...delivery, profile: 'old-mass' } }),
    observation('screen-1', 'run-4', { testRevision: 'automation-10' }),
    observation('screen-1', 'run-3', { outcome: 'failed' }),
    observation('screen-2', 'run-2', { outcome: 'inconclusive' }),
    observation('saved-1', 'run-2', { delivery: { ...delivery, version: '4.7' } }),
  ]
  const base = input(criteria, bindings, observations)
  const expected = JSON.stringify(buildProductReport(base))

  fc.assert(
    fc.property(
      fc.shuffledSubarray(criteria, { minLength: criteria.length }),
      fc.shuffledSubarray(bindings, { minLength: bindings.length }),
      fc.shuffledSubarray(observations, { minLength: observations.length }),
      (criteria, bindings, observations) => {
        const candidate = {
          ...base,
          delivery: { ...delivery, components: { api: '31', web: '82' } },
          criteria,
          bindings,
          observations,
        }
        const before = structuredClone(candidate)
        assert.equal(JSON.stringify(buildProductReport(candidate)), expected)
        assert.deepEqual(candidate, before)
      },
    ),
    { seed: 14912 },
  )
})

test('repeating an assertion or importing identical run records cannot inflate any rollup', () => {
  const criteria = [criterion('total'), criterion('another-screen', { area: 'Search' })]
  const original = binding('total-check', 'total')
  const attempt = observation(original.id, 'run-1', { outcome: 'failed' })
  const base = buildProductReport(input(criteria, [original], [attempt]))

  fc.assert(
    fc.property(fc.integer({ min: 1, max: 40 }), (repetitions) => {
      const bindings = Array.from({ length: repetitions }, (_, index) => ({
        ...original,
        id: 'repeat-' + index,
      }))
      const attempts = bindings.map(({ id }) => ({ ...attempt, binding: id }))
      const repeated = buildProductReport(
        input(criteria, [original, ...bindings], [attempt, ...attempts, attempt, ...attempts]),
      )
      assert.deepEqual(treeCounts(repeated.frontend), treeCounts(base.frontend))
      const row = findRow(repeated, 'total')
      assert.ok(row.tests.every(({ attempts, runs }) => attempts.length === 1 && runs.length === 1))
    }),
    { seed: 33041 },
  )
})
