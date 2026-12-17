import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'

import { main } from '../../src/cli.js'
import type { ExperimentResult, ExperimentStep } from '../../src/contracts/planning.js'
import type {
  Binding,
  Criterion,
  Delivery,
  MapRow,
  Observation,
  ProductReport,
} from '../../src/contracts/product-map.js'
import { read, save } from '../../src/core/persistence/json.js'
import type { SessionAssertionReference } from '../../src/modules/product-map/evidence/session.js'
import { port, present } from '../support/fixtures.js'
import {
  delivery,
  expectedTotal,
  passed,
  sessionFixture,
  temporary,
  testPlan,
  totalResult,
} from '../support/product-map-evidence.js'

interface SessionEntry {
  path: string
  session: string
  missionHash: string
  links: SessionAssertionReference[]
}

interface MapFile {
  schema: 1
  delivery: Delivery
  criteria: Criterion[]
  bindings: Binding[]
  observations: Observation[]
  sessions?: SessionEntry[]
}

const sharedRun = 'nightly-7'
const rejectedReason = 'Vínculo rejeitado na revisão.'

/** Export the map through the CLI and read the published report snapshot. */
async function render(root: string, map: MapFile) {
  save(join(root, 'map.json'), map)
  const output = await main<{ directory: string }>(root, ['product-map', 'render', 'map.json'])
  return read<ProductReport>(join(output.directory, 'report.json'))
}

/** Locate one criterion row in either layer of a report. */
function row(report: ProductReport, id: string): MapRow {
  const rows = [report.frontend, report.backend]
    .flatMap(({ modules }) => modules)
    .flatMap(({ areas }) => areas)
    .flatMap(({ rows: entries }) => entries)
  return present(rows.find((entry) => entry.id === id))
}

/** Approved automated criterion stating the same obligation on the requested layer. */
function criterion(id: string, layer: Criterion['layer']): Criterion {
  return {
    id,
    revision: 'r1',
    layer,
    module: 'Cart',
    area: layer === 'frontend' ? 'Cart screen' : '/cart',
    expected: expectedTotal,
    source: 'policy',
    authority: 'approved',
    reviewer: 'policy owner',
    mode: 'automated',
    risk: 'high',
  }
}

/** Reviewed binding to an externally reported automated test. */
function external(id: string, criterionId: string): Binding {
  return {
    id,
    criterion: criterionId,
    revision: 'r1',
    test: 'Cart total check',
    kind: 'automated',
    status: 'reviewed',
    reviewer: 'assertion owner',
    assertion: 'Saved total equals 18',
    testRevision: 'suite-5',
  }
}

/** Checked external result that always reuses the same provider run ID. */
function observed(binding: string, at: Delivery, outcome: Observation['outcome']): Observation {
  return { binding, run: sharedRun, testRevision: 'suite-5', delivery: at, checked: true, outcome }
}

/** Execution summary of each test of a row, in report order. */
function testsOf(entry: MapRow) {
  return entry.tests.map(({ id, credited, execution, runs }) => ({ id, credited, execution, runs }))
}

/**
 * Seal one API run in a session under the workspace and bind the same sealed assertion to
 * an API criterion and a UI criterion that state the same obligation.
 */
async function layeredSession(t: TestContext, total: number, includeUI = false) {
  const root = temporary(t, 'coverage-boundaries-')
  const session = await sessionFixture(t, undefined, join(root, 'receipt'))
  const result: ExperimentResult = totalResult(total)
  const steps: ExperimentStep[] = [...testPlan]
  if (includeUI) {
    steps.push({
      action: 'assert',
      actual: { target: 'output' },
      operator: 'equals',
      expected: '18',
    })
    result.observations?.push({ ...passed('18', '18'), step: 3 })
  }
  const { binding, ref, scope } = await session.run(steps, includeUI ? [2, 3] : [2], result)
  const api: Binding = { ...binding, id: 'api-session', criterion: 'total-api' }
  const ui: Binding = { ...binding, id: 'ui-session', criterion: 'total-ui' }
  const grant = (links: SessionAssertionReference[]): SessionEntry => ({
    path: 'receipt',
    session: scope.session,
    missionHash: scope.missionHash,
    links,
  })
  const map: MapFile = {
    schema: 1,
    delivery,
    criteria: [criterion('total-ui', 'frontend'), criterion('total-api', 'backend')],
    bindings: [api, ui],
    observations: [],
    sessions: [grant([{ ...ref, binding: api.id }])],
  }
  const proof = scope.session + '/' + ref.run + '#' + ref.step
  return { root, map, ref, api, ui, grant, proof }
}

test('a shared run ID passing under other versions, environments or targets never offsets the current failure', async (t) => {
  const root = temporary(t, 'coverage-boundaries-')
  const elsewhere: Delivery[] = [
    { ...delivery, version: '2.8' },
    { ...delivery, environment: 'staging' },
    { ...delivery, components: { api: 'api-40' } },
  ]
  const report = await render(root, {
    schema: 1,
    delivery,
    criteria: [criterion('total-ui', 'frontend'), criterion('total-api', 'backend')],
    bindings: [external('ui-check', 'total-ui'), external('api-check', 'total-api')],
    observations: [
      ...elsewhere.map((at) => observed('ui-check', at, 'passed')),
      observed('ui-check', delivery, 'failed'),
      observed('api-check', delivery, 'passed'),
      ...elsewhere.map((at) => observed('api-check', at, 'failed')),
    ],
  })

  const ui = row(report, 'total-ui')
  assert.deepEqual(testsOf(ui), [
    { id: 'ui-check', credited: true, execution: 'failed', runs: [sharedRun] },
  ])
  const attempts = present(ui.tests[0]).attempts.map(({ delivery: at, outcome, execution }) => [
    at.version,
    at.environment,
    at.components.api,
    outcome,
    execution,
  ])
  assert.deepEqual(attempts, [
    ['2.7', 'lab', 'api-39', 'failed', 'failed'],
    ['2.7', 'lab', 'api-40', 'passed', 'historical'],
    ['2.7', 'staging', 'api-39', 'passed', 'historical'],
    ['2.8', 'lab', 'api-39', 'passed', 'historical'],
  ])
  assert.equal(ui.covered, true)
  assert.ok(ui.reasons.includes('Comparação atual divergiu da expectativa.'))
  assert.ok(ui.reasons.includes('Há execuções de outra revisão ou contexto.'))
  assert.deepEqual(testsOf(row(report, 'total-api')), [
    { id: 'api-check', credited: true, execution: 'passed', runs: [sharedRun] },
  ])
  const { covered, verified, failures, unstable } = report.frontend
  assert.deepEqual([covered, verified, failures, unstable], [1, 1, 1, 0])
  assert.equal(report.backend.failures, 0)
})

test('a session binding declared without a granted proof is rejected while its neighbour keeps credit', async (t) => {
  const { root, map, api } = await layeredSession(t, 18)
  const isolated: MapFile = {
    ...map,
    bindings: [api, external('ui-check', 'total-ui')],
    observations: [observed('ui-check', delivery, 'passed')],
    sessions: [],
  }
  const report = await render(root, isolated)

  const declared = row(report, 'total-api')
  assert.deepEqual(testsOf(declared), [
    { id: api.id, credited: false, execution: 'not-run', runs: [] },
  ])
  assert.equal(declared.covered, false)
  assert.ok(declared.reasons.includes(rejectedReason))
  assert.deepEqual([report.backend.eligible, report.backend.covered], [1, 0])
  assert.equal(report.backend.percent, 0)
  assert.deepEqual(testsOf(row(report, 'total-ui')), [
    { id: 'ui-check', credited: true, execution: 'passed', runs: [sharedRun] },
  ])
  assert.equal(report.frontend.percent, 100)

  const claimed = [...isolated.observations, observed(api.id, delivery, 'passed')]
  await assert.rejects(
    render(root, { ...isolated, observations: claimed }),
    /Session bindings require sealed observations/,
  )
})

test('one sealed API failure counts as exercised coverage on its layer only and never as a pass', async (t) => {
  const { root, map, api, ui, proof } = await layeredSession(t, 19)
  const report = await render(root, map)

  const backend = row(report, 'total-api')
  assert.deepEqual(testsOf(backend), [
    { id: api.id, credited: true, execution: 'failed', runs: [proof] },
  ])
  assert.deepEqual(
    present(backend.tests[0]).attempts.map(({ checked, outcome }) => [checked, outcome]),
    [[true, 'failed']],
  )
  assert.equal(backend.covered, true)
  assert.equal(backend.execution, 'failed')
  const { covered, verified, failures } = report.backend
  assert.deepEqual({ covered, verified, failures }, { covered: 1, verified: 1, failures: 1 })

  const frontend = row(report, 'total-ui')
  assert.deepEqual(testsOf(frontend), [
    { id: ui.id, credited: false, execution: 'not-run', runs: [] },
  ])
  assert.equal(frontend.covered, false)
  assert.ok(frontend.reasons.includes(rejectedReason))
  const totals = report.frontend
  assert.deepEqual(
    [totals.eligible, totals.covered, totals.verified, totals.failures],
    [1, 0, 0, 0],
  )
})

test('a mismatched reference beside a valid one resolves identically under any order', async (t) => {
  const { root, map, ref, api, ui, grant, proof } = await layeredSession(t, 18)
  const valid = { ...ref, binding: api.id }
  const stray = { ...valid, step: 1 }
  const baseline = await render(root, map)
  assert.deepEqual(testsOf(row(baseline, 'total-api')), [
    { id: api.id, credited: true, execution: 'passed', runs: [proof] },
  ])

  const orders: MapFile[] = [
    { ...map, sessions: [grant([valid, stray])] },
    {
      ...map,
      criteria: map.criteria.toReversed(),
      bindings: [ui, api],
      sessions: [grant([stray, valid])],
    },
  ]
  for (const variant of orders) assert.deepEqual(await render(root, variant), baseline)
  assert.deepEqual(testsOf(row(baseline, 'total-ui')), [
    { id: ui.id, credited: false, execution: 'not-run', runs: [] },
  ])
})

test('one API assertion cannot prove a UI criterion even when both links were reviewed', async (t) => {
  const { root, map, api, ui, ref, grant, proof } = await layeredSession(t, 18)
  const links = [api, ui].map(({ id }) => ({ ...ref, binding: id }))
  const report = await render(root, { ...map, sessions: [grant(links)] })
  assert.deepEqual(testsOf(row(report, 'total-api')), [
    { id: api.id, credited: true, execution: 'passed', runs: [proof] },
  ])
  assert.deepEqual(testsOf(row(report, 'total-ui')), [
    { id: ui.id, credited: false, execution: 'not-run', runs: [] },
  ])
})

test('a UI assertion cannot prove backend behavior even in a run with an API call', async (t) => {
  const { root, map, api, ui, ref, grant } = await layeredSession(t, 18, true)
  const bindings = [api, ui].map((entry) => ({ ...entry, sessionStep: 3 }))
  const links = bindings.map(({ id }) => ({ ...ref, binding: id, step: 3 }))
  const report = await render(root, { ...map, bindings, sessions: [grant(links)] })
  assert.deepEqual(testsOf(row(report, 'total-api')), [
    { id: api.id, credited: false, execution: 'not-run', runs: [] },
  ])
  assert.equal(testsOf(row(report, 'total-ui'))[0]?.credited, true)
})

test('separate comparisons in a mixed run prove both layers independently', async (t) => {
  const { root, map, api, ui, ref, grant, proof } = await layeredSession(t, 18, true)
  const bindings = [api, { ...ui, sessionStep: 3 }]
  const links = [
    { ...ref, binding: api.id },
    { ...ref, binding: ui.id, step: 3 },
  ]
  const report = await render(root, { ...map, bindings, sessions: [grant(links)] })
  assert.deepEqual(testsOf(row(report, 'total-api')), [
    { id: api.id, credited: true, execution: 'passed', runs: [proof] },
  ])
  assert.deepEqual(testsOf(row(report, 'total-ui')), [
    { id: ui.id, credited: true, execution: 'passed', runs: [proof.replace(/#2$/, '#3')] },
  ])
})

test('a real HTTP refusal can prove an API contract but the network controller state cannot', async (t) => {
  const server = createServer((request, response) => {
    if (request.url === '/unavailable') {
      response.writeHead(404, { 'Content-Type': 'text/plain' })
      response.end('Missing')
    } else {
      response.writeHead(200, { 'Content-Type': 'text/html' })
      response.end(`<button onclick="fetch('/unavailable')">Load</button>`)
    }
  }).listen(0, '127.0.0.1')
  t.after(() => server.close())
  await once(server, 'listening')
  const root = temporary(t, 'map-network-')
  const expected = 'Missing item returns 404'
  const { run } = await sessionFixture(
    t,
    { url: 'http://127.0.0.1:' + port(server), mapDelivery: delivery },
    join(root, 'receipt'),
    expected,
  )
  const { binding, ref, scope } = await run(
    [
      { action: 'network', rule: 'missing', url: '/unavailable', effect: 'delay', ms: 50 },
      { action: 'click', target: 'button' },
      { action: 'networkWait', rule: 'missing', saveAs: 'request' },
      {
        action: 'assert',
        operator: 'equals',
        actual: { ref: 'request', path: ['status'] },
        expected: 404,
      },
      {
        action: 'assert',
        operator: 'equals',
        actual: { ref: 'request', path: ['state'] },
        expected: 'completed',
      },
    ],
    [4, 5],
  )
  const api = {
    ...binding,
    id: 'response',
    criterion: 'missing',
    test: 'Fetch missing item',
    assertion: expected,
  }
  const control = { ...api, id: 'controller', sessionStep: 5 }
  const links = [
    { ...ref, binding: api.id },
    { ...ref, binding: control.id, step: 5 },
  ]
  const report = await render(root, {
    schema: 1,
    delivery,
    criteria: [{ ...criterion('missing', 'backend'), expected, area: '/unavailable' }],
    bindings: [api, control],
    observations: [],
    sessions: [{ path: 'receipt', session: scope.session, missionHash: scope.missionHash, links }],
  })
  const results = testsOf(row(report, 'missing'))
  assert.deepEqual(
    results.find((r) => r.id === api.id),
    {
      id: api.id,
      credited: true,
      execution: 'passed',
      runs: [scope.session + '/' + ref.run + '#4'],
    },
  )
  assert.deepEqual(
    results.find((r) => r.id === control.id),
    { id: control.id, credited: false, execution: 'not-run', runs: [] },
  )
})
