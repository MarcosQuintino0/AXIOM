import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'

import { verified } from '../../src/core/persistence/evidence.js'
import { coverageMap, critic } from '../../src/modules/coverage.js'
import { dashboard } from '../../src/modules/dashboard.js'
import { expandMatrix } from '../../src/modules/dispatch.js'
import { experiment } from '../../src/modules/investigation.js'
import { plan, schedule } from '../../src/modules/planning.js'
import { strategy } from '../../src/modules/strategy.js'
import { present, runFixture } from '../support/fixtures.js'

function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'qa-assignments-'))
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 3 }))
  return runFixture({
    root,
    dir: join(root, '.qa'),
    mission: { authorized: true, environment: 'lab', budget: { maxRuns: 4, maxSteps: 14 } },
  })
}

test('a rejected action retains the preceding observations and the reserved plan in the session', async (t) => {
  const ctx = fixture(t)
  const [draft] = expandMatrix({
    template: {
      steps: [{ action: 'text' }, { action: { param: 'command' } }, { action: 'assert' }],
    },
    cases: [{ command: 'unknown-action' }],
  })
  const response = await experiment(ctx, draft, async (options) => {
    assert.equal(options.outDir, join(ctx.dir, 'E1'))
    assert.equal(options.url, ctx.mission.url)
    assert.equal(options.timeoutMs, 45000)
    assert.deepEqual(options.steps, present(draft).steps)
    return {
      status: 'error',
      observations: [{ action: 'text', step: 1, value: 'Cart' }],
      error: { action: 'unknown-action', step: 2, message: 'Unsupported action' },
    }
  })
  assert.equal(response.remainingRuns, 3)
  assert.deepEqual(response.uncheckedAssertions, [3])
  const run = present(ctx.state.runs[0])
  assert.deepEqual(verified(ctx.dir, run, 'plan'), draft)
  assert.equal(verified(ctx.dir, run, 'result').observations?.[0]?.value, 'Cart')
  const page = dashboard(ctx)
  assert.match(page, /1 de 4/)
  assert.match(page, /3 de 14/)
  assert.match(page, /<b>1<\/b><div>Erros técnicos<\/div>/)
})

test('direct and expanded invalid plan containers fail before reserving a run', async (t) => {
  const ctx = fixture(t)
  assert.throws(
    () => expandMatrix({ template: { steps: { param: 'value' } }, cases: [{ value: 'wrong' }] }),
    /Modelo de teste/,
  )
  await assert.rejects(
    experiment(ctx, { steps: 'wrong' }, async () => assert.fail('No execution')),
    /Informe steps/,
  )
  assert.deepEqual(ctx.state.runs, [])
})

test('gap details preserve source order, omissions and decision links with or without remaining budget', (t) => {
  const ctx = fixture(t)
  plan(ctx, {
    risks: ['First', 'Second'].map((title) => ({
      title,
      priority: 'high',
      area: 'Cart',
      reason: 'Total',
      source: 'Manual',
    })),
  })
  ctx.state.omitted = { criteria: 4, impact: 2 }
  coverageMap(ctx, { decisions: [{ subject: 'R1', action: 'defer', reason: 'Waiting for data' }] })
  const first = critic(ctx, { automatic: true })
  assert.equal(first.next?.subject, 'R2')
  const review = present(ctx.state.coverage?.reviews[0])
  assert.deepEqual(
    review.priorities.map((gap) => gap.kind),
    ['untested-risk', 'omitted-risks', 'no-rules', 'untested-risk'],
  )
  assert.deepEqual(review.priorities[1]?.omitted, { criteria: 4, impact: 2 })
  assert.equal(review.priorities[3]?.decision, 'D1')
  assert.equal(review.priorities[3]?.title, 'First')
  ctx.state.closed = ctx.state.opened
  assert.deepEqual(schedule(ctx).lanes, [])
  assert.equal(critic(ctx).next, null)
})

test('the last available attempt takes precedence over ticket reproduction and discovery', (t) => {
  const ctx = fixture(t)
  const next = (runs: number, steps: number) =>
    strategy(ctx, { left: { runs, steps, stop: false }, portfolio: { unprobed: 1 } }, {})?.phase
  assert.equal(next(3, 6), 'survey')
  ctx.mission.mode = 'ticket'
  assert.equal(next(3, 6), 'reproduce')
  assert.equal(next(3, 5), 'confirm')
  assert.equal(next(1, 6), 'confirm')
  assert.equal(next(1, 1), undefined)
})
