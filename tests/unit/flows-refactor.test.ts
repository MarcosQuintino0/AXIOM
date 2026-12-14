import assert from 'node:assert/strict'
import test from 'node:test'

import type { ExperimentPlan, Probe, Risk } from '../../src/contracts/planning.js'
import { challenge, type ComparisonModels, recordComparison } from '../../src/modules/challenges.js'
import { applyProbeResults, flowReview, journey, validateProbes } from '../../src/modules/flows.js'
import { canonicalDigest, scenarioSignature } from '../../src/modules/scenario.js'

const candidate: Risk = {
  id: 'R1',
  area: 'Billing',
  title: 'Invoice',
  reason: 'Totals',
  priority: 'high',
  source: 'fixture',
  at: 'start',
  after: [],
  flow: {
    from: 'Draft',
    event: 'Save',
    to: 'Posted',
    effects: ['Tax', 'Discount'],
    strategies: ['boundary', 'order'],
  },
}
const probe: Probe = {
  risk: 'R1',
  effect: 1,
  step: 2,
  role: 'control',
  condition: 'plain',
  strategy: 'boundary',
  signature: 's1',
  reached: false,
  outcome: 'pending',
}

test('a reused probe keeps evidence precedence, discards old failure keys and distinguishes missing from interrupted checks', () => {
  const reused: Probe = { ...probe }
  const missing: Probe = { ...probe, step: 3 }
  const records = [reused, missing]
  const failure = { action: 'assert', operator: 'equals', step: 2, actual: 0, expected: false }
  applyProbeResults(records, { status: 'failed', error: failure }, [
    { risk: 'R1', step: 2, outcome: 'failed' },
  ])
  assert.equal(reused.failure, canonicalDigest(['equals', 0, false]))
  assert.equal(reused.reached, true)
  assert.equal(missing.outcome, 'pending')
  applyProbeResults(records, { status: 'error', error: failure }, [])
  assert.equal(reused.outcome, 'technical')
  assert.ok(!Object.hasOwn(reused, 'failure'))
  applyProbeResults(
    records,
    { status: 'passed', observations: [{ step: 2, action: 'assert' }] },
    [],
  )
  assert.equal(reused.outcome, 'insufficient')
  applyProbeResults(
    records,
    { status: 'interrupted', unsettledNetwork: [{ message: 'pending' }] },
    [{ risk: 'R1', step: 2, outcome: 'passed' }],
  )
  assert.equal(reused.outcome, 'passed')
  assert.equal(reused.reached, false)
})

test('validates product steps before reserving a probe slot and keeps the original failure ordering', () => {
  const plan: ExperimentPlan = {
    steps: [{ action: 'api' }, { action: 'assert' }],
    probes: [probe, { ...probe, role: 'challenge' }],
  }
  const requested: number[] = []
  assert.throws(
    () =>
      validateProbes({ candidates: [candidate] }, plan, ['R1'], (_, index) => {
        requested.push(index)
        return true
      }),
    /Já existe um probe/,
  )
  assert.deepEqual(requested, [2, 2])
  assert.throws(
    () => validateProbes({ candidates: [candidate] }, plan, ['R1'], () => false),
    /asserção do produto/,
  )
})

test('reconstructs a legacy signature once per run without mutating the ledger', () => {
  const attempts: Probe[] = [
    { ...probe, outcome: 'passed' },
    { ...probe, effect: 2, outcome: 'passed' },
  ]
  const before = structuredClone(attempts)
  let reads = 0
  const state = {
    candidates: [candidate],
    runs: [{ id: 'E1', status: 'passed', steps: 2, probes: attempts, planHash: 'stored' }],
  }
  const results = flowReview(state, false, new Set(), () => {
    reads++
    return { steps: [{ action: 'check' }, { action: 'assert' }] }
  })
  assert.equal(reads, 1)
  assert.deepEqual(attempts, before)
  assert.equal(results?.observed, 2)
  assert.equal(results?.next?.strategy, 'boundary')
  assert.equal(results?.next?.effect, 1)
  assert.equal(results?.next?.role, 'challenge')
  assert.equal(flowReview(state, true)?.next, null)
  assert.equal(flowReview({ ...state, closed: 'today' })?.next, null)
  assert.equal(JSON.stringify(results).includes('signature'), false)
})

test('prioritizes a dependent risk after a divergence and preserves stable ties', () => {
  const second = { ...candidate, id: 'R2', priority: 'low' as const, after: ['R0'] }
  const third = { ...candidate, id: 'R3', priority: 'medium' as const, after: ['R0'] }
  const diverged = new Set(['R0'])
  const risks = { candidates: [candidate, second, third] }
  assert.equal(flowReview(risks)?.next?.risk, 'R1')
  assert.equal(flowReview(risks, false, diverged)?.next?.risk, 'R3')
  assert.equal(flowReview({ candidates: [candidate, second] }, false, diverged)?.next?.risk, 'R1')
})

test('a return journey is only covered by a later observation in the same run', () => {
  const edge = {
    risk: 'R1',
    priority: 'high' as const,
    from: ' Draft ',
    to: 'Posted',
    effects: [{ attempts: [{ run: 'E1', step: 3, outcome: 'passed' as const }] }],
  }
  const revert = {
    risk: 'R2',
    priority: 'low' as const,
    from: 'posted',
    to: 'draft',
    effects: [{ attempts: [{ run: 'E1', step: 4, outcome: 'failed' as const }] }],
  }
  const edges = [edge, revert]
  assert.deepEqual(journey({ edges })?.via, ['R2', 'R1'])
  assert.equal(journey({ edges, next: { role: 'confirmation' } }), undefined)
  revert.effects = [{ attempts: [{ run: 'E2', step: 4, outcome: 'failed' as const }] }]
  assert.deepEqual(journey({ edges })?.via, ['R1', 'R2'])
})

test('canonicalizes API aliases and ignores actions after the last capture unless reading a live target', () => {
  function signature(alias: string, change: string, live: boolean) {
    return scenarioSignature(
      [
        { action: 'api', url: '/items', saveAs: alias },
        {
          action: 'api',
          pathSegments: [{ ref: alias }],
          query: { id: { ref: alias } },
          body: { items: [{ ref: alias }] },
          resolveRefs: true,
          saveAs: 'total',
        },
        { action: 'fill', value: change },
        {
          action: 'assert',
          actual: live ? { target: '#total' } : { ref: 'total' },
          expected: { ref: 'total' },
        },
      ],
      4,
    )
  }
  assert.equal(signature('item', 'one', false), signature('invoice', 'two', false))
  assert.notEqual(signature('item', 'one', true), signature('invoice', 'two', true))
})

test('rejecting any comparison permanently retires that explanation alone', () => {
  const models: ComparisonModels = new Map()
  function add(url: string, value: number, passed: boolean) {
    recordComparison(models, {
      context: 'setup',
      request: { url, body: { total: value } },
      path: ['total'],
      ref: { run: 'E' + value, step: 2 },
      value,
      passed,
    })
  }
  for (const url of ['/first', '/second']) {
    add(url, 1, true)
    add(url, 2, true)
  }
  assert.equal(challenge(models)?.kind, 'copy')
  add('/first', 3, false)
  add('/first', 4, true)
  assert.deepEqual(
    challenge(models)?.examples.map((x) => x.run),
    ['E1', 'E2'],
  )
  add('/second', 5, false)
  assert.equal(challenge(models), undefined)
})
