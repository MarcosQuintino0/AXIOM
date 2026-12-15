import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtempSync, readdirSync, readFileSync, renameSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'

import { main } from '../../src/cli.js'
import type { ExperimentResult, ExperimentStep } from '../../src/contracts/planning.js'
import type {
  Binding,
  Criterion,
  Delivery,
  Observation,
  ProductReport,
} from '../../src/contracts/product-map.js'
import { read, save } from '../../src/core/persistence/json.js'
import { withRun } from '../../src/core/session/transaction.js'
import { digest } from '../../src/core/shared/hash.js'
import type { Mission, RunState } from '../../src/core/types.js'
import { coverageMap } from '../../src/modules/coverage.js'
import { experiment } from '../../src/modules/investigation.js'
import {
  readSessionEvidence,
  readSessionObservations,
  type SessionAssertionReference,
} from '../../src/modules/product-map/evidence/session.js'
import { runExperiment } from '../../src/tools/browser.js'
import { port, present } from '../support/fixtures.js'

const delivery: Delivery = {
  organization: 'north',
  product: 'cart',
  version: '2.7',
  environment: 'lab',
  profile: 'synthetic',
  components: { api: 'api-39' },
}

const capture = { action: 'api', url: '/cart', saveAs: 'cart' }
const checksTotal = {
  action: 'assert',
  operator: 'equals',
  actual: { ref: 'cart', path: ['body', 'total'] },
  expected: 18,
}
const testPlan = [capture, checksTotal]

async function fixture(t: TestContext, mission: Partial<Mission> = { mapDelivery: delivery }) {
  const root = mkdtempSync(join(tmpdir(), 'product-map-session-'))
  t.after(() => rmSync(root, { force: true, recursive: true, maxRetries: 3 }))
  const file = join(root, '.qa', 'state.json')
  save(join(root, 'mission.json'), {
    mode: 'explore',
    authorized: true,
    environment: 'lab',
    url: 'http://127.0.0.1:3211',
    prompt: 'Compare the saved order total',
    project: delivery.product,
    version: delivery.version,
    ...mission,
  })
  await withRun(root, 'map', (ctx) =>
    coverageMap(ctx, {
      rules: [{ statement: 'Saved total is 18', source: 'policy.md' }],
      hypotheses: [
        {
          statement: 'The change persists',
          alternative: 'The displayed total uses cached state',
          discriminator: 'Compare a fresh read of the order',
          rules: ['C1'],
        },
      ],
    }),
  )
  const run = async (steps: ExperimentStep[], indexes: number[], response?: ExperimentResult) => {
    const runner = response ? async () => response : runExperiment
    const { id } = await withRun(root, 'run', (ctx) => experiment(ctx, { steps }, runner))
    await withRun(root, 'map', (ctx) =>
      coverageMap(ctx, {
        links: [
          {
            hypothesis: 'Q1',
            rule: 'C1',
            run: id,
            role: 'confirmation',
            assertions: indexes,
            condition: 'Fresh order',
          },
        ],
      }),
    )
    const state = read<RunState>(file)
    const recorded = present(state.runs.find((entry) => entry.id === id))
    const link = present(state.coverage?.links.find((entry) => entry.run === id))
    const planHash = present(recorded.planHash)
    const resultHash = present(recorded.resultHash)
    const binding: Binding = {
      id: 'total-v1',
      criterion: 'saved-total',
      revision: 'r1',
      kind: 'automated',
      test: 'Save cart total',
      status: 'reviewed',
      reviewer: 'anita',
      assertion: 'Saved cart total equals 18',
      testRevision: planHash,
      sessionStep: present(indexes[0]),
    }
    const ref: SessionAssertionReference = {
      binding: binding.id,
      link: link.id,
      rule: 'C1',
      run: id,
      step: present(indexes[0]),
      planHash,
      resultHash,
    }
    const scope = { delivery, session: state.id, missionHash: state.missionHash, links: [ref] }
    return { state, binding, ref, scope }
  }
  return { root, file, run }
}

function contents(root: string) {
  return readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => [entry.name, digest(readFileSync(join(entry.parentPath, entry.name)))])
}

test('imports real passed and failed assertions from a synthetic loopback mission without changing any file', async (t) => {
  let total = 18
  const server = createServer((request, response) => {
    if (request.url === '/cart') {
      response.setHeader('Content-Type', 'application/json')
      response.end(JSON.stringify({ total, privateNote: 'Synthetic response detail' }))
    } else {
      response.end('<title>Synthetic cart</title>')
    }
  }).listen(0, '127.0.0.1')
  t.after(() => server.close())
  await once(server, 'listening')
  const { root, run } = await fixture(t, {
    url: 'http://127.0.0.1:' + port(server),
    mapDelivery: delivery,
  })

  const passed = await run(testPlan, [2])
  total = 19
  const failed = await run(testPlan, [2])
  assert.equal(passed.ref.planHash, failed.ref.planHash)
  const scope = { ...passed.scope, links: [passed.ref, failed.ref] }
  const before = contents(root)

  const { observations, supportedBindings, rejectedBindings } = readSessionEvidence(root, scope, [
    passed.binding,
  ])
  assert.deepEqual(supportedBindings, [passed.binding.id])
  assert.deepEqual(rejectedBindings, [])
  assert.deepEqual(
    observations.map(({ outcome, checked }) => [outcome, checked]),
    [
      ['passed', true],
      ['failed', true],
    ],
  )
  assert.deepEqual(
    observations.map(({ run }) => run),
    [scope.session + '/E1#2', scope.session + '/E2#2'],
  )
  assert.doesNotMatch(JSON.stringify(observations), /Synthetic response detail/)
  assert.deepEqual(contents(root), before)
})

function captured(value: object) {
  return { action: 'api', step: 1, saveAs: 'cart', value }
}

function passed(actual: unknown, expected: unknown) {
  return { action: 'assert', step: 2, value: { operator: 'equals', actual, expected } }
}

test('a known link is inconclusive for HTTP success, self-sourced expectations or a missing comparison', async (t) => {
  const { root, run } = await fixture(t)
  const candidates = [
    {
      step: { ...checksTotal, actual: { ref: 'cart', path: ['status'] }, expected: 200 },
      observations: [captured({ status: 200 }), passed(200, 200)],
      rejected: true,
    },
    {
      step: { ...checksTotal, expected: { ref: 'cart', path: ['body', 'oldTotal'] } },
      observations: [captured({ body: { total: 18, oldTotal: 18 } }), passed(18, 18)],
      rejected: true,
    },
    {
      step: checksTotal,
      observations: [captured({ body: { total: 18 } }), { action: 'assert', step: 2 }],
    },
    {
      step: checksTotal,
      observations: [captured({ body: { total: 19 } }), passed(18, 18)],
    },
  ]
  for (const { step, observations, rejected } of candidates) {
    const { binding, scope } = await run([capture, step], [2], { status: 'passed', observations })
    const inspected = readSessionEvidence(root, scope, [binding])
    assert.deepEqual(inspected.rejectedBindings, rejected ? [binding.id] : [])
    const observation = present(inspected.observations[0])
    assert.equal(observation.checked, false)
    assert.equal(observation.outcome, 'inconclusive')
  }
})

test('an explicit client refusal remains eligible as a functional comparison', async (t) => {
  const { root, run } = await fixture(t)
  const step = { ...checksTotal, actual: { ref: 'cart', path: ['status'] }, expected: 422 }
  const { scope, binding } = await run([capture, step], [2], {
    status: 'passed',
    observations: [captured({ status: 422 }), passed(422, 422)],
  })
  const inspection = readSessionEvidence(root, scope, [binding])
  assert.deepEqual(inspection.rejectedBindings, [])
  assert.equal(inspection.observations[0]?.outcome, 'passed')
  assert.equal(inspection.observations[0]?.checked, true)
})

test('an unlinked index has no observation and an unreached linked assertion stays inconclusive', async (t) => {
  const { root, run } = await fixture(t)
  const checksTax = { ...checksTotal, actual: { ref: 'cart', path: ['body', 'tax'] }, expected: 2 }
  const { ref, binding, scope } = await run([...testPlan, checksTax], [2, 3], {
    status: 'failed',
    observations: [captured({ body: { total: 24, tax: 3 } })],
    error: { action: 'assert', step: 2, operator: 'equals', actual: 24, expected: 18 },
  })
  const taxBinding = {
    ...binding,
    id: 'tax-v1',
    test: 'Save cart tax',
    assertion: 'Saved cart tax equals 2',
    criterion: 'tax',
    sessionStep: 3,
  }
  const taxRef = { ...ref, binding: taxBinding.id, step: 3 }
  const unreached = readSessionEvidence(root, { ...scope, links: [ref, taxRef] }, [
    binding,
    taxBinding,
  ])
  assert.deepEqual(unreached.rejectedBindings, [])
  assert.deepEqual(unreached.supportedBindings, [taxBinding.id, binding.id].sort())

  const absentStep = { ...binding, sessionStep: 1 }
  const missing = readSessionEvidence(root, { ...scope, links: [{ ...ref, step: 1 }] }, [
    absentStep,
  ])
  assert.deepEqual(missing.rejectedBindings, [binding.id])
  assert.deepEqual(missing.supportedBindings, [])
  assert.deepEqual(missing.observations, [])
  const absentLink = readSessionEvidence(root, { ...scope, links: [{ ...ref, link: 'L9' }] }, [
    binding,
  ])
  assert.deepEqual(absentLink.rejectedBindings, [binding.id])
  assert.deepEqual(absentLink.observations, [])
  const observations = unreached.observations
  assert.deepEqual(
    observations.map(({ outcome, checked }) => [outcome, checked]),
    [
      ['failed', true],
      ['inconclusive', false],
    ],
  )
})

test('the same local rule and experiment IDs cannot resolve a different session or product', async (t) => {
  const first = await fixture(t)
  const second = await fixture(t)
  const response = {
    status: 'passed',
    observations: [captured({ body: { total: 18 } }), passed(18, 18)],
  }
  const { scope, binding } = await first.run(testPlan, [2], response)
  await second.run(testPlan, [2], response)
  assert.throws(() => readSessionObservations(second.root, scope, [binding]), /Session identity/)
  assert.throws(
    () =>
      readSessionObservations(
        first.root,
        { ...scope, delivery: { ...delivery, product: 'other' } },
        [binding],
      ),
    /Mission delivery/,
  )
})

test('delivery, plan receipt and result bytes must match the explicit grant', async (t) => {
  const { root, run } = await fixture(t)
  const { ref, scope, binding } = await run(testPlan, [2], {
    status: 'passed',
    observations: [captured({ body: { total: 18 } }), passed(18, 18)],
  })
  assert.throws(
    () =>
      readSessionObservations(root, { ...scope, links: [{ ...ref, resultHash: '0'.repeat(64) }] }, [
        binding,
      ]),
    /Result receipt/,
  )
  assert.throws(
    () => readSessionObservations(root, scope, [{ ...binding, testRevision: 'latest' }]),
    /Plan receipt/,
  )
  save(join(root, '.qa', ref.run, 'result.json'), { status: 'passed' })
  assert.throws(() => readSessionObservations(root, scope, [binding]), /Evidência alterada/)
})

test('a technical stop keeps the reached comparison inconclusive', async (t) => {
  const { root, run } = await fixture(t)
  const { binding, scope } = await run(testPlan, [2], {
    status: 'passed',
    technical: true,
    observations: [captured({ body: { total: 18 } }), passed(18, 18)],
  })
  const {
    observations: [observation],
    rejectedBindings,
  } = readSessionEvidence(root, scope, [binding])
  assert.deepEqual(rejectedBindings, [])
  assert.equal(observation?.outcome, 'inconclusive')
  assert.equal(observation?.checked, false)
})

test('a reserved experiment with no result retains the linked step as inconclusive', async (t) => {
  const { root, file, run } = await fixture(t)
  const { ref, scope, binding, state } = await run(testPlan, [2], {
    status: 'passed',
    observations: [captured({ body: { total: 18 } }), passed(18, 18)],
  })
  const storedRun = present(state.runs[0])
  delete storedRun.resultHash
  delete storedRun.finished
  storedRun.status = 'interrupted'
  save(file, state)
  rmSync(join(root, '.qa', ref.run, 'result.json'))
  const { resultHash: _resultHash, ...interrupted } = ref

  const {
    observations: [observation],
    rejectedBindings,
  } = readSessionEvidence(root, { ...scope, links: [interrupted] }, [binding])
  assert.deepEqual(rejectedBindings, [])
  assert.equal(observation?.checked, false)
  assert.equal(observation?.outcome, 'inconclusive')
})

test('a saved response supplies no expected value even when the plan compares different request captures', async (t) => {
  const { root, run } = await fixture(t)
  const second = { ...capture, saveAs: 'fresh' }
  const step = { ...checksTotal, expected: { ref: 'fresh', path: ['body', 'total'] } }
  const { scope, binding } = await run([capture, second, step], [3], {
    status: 'passed',
    observations: [
      captured({ body: { total: 18 } }),
      { ...captured({ body: { total: 18 } }), step: 2, saveAs: 'fresh' },
      { ...passed(18, 18), step: 3 },
    ],
  })
  const inspected = readSessionEvidence(root, scope, [binding])
  assert.deepEqual(inspected.rejectedBindings, [binding.id])
  assert.equal(inspected.observations[0]?.checked, false)
})

test('a review for one numbered assertion cannot import a different assertion in the same plan', async (t) => {
  const { root, run } = await fixture(t)
  const { scope, ref, binding } = await run([...testPlan, checksTotal], [2, 3], {
    status: 'passed',
    observations: [
      captured({ body: { total: 18 } }),
      passed(18, 18),
      { ...passed(18, 18), step: 3 },
    ],
  })
  const substitution = readSessionEvidence(root, { ...scope, links: [{ ...ref, step: 3 }] }, [
    binding,
  ])
  assert.deepEqual(substitution.rejectedBindings, [binding.id])
  assert.deepEqual(substitution.observations, [])
  const { sessionStep: _sessionStep, ...weakBinding } = binding
  assert.deepEqual(readSessionEvidence(root, scope, [weakBinding]), {
    observations: [],
    supportedBindings: [],
    rejectedBindings: [binding.id],
  })
})

test('the ledger expectation must match the criterion receiving the assertion', async (t) => {
  const { root, run } = await fixture(t)
  const { scope, binding } = await run(testPlan, [2], {
    status: 'passed',
    observations: [captured({ body: { total: 18 } }), passed(18, 18)],
  })
  const criterion: Criterion = {
    id: binding.criterion,
    revision: binding.revision,
    source: 'policy.md',
    expected: 'Saved total is 18',
    module: 'Cart',
    area: 'Save',
    layer: 'backend',
    mode: 'automated',
    authority: 'approved',
    reviewer: 'policy owner',
    risk: 'high',
  }
  const match = readSessionEvidence(root, scope, [binding], [criterion])
  assert.equal(match.observations[0]?.checked, true)
  assert.deepEqual(match.rejectedBindings, [])
  const mismatch = readSessionEvidence(
    root,
    scope,
    [binding],
    [{ ...criterion, expected: 'Saved revision increments by one' }],
  )
  assert.deepEqual(mismatch.rejectedBindings, [binding.id])
  assert.deepEqual(mismatch.observations, [])
})

test('the sealed deployment isolates organizations, profiles and component versions', async (t) => {
  const { root, run } = await fixture(t)
  const { scope, binding } = await run(testPlan, [2], {
    status: 'passed',
    observations: [captured({ body: { total: 18 } }), passed(18, 18)],
  })
  for (const mismatch of [
    { ...delivery, organization: 'south' },
    { ...delivery, profile: 'expanded' },
    { ...delivery, components: { api: 'api-40' } },
    { ...delivery, components: { ...delivery.components, web: 'web-12' } },
  ]) {
    assert.throws(
      () => readSessionEvidence(root, { ...scope, delivery: mismatch }, [binding]),
      /Mission delivery mismatch/,
    )
  }
  const file = join(root, 'mission.json')
  const mission = read<Mission>(file)
  const altered = { ...delivery, profile: 'expanded' }
  save(file, { ...mission, mapDelivery: altered })
  assert.throws(
    () => readSessionEvidence(root, { ...scope, delivery: altered }, [binding]),
    /Session does not match the mission/,
  )
})

test('old missions still run and incomplete delivery declarations never receive map credit', async (t) => {
  const legacy = await fixture(t, {})
  const incomplete = await fixture(t, { mapDelivery: { ...delivery, components: {} } })
  const response = {
    status: 'passed',
    observations: [captured({ body: { total: 18 } }), passed(18, 18)],
  }
  const first = await legacy.run(testPlan, [2], response)
  const second = await incomplete.run(testPlan, [2], response)

  assert.throws(() => readSessionEvidence(legacy.root, first.scope, [first.binding]), /mapDelivery/)
  assert.throws(
    () => readSessionEvidence(incomplete.root, second.scope, [second.binding]),
    /component revisions/,
  )
})

test('actions that cannot save observations never support an automatic binding', async (t) => {
  const { root, run } = await fixture(t)
  const press = { action: 'press', target: '#confirm', key: 'Enter', saveAs: 'cart' }
  const { scope, binding } = await run([press, checksTotal], [2], {
    status: 'error',
    observations: [],
    error: { action: 'press', step: 1, message: 'This action produces no value to save' },
  })
  const result = readSessionEvidence(root, scope, [binding])
  assert.deepEqual(result.supportedBindings, [])
  assert.deepEqual(result.rejectedBindings, [binding.id])
  assert.equal(result.observations[0]?.checked, false)
})

test('checking for an empty member of a saved array can discriminate product values', async (t) => {
  const { root, run } = await fixture(t)
  for (const operator of ['contains', 'notContains']) {
    const actual = operator === 'contains' ? ['A', ''] : ['A', 'B']
    const step = {
      ...checksTotal,
      actual: { ref: 'cart', path: ['body', 'items'] },
      operator,
      expected: '',
    }
    const { scope, binding } = await run([capture, step], [2], {
      status: 'passed',
      observations: [
        captured({ body: { items: actual } }),
        { action: 'assert', step: 2, value: { operator, actual, expected: '' } },
      ],
    })
    const result = readSessionEvidence(root, scope, [binding])
    assert.deepEqual(result.supportedBindings, [binding.id])
    assert.equal(result.observations[0]?.checked, true)
  }
})

test('an empty item is meaningful for DOM texts but an empty substring is not', async (t) => {
  const { root, run } = await fixture(t)
  for (const property of ['texts', 'text']) {
    const step = {
      action: 'assert',
      actual: { target: '.entry', property },
      operator: 'contains',
      expected: '',
    }
    const value = {
      operator: 'contains',
      actual: property === 'texts' ? ['A', ''] : 'A',
      expected: '',
    }
    const { scope, binding } = await run([step], [1], {
      status: 'passed',
      observations: [{ action: 'assert', step: 1, value }],
    })
    const result = readSessionEvidence(root, scope, [binding])
    assert.deepEqual(result.supportedBindings, property === 'texts' ? [binding.id] : [])
    assert.equal(result.observations[0]?.checked, property === 'texts')
  }
})

test('a string receipt cannot verify a DOM list assertion', async (t) => {
  const { root, run } = await fixture(t)
  const step = {
    action: 'assert',
    actual: { target: '.entry', property: 'texts' },
    operator: 'contains',
    expected: '',
  }
  const value = { operator: 'contains', actual: 'A', expected: '' }
  const { scope, binding } = await run([step], [1], {
    status: 'passed',
    observations: [{ action: 'assert', step: 1, value }],
  })
  const result = readSessionEvidence(root, scope, [binding])
  assert.deepEqual(result.supportedBindings, [binding.id])
  assert.equal(result.observations[0]?.checked, false)
})

test('an empty substring comparison does not support automation credit', async (t) => {
  const { root, run } = await fixture(t)
  const step = { ...checksTotal, operator: 'contains', expected: '' }
  const { scope, binding } = await run([capture, step], [2], {
    status: 'passed',
    observations: [
      captured({ body: { total: 'irrelevant' } }),
      {
        action: 'assert',
        step: 2,
        value: { operator: 'contains', actual: 'irrelevant', expected: '' },
      },
    ],
  })
  const result = readSessionEvidence(root, scope, [binding])
  assert.deepEqual(result.supportedBindings, [])
  assert.deepEqual(result.rejectedBindings, [binding.id])
  assert.equal(result.observations[0]?.checked, false)
})

test('a guaranteed failure on an empty substring cannot verify the product', async (t) => {
  const { root, run } = await fixture(t)
  const step = { ...checksTotal, operator: 'notContains', expected: '' }
  const { scope, binding } = await run([capture, step], [2], {
    status: 'failed',
    observations: [captured({ body: { total: '18.00' } })],
    error: { action: 'assert', step: 2, operator: 'notContains', actual: '18.00', expected: '' },
  })
  const result = readSessionEvidence(root, scope, [binding])
  assert.deepEqual(result.supportedBindings, [])
  assert.equal(result.observations[0]?.checked, false)
})

test('a weak receipt and a supported receipt keep independent decisions for the same binding', async (t) => {
  const { root, run } = await fixture(t)
  const { scope, ref, binding } = await run(testPlan, [2], {
    status: 'passed',
    observations: [captured({ body: { total: 18 } }), passed(18, 18)],
  })
  const result = readSessionEvidence(root, { ...scope, links: [{ ...ref, link: 'L9' }, ref] }, [
    binding,
  ])
  assert.deepEqual(result.supportedBindings, [binding.id])
  assert.deepEqual(result.rejectedBindings, [binding.id])
  assert.deepEqual(
    result.observations.map(({ outcome }) => outcome),
    ['passed'],
  )
})

test('a later functional failure preserves an earlier comparison and a technical error keeps it inconclusive', async (t) => {
  const { root, run } = await fixture(t)
  const checksTax = { ...checksTotal, actual: { ref: 'cart', path: ['body', 'tax'] }, expected: 2 }
  const observations = [captured({ body: { total: 18, tax: 3 } }), passed(18, 18)]
  const failed = await run([...testPlan, checksTax], [2], {
    status: 'failed',
    observations,
    error: { action: 'assert', step: 3, operator: 'equals', actual: 3, expected: 2 },
  })
  const technical = await run([...testPlan, checksTax], [2], {
    status: 'error',
    observations,
    error: { action: 'assert', step: 3, message: 'Timeout' },
  })

  const joined = readSessionEvidence(
    root,
    { ...failed.scope, links: [failed.ref, technical.ref] },
    [failed.binding],
  )
  assert.deepEqual(joined.supportedBindings, [failed.binding.id])
  assert.deepEqual(joined.rejectedBindings, [])
  assert.deepEqual(
    joined.observations.map(({ outcome }) => outcome),
    ['passed', 'inconclusive'],
  )
})

test('the CLI imports a sealed mission and withholds automation credit when the requested link is unsupported', async (t) => {
  const { root, run } = await fixture(t)
  const result = await run(testPlan, [2], {
    status: 'passed',
    observations: [captured({ status: 200, body: { total: 18 } }), passed(18, 18)],
  })
  const workspace = mkdtempSync(join(tmpdir(), 'qa-map-cli-'))
  t.after(() => rmSync(workspace, { recursive: true, force: true }))
  renameSync(root, join(workspace, 'receipt'))
  const criterion = {
    id: result.binding.criterion,
    revision: result.binding.revision,
    source: 'policy',
    expected: 'Saved total is 18',
    module: 'Cart',
    area: 'Save',
    layer: 'backend',
    mode: 'automated',
    authority: 'approved',
    reviewer: 'policy owner',
    risk: 'high',
  }
  const sessions = [
    {
      path: 'receipt',
      session: result.scope.session,
      missionHash: result.scope.missionHash,
      links: [result.ref],
    },
  ]
  const data = {
    schema: 1,
    delivery,
    criteria: [criterion],
    bindings: [result.binding],
    observations: [] as Observation[],
    sessions,
  }
  const render = async () => {
    save(join(workspace, 'catalog.json'), data)
    const out = await main<{ directory: string }>(workspace, [
      'product-map',
      'render',
      'catalog.json',
    ])
    return read<ProductReport>(join(out.directory, 'report.json')).backend
  }
  const verified = await render()
  assert.equal(verified.covered, 1)
  assert.equal(verified.verified, 1)
  data.observations.push({
    binding: result.binding.id,
    run: 'external',
    delivery,
    testRevision: result.binding.testRevision,
    checked: true,
    outcome: 'failed',
  })
  await assert.rejects(render(), /require sealed observations/)
  data.observations.pop()
  const config = present(sessions[0])
  const missing = { ...result.ref, link: 'L44' }
  config.links.push(missing)
  const mixed = await render()
  assert.equal(mixed.covered, 1)
  assert.equal(mixed.verified, 1)

  config.links = [missing]
  const stale = await render()
  assert.equal(stale.covered, 0)
  assert.equal(stale.verified, 0)
})
