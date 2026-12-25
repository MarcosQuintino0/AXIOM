import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'

import { save } from '../../src/core/persistence/json.js'
import { withRun } from '../../src/core/session/transaction.js'
import { compare } from '../../src/modules/compare.js'
import { compareObservations } from '../../src/modules/compare-observations.js'
import {
  type EvidenceGap,
  readEvidenceTrace,
  type TraceStep,
} from '../../src/modules/evidence-trace/index.js'
import {
  type ExplorationAttempt,
  selectWork,
  summarize,
} from '../../src/modules/exploration-search.js'
import { explorationSpec } from '../../src/modules/exploration-spec.js'
import { experiment } from '../../src/modules/investigation.js'
import { plan } from '../../src/modules/planning.js'
import { declareOperations, portfolio } from '../../src/modules/portfolio.js'
import { present, runFixture } from '../support/fixtures.js'

function lab(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'qa-analysis-'))
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 3 }))
  return runFixture({ dir, mission: { authorized: true, environment: 'lab' } })
}

test('comparison history rechecks the last replay even when the summary is intact', async (t) => {
  const ctx = lab(t)
  const candidate = { version: 'v2', url: 'http://localhost:3212/' }
  ctx.mission.version = 'v1'
  ctx.mission.comparison = { targets: [candidate] }
  const report = await compare(
    ctx,
    {
      candidate,
      fixture: { id: 'cart', setup: 'empty cart', synthetic: true, isolated: true },
      steps: [{ action: 'text' }],
      checks: [{ id: 'total', at: 1, rule: { source: 'Cart contract', expectation: 'preserve' } }],
    },
    () => ({ status: 'passed', observations: [{ step: 2, action: 'text', value: '0' }] }),
  )
  assert.equal(report.status, 'unchanged')
  const receipt = present(report.runs.at(-1)?.result)
  writeFileSync(join(ctx.dir, 'comparisons', report.id, receipt.path), '{}')
  await assert.rejects(compare(ctx, { id: report.id }), /Evidência alterada/)
})

test('snapshots ignore only the local origin and report missing properties separately from null', () => {
  function view(side: string, origin: string, fields: object) {
    return {
      side,
      origin,
      indexes: [],
      artifactsVerified: true,
      result: { status: 'passed', finalSnapshot: { url: origin + '/cart?items=2', ...fields } },
    }
  }
  function assess(fields: object) {
    const baseline = view('baseline', 'http://localhost:3211', { cart: { total: null } })
    const candidate = view('candidate', 'http://localhost:3212', fields)
    return present(
      compareObservations({
        steps: [],
        checks: [
          {
            id: 'cart',
            at: 'accessibility',
            layer: 'accessibility',
            rule: { source: 'Cart', expectation: 'preserve' },
          },
        ],
        fixture: { preconditions: [] },
        groups: [
          [baseline, baseline],
          [candidate, candidate],
        ],
      }).observations[0],
    )
  }
  assert.equal(assess({ cart: { total: null } }).status, 'unchanged')
  const absent = assess({ cart: { tax: null } })
  assert.equal(absent.status, 'regression')
  assert.deepEqual(absent.changedPaths, [
    ['cart', 'total'],
    ['cart', 'tax'],
  ])
  assert.equal(assess({ truncated: true }).status, 'inconclusive')
})

test('the first evidence gap refers to a concrete decision even before a report exists', async (t) => {
  const { dir, mission } = lab(t)
  save(join(dir, 'mission.json'), mission)
  const risk = { title: 'Cart fee', source: 'Cart rule', reason: 'Fees affect the total' }
  await withRun(dir, 'plan', (ctx) => plan(ctx, { auto: false, risks: [risk] }))
  const trace = readEvidenceTrace(dir)
  const gap: EvidenceGap = { stage: 'plan', ref: '.qa/state.json#runs', code: 'missing-experiment' }
  const decision: TraceStep = {
    stage: gap.stage,
    ref: gap.ref,
    at: null,
    facts: {},
    issues: [gap.code],
  }
  assert.deepEqual(trace.firstGap, gap)
  assert.deepEqual(
    trace.decisions.find((item) => item.ref === gap.ref),
    decision,
  )
  assert.deepEqual(
    trace.gaps.map((item) => item.code),
    ['missing-experiment', 'missing-conclusion'],
  )
  assert.deepEqual(trace.decisions[0]?.facts, { request: mission.prompt, mode: mission.mode })
  assert.equal(trace.decisions.find((item) => item.stage === 'risk')?.facts.reason, risk.reason)
})

const scenario = {
  id: 'fees',
  title: 'Check fee',
  source: 'Fee rule',
  expected: 'No fee',
  alternative: 'Plan expired',
  steps: [
    { action: 'navigate', url: '/', removable: true },
    { action: 'api', url: '/fee', saveAs: 'fee' },
  ],
  checks: [
    {
      id: 'free',
      kind: 'property',
      operator: 'equals',
      actual: { ref: 'fee', path: ['body'] },
      expected: 0,
    },
  ],
}
test('a triggered control needs remaining case capacity and cites the activating run', () => {
  const dependent = {
    ...scenario,
    id: 'quote',
    when: { scenario: 'fees', outcome: 'passed' },
    parameters: { amount: [1, 2] },
    control: { amount: 1 },
    steps: [
      { action: 'api', url: '/quote', body: { amount: { $param: 'amount' } }, saveAs: 'fee' },
    ],
  }
  const budget = { runs: 3, steps: 10, stop: false }
  const spec = explorationSpec(runFixture({}), { scenarios: [scenario, dependent] }, 3)
  const first = present(selectWork(spec, [], budget).selected)
  assert.equal(first.phase, 'case')
  assert.equal(first.scenario, 'fees')
  const attempt: ExplorationAttempt = { ...first, number: 1, outcome: 'passed', run: 'E1' }
  assert.deepEqual(selectWork({ ...spec, maxCases: 1 }, [attempt], budget).choices, [])
  const control = present(selectWork(spec, [attempt], budget).selected)
  assert.equal(control.phase, 'control')
  assert.equal(control.evidence, 'E1')
  assert.deepEqual(control.variant.indices, [0])
})

test('shrinking waits for exact replay evidence and reserves enough budget to confirm the reduction', () => {
  const spec = explorationSpec(runFixture({}), { scenarios: [scenario] }, 8)
  const failure = { check: 'free', operator: 'equals', signature: 'positive', evidence: 'fee=5' }
  const first: ExplorationAttempt = {
    number: 1,
    scenario: 'fees',
    phase: 'case',
    variant: { indices: [], removed: [] },
    outcome: 'failed',
    run: 'E1',
    failure,
  }
  const budget = { runs: 2, steps: 4, stop: false }
  const replay = present(selectWork(spec, [first], budget).selected)
  assert.equal(replay.phase, 'replay')
  assert.equal(replay.replayOf, 1)
  assert.equal(replay.evidence, 'E1')
  const second: ExplorationAttempt = { ...first, ...replay, number: 2, run: 'E2' }
  const different = { ...second, failure: { ...failure, evidence: 'fee=6' } }
  assert.equal(summarize(spec, [first, different]).divergences[0]?.status, 'unconfirmed')
  assert.equal(selectWork(spec, [first, different], budget).selected, undefined)
  const attempts = [first, second]
  assert.equal(selectWork(spec, attempts, { ...budget, steps: 3 }).selected, undefined)
  assert.equal(selectWork(spec, attempts, { ...budget, runs: 1 }).selected, undefined)
  const shrink = present(selectWork(spec, attempts, budget).selected)
  assert.equal(shrink.phase, 'shrink')
  assert.deepEqual(shrink.variant.removed, [0])
  assert.equal(shrink.evidence, 'E2')
  attempts.push({ ...first, ...shrink, number: 3, run: 'E3' })
  const confirm = present(selectWork(spec, attempts, { ...budget, runs: 1, steps: 2 }).selected)
  assert.equal(confirm.phase, 'confirm-shrink')
  assert.equal(confirm.replayOf, 3)
  assert.equal(confirm.evidence, 'E3')
})

test('portfolio distinguishes empty, blank and nonempty inputs and credits the failed assertion', async (t) => {
  const ctx = lab(t)
  declareOperations(ctx, ['Quote'])
  for (const [index, text] of ['', ' ', 'a', 'b'].entries()) {
    const passed = index !== 3
    const input = {
      hypothesis: 'A quote is available',
      expected: 'Quote accepted',
      source: 'Quote rule',
      alternative: 'Unsupported label',
      operations: [{ name: 'Quote', steps: [1] }],
      steps: [
        { action: 'api', url: '/quote', method: 'POST', body: { text }, saveAs: 'quote' },
        {
          action: 'assert',
          actual: { ref: 'quote', path: ['body', 'accepted'] },
          operator: 'equals',
          expected: true,
        },
      ],
    }
    const observation = {
      step: 1,
      action: 'api',
      saveAs: 'quote',
      value: { status: 200, body: { accepted: passed } },
    }
    const verdict = { operator: 'equals', actual: passed, expected: true }
    await experiment(ctx, input, async () =>
      passed
        ? {
            status: 'passed',
            observations: [observation, { step: 2, action: 'assert', value: verdict }],
          }
        : {
            status: 'failed',
            observations: [observation],
            error: { step: 2, action: 'assert', ...verdict },
          },
    )
  }
  const operation = present(portfolio(ctx)?.operations[0])
  assert.equal(operation.checks, 4)
  assert.equal(operation.bodyShapes, 3)
  assert.equal(operation.onlyBoolean, undefined)
  assert.deepEqual(operation.check, { run: 'E4', step: 2, source: 1, outcome: 'failed' })
})

test('the next sample of a small space observes the most values not yet tried', () => {
  const two = [1, 2]
  const combined = {
    ...scenario,
    parameters: { plan: two, channel: two, region: two },
    steps: [
      {
        action: 'api',
        url: '/fee',
        query: {
          plan: { $param: 'plan' },
          channel: { $param: 'channel' },
          region: { $param: 'region' },
        },
        saveAs: 'fee',
      },
    ],
  }
  const tried: ExplorationAttempt = {
    number: 1,
    scenario: 'fees',
    phase: 'case',
    variant: { indices: [0, 0, 0], removed: [] },
    outcome: 'passed',
    run: 'E1',
  }
  const budget = { runs: 8, steps: 20, stop: false }
  for (const seed of ['one', 'two', 'three', 'four', 'five']) {
    const spec = explorationSpec(runFixture({}), { seed, scenarios: [combined] }, 8)
    const next = present(selectWork(spec, [tried], budget).selected)
    assert.deepEqual(next.variant.indices, [1, 1, 1], seed)
  }
})
