import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'

import { compare } from '../../src/modules/compare.js'
import { compareObservations, validateChecks } from '../../src/modules/compare-observations.js'
import { prepareSteps } from '../../src/modules/compare-scope.js'
import { runFixture } from '../support/fixtures.js'

const candidate = { version: 'v2', url: 'http://localhost:3212/' }
const request = {
  candidate,
  fixture: { id: 'readonly', setup: 'synthetic inventory', synthetic: true, isolated: true },
  steps: [{ action: 'text' }],
  checks: [{ id: 'total', at: 1, rule: { source: 'Business rule', expectation: 'preserve' } }],
}

function session(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'qa-comparison-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return runFixture({
    dir,
    mission: {
      version: 'v1',
      authorized: true,
      environment: 'lab',
      comparison: { targets: [candidate] },
    },
  })
}

test('comparison plans alternate sides and preserve evidence of a failed runner', async (t) => {
  const context = session(t)
  const urls: string[] = []
  const result = await compare(context, request, ({ url }) => {
    urls.push(String(url))
    if (urls.length === 3) throw new Error('synthetic interruption')
    return { status: 'passed', observations: [{ step: 2, action: 'text', value: 'total' }] }
  })
  assert.deepEqual(urls, [
    'http://localhost:3211/',
    candidate.url,
    candidate.url,
    'http://localhost:3211/',
  ])
  assert.deepEqual(
    result.runs.map(({ status }) => status),
    ['passed', 'passed', 'error', 'passed'],
  )
  assert.deepEqual(result.viewports[0]?.runProblems, [
    { side: 'candidate', attempt: 2, error: 'runner' },
  ])
  assert.equal(result.status, 'inconclusive')
  assert.equal(result.counts.inconclusive, 1)
  const saved = await compare(context, { id: result.id })
  assert.ok('receipt' in saved)
  assert.deepEqual(saved.receipt, result.receipt)
})

test('rejecting an over-budget plan leaves no comparison history or execution directory', async (t) => {
  const context = session(t)
  context.mission.budget = { maxRuns: 3 }
  let launches = 0
  await assert.rejects(
    compare(context, request, () => {
      launches++
      return { status: 'passed' }
    }),
    /Orçamento insuficiente/,
  )
  assert.equal(launches, 0)
  assert.equal(context.state.comparisons, undefined)
  assert.equal(existsSync(join(context.dir, 'comparisons')), false)
})

test('version and fixture checks retain plan indexes and the correct secondary viewport', () => {
  const baseline = new URL('http://localhost:3211/')
  const plan = [
    { action: 'session', name: 'primary' },
    { action: 'api', url: 'http://localhost:3211/products?page=2' },
    { action: 'session', name: 'secondary' },
    { action: 'session', name: 'primary' },
  ]
  const replay = prepareSteps(plan, baseline, candidate, {
    viewport: { id: 'phone', width: 375, height: 812 },
    versionCheck: { url: '/version', path: ['version'] },
    preconditions: [{ step: 2, equals: 200, path: ['status'] }],
  })
  assert.deepEqual(replay.indexes, [1, 5, 7, 8])
  assert.equal(replay.versionStep, 2)
  assert.equal(replay.layoutStep, 9)
  assert.equal(replay.steps[4]?.url, 'http://localhost:3212/products?page=2')
  assert.equal(replay.steps[4]?.saveAs, 'qaCompareFixture2')
  assert.deepEqual(replay.steps[5]?.actual, { ref: 'qaCompareFixture2', path: ['status'] })
  assert.equal(replay.steps[6]?.width, 375)
  assert.equal(replay.steps[7]?.width, undefined)
  assert.equal(plan[1]?.url, 'http://localhost:3211/products?page=2')
})

test('matching unordered samples must retain duplicate counts and complete evidence', () => {
  const steps = [{ action: 'api' }]
  const checks = validateChecks(
    [
      {
        id: 'rows',
        at: 1,
        mode: 'unordered',
        path: ['rows'],
        rule: { expectation: 'preserve', source: 'Ledger' },
      },
    ],
    steps,
    2,
  )
  function sample(side: string, rows: number[] | undefined) {
    return {
      side,
      indexes: [1],
      artifactsVerified: true,
      result: { status: 'passed', observations: [{ step: 1, action: 'api', value: { rows } }] },
    }
  }
  function status(rows: number[] | undefined) {
    const base = sample('baseline', [2, 1, 2])
    const next = sample('candidate', rows)
    return compareObservations({
      steps,
      checks,
      fixture: { preconditions: [] },
      groups: [
        [base, base],
        [next, next],
      ],
    }).observations[0]?.status
  }
  assert.equal(status([1, 2, 2]), 'unchanged')
  assert.equal(status([1, 2]), 'regression')
  assert.equal(status(undefined), 'inconclusive')
})
