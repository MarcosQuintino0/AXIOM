import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'

import type { ExperimentPlan } from '../../src/contracts/planning.js'
import { digest } from '../../src/core/shared/hash.js'
import { save, withRun } from '../../src/core/store.js'
import type { MissionBudget, RunContext } from '../../src/core/types.js'
import { dispatch } from '../../src/modules/dispatch.js'
import { experiment } from '../../src/modules/investigation.js'
import { account, plan } from '../../src/modules/planning.js'
import { present } from '../support/fixtures.js'

function setup(t: TestContext, budget: MissionBudget = {}) {
  const root = mkdtempSync(join(tmpdir(), 'qa-dispatch-recovery-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  save(join(root, 'mission.json'), {
    mode: 'explore',
    authorized: true,
    environment: 'lab',
    prompt: 'Invoice amount',
    url: 'http://localhost:3456',
    budget: { maxRuns: 8, maxSteps: 24, maxMinutes: 5, ...budget },
  })
  return root
}

function invoice(risk: string, expected: string): ExperimentPlan {
  return {
    risks: [risk],
    hypothesis: 'The amount matches the order',
    expected,
    alternative: 'Stale price',
    source: 'Invoice',
    steps: [{ action: 'assert', actual: { target: '#total' }, operator: 'equals', expected }],
  }
}

const plans = [invoice('R1', '20'), invoice('R2', '35')]
const pass = async () => ({ status: 'passed', observations: [{ step: 1, action: 'assert' }] })
type Checkpoint = 'before' | 'reserved' | 'sealed'

function checkpoint(ctx: RunContext): Checkpoint {
  const run = ctx.state.runs[0]
  if (!run) return 'before'
  return run.resultHash ? 'sealed' : 'reserved'
}

async function interrupt(root: string, stage: Checkpoint, batch = plans) {
  let calls = 0
  await assert.rejects(
    withRun(root, 'dispatch', async (ctx) => {
      plan(ctx, {
        auto: false,
        risks: [
          { title: 'Invoice', reason: 'Amount', area: 'form', priority: 'high' },
          { title: 'Order', reason: 'Stored amount', area: 'persist', priority: 'medium' },
        ],
      })
      const saveState = ctx.flush
      ctx.flush = () => {
        saveState()
        if (ctx.state.batches?.[0]?.current && checkpoint(ctx) === stage)
          throw new Error('simulated stop')
      }
      return dispatch(ctx, { plans: batch }, async () => {
        calls++
        return pass()
      })
    }),
    /simulated stop/,
  )
  assert.equal(calls, stage === 'sealed' ? 1 : 0)
}

for (const stage of ['before', 'reserved', 'sealed'] as const) {
  test(
    'resume preserves evidence and executes only pending items after a stop at ' + stage,
    async (t) => {
      const root = setup(t)
      await interrupt(root, stage)
      const attempt = stage === 'before' ? 'B1:1' : 'E1'
      let calls = 0
      await withRun(root, 'resume', async (ctx) => {
        const batch = present(ctx.state.batches?.[0])
        assert.deepEqual(batch.current, {
          id: attempt,
          index: 1,
          ...(stage === 'before' ? {} : { reserved: true }),
        })
        const result = await dispatch(ctx, { plans, resume: batch.id }, async () => {
          calls++
          return pass()
        })
        assert.equal(calls, 1)
        assert.equal(result.current, undefined)
        assert.deepEqual(result.skipped, [])
        assert.deepEqual(
          result.executed.map(({ index, id, status, risk }) => [index, id, status, risk]),
          [
            [1, attempt, stage === 'sealed' ? 'passed' : 'interrupted', 'R1'],
            [2, stage === 'before' ? 'E1' : 'E2', 'passed', 'R2'],
          ],
        )
        assert.equal(ctx.state.runs.length, stage === 'before' ? 1 : 2)
        assert.equal(result.left.runs, stage === 'before' ? 7 : 6)
      })
      await withRun(root, 'resume', async (ctx) => {
        await assert.rejects(
          dispatch(ctx, { plans, resume: 'B1' }, async () => {
            calls++
            return pass()
          }),
          /pendentes/,
        )
        assert.equal(calls, 1)
        assert.equal(ctx.state.batches?.[0]?.executed.length, 2)
      })
    },
  )
}

for (const legacy of [false, true]) {
  test(
    'resume ignores unrelated runs for the same risk in ' +
      (legacy ? 'legacy' : 'new') +
      ' batches',
    async (t) => {
      const root = setup(t)
      await interrupt(root, 'before')
      await withRun(root, 'separate', async (ctx) => {
        if (legacy) present(ctx.state.batches?.[0]?.current).id = 'E1'
        await experiment(ctx, legacy ? invoice('R1', '999') : plans[0], pass)
      })
      await withRun(root, 'resume', async (ctx) => {
        const result = await dispatch(ctx, { plans, resume: 'B1' }, pass)
        assert.deepEqual(result.executed[0], {
          index: 1,
          id: 'B1:1',
          status: 'interrupted',
          risk: 'R1',
        })
        assert.equal(result.executed[1]?.id, 'E2')
        assert.deepEqual(
          ctx.state.runs.map((run) => run.status),
          ['passed', 'passed'],
        )
      })
    },
  )
}

test('the final interrupted item can be reconciled once even when no plans remain', async (t) => {
  const root = setup(t)
  const only = plans.slice(0, 1)
  await interrupt(root, 'reserved', only)
  let attempts = 0
  const runner = async () => {
    attempts++
    return pass()
  }
  await withRun(root, 'resume', async (ctx) => {
    const result = await dispatch(ctx, { plans: only, resume: 'B1' }, runner)
    assert.deepEqual(result.executed, [{ index: 1, id: 'E1', status: 'interrupted', risk: 'R1' }])
    assert.equal(result.current, undefined)
    assert.ok(result.finished)
  })
  await withRun(root, 'resume', async (ctx) => {
    await assert.rejects(dispatch(ctx, { plans: only, resume: 'B1' }, runner), /pendentes/)
    assert.equal(ctx.state.batches?.[0]?.executed.length, 1)
  })
  assert.equal(attempts, 0)
})

const noExecution = async (): Promise<never> =>
  assert.fail('Reconciliation must not run the product')

test('resume reconciles the last reservation once even when it consumed the only run', async (t) => {
  const root = setup(t, { maxRuns: 1 })
  const only = plans.slice(0, 1)
  await interrupt(root, 'reserved', only)
  await withRun(root, 'resume', async (ctx) => {
    const batch = present(ctx.state.batches?.[0])
    assert.deepEqual(batch.current, { index: 1, id: 'E1', reserved: true })
    assert.deepEqual(batch.skipped, [])
    const result = await dispatch(ctx, { plans: only, resume: 'B1' }, noExecution)
    assert.equal(result.current, undefined)
    assert.deepEqual(result.executed, [{ index: 1, id: 'E1', status: 'interrupted', risk: 'R1' }])
    assert.equal(result.left.runs, 0)
    assert.ok(result.finished)
  })
  await withRun(root, 'resume', async (ctx) => {
    const batch = present(ctx.state.batches?.[0])
    assert.equal(batch.current, undefined)
    assert.equal(batch.executed.length, 1)
    await assert.rejects(
      dispatch(ctx, { plans: only, resume: 'B1' }, noExecution),
      /orçamento esgotado/,
    )
    assert.equal(batch.executed.length, 1)
    assert.equal(ctx.state.runs.length, 1)
  })
})

for (const limit of ['runs', 'steps', 'seconds', 'tokens'] as const) {
  test(
    'resume preserves sealed evidence and skipped items with no remaining ' + limit,
    async (t) => {
      const root = setup(t, {
        maxRuns: limit === 'runs' ? 1 : 8,
        maxSteps: limit === 'steps' ? 1 : 24,
        maxTokens: 10,
      })
      await interrupt(root, 'sealed')
      await withRun(root, 'resume', async (ctx) => {
        if (limit === 'seconds') ctx.state.opened = new Date(Date.now() - 600000).toISOString()
        if (limit === 'tokens') account(ctx, { agent: 'tester', input: 8, output: 2 })
        const original = structuredClone(ctx.state.runs)
        const result = await dispatch(ctx, { plans, resume: 'B1' }, noExecution)
        assert.equal(result.left[limit], 0)
        assert.equal(result.left.stop, true)
        assert.equal(result.current, undefined)
        assert.deepEqual(result.skipped, [2])
        assert.deepEqual(result.executed, [{ index: 1, id: 'E1', status: 'passed', risk: 'R1' }])
        await assert.rejects(
          dispatch(ctx, { plans, resume: 'B1' }, noExecution),
          /orçamento esgotado/,
        )
        assert.deepEqual(ctx.state.batches?.[0]?.skipped, [2])
        assert.deepEqual(ctx.state.runs, original)
      })
    },
  )
}

test('no budget never allows new work, altered plans, mismatched IDs or a closed session', async (t) => {
  const root = setup(t, { maxRuns: 1 })
  await interrupt(root, 'reserved')
  await withRun(root, 'resume', async (ctx) => {
    const original = structuredClone(ctx.state.batches)
    await assert.rejects(dispatch(ctx, { plans }, noExecution), /orçamento esgotado/)
    const changed = [invoice('R1', '20'), invoice('R2', '36')]
    await assert.rejects(
      dispatch(ctx, { plans: changed, resume: 'B1' }, noExecution),
      /conteúdo mudou/,
    )
    await assert.rejects(dispatch(ctx, { plans, resume: 'B2' }, noExecution), /conteúdo mudou/)
    ctx.state.closed = new Date().toISOString()
    await assert.rejects(dispatch(ctx, { plans, resume: 'B1' }, noExecution), /Sessão fechada/)
    assert.deepEqual(ctx.state.batches, original)
    assert.equal(ctx.state.runs.length, 1)
  })
})

test('a predicted legacy ID cannot claim an identical plan already executed by another batch', async (t) => {
  const root = setup(t)
  await interrupt(root, 'before')
  await withRun(root, 'dispatch', async (ctx) => {
    present(ctx.state.batches?.[0]?.current).id = 'E1'
    const other = await dispatch(ctx, { plans: plans.slice(0, 1) }, pass)
    assert.equal(other.id, 'B2')
    assert.equal(other.executed[0]?.id, 'E1')
  })
  await withRun(root, 'resume', async (ctx) => {
    const result = await dispatch(ctx, { plans, resume: 'B1' }, pass)
    assert.deepEqual(result.executed[0], {
      index: 1,
      id: 'B1:1',
      status: 'interrupted',
      risk: 'R1',
    })
    assert.equal(result.executed[1]?.id, 'E2')
    assert.equal(ctx.state.batches?.[1]?.executed[0]?.id, 'E1')
  })
})

test('a legacy prediction cannot claim an identical standalone execution', async (t) => {
  const root = setup(t, { maxRuns: 1 })
  const only = plans.slice(0, 1)
  await interrupt(root, 'before', only)
  await withRun(root, 'separate', async (ctx) => {
    present(ctx.state.batches?.[0]?.current).id = 'E1'
    await experiment(ctx, only[0], pass)
  })
  await withRun(root, 'resume', async (ctx) => {
    const result = await dispatch(ctx, { plans: only, resume: 'B1' }, noExecution)
    assert.deepEqual(result.executed, [{ index: 1, id: 'B1:1', status: 'interrupted', risk: 'R1' }])
    assert.equal(result.current, undefined)
    assert.equal(ctx.state.runs.length, 1)
    assert.equal(ctx.state.runs[0]?.status, 'passed')
  })
})

test('only the batch linked at reservation can claim the run when two current IDs match', async (t) => {
  const root = setup(t, { maxRuns: 1 })
  await interrupt(root, 'before')
  const only = plans.slice(0, 1)
  await assert.rejects(
    withRun(root, 'dispatch', async (ctx) => {
      present(ctx.state.batches?.[0]?.current).id = 'E1'
      const saveState = ctx.flush
      ctx.flush = () => {
        saveState()
        if (ctx.state.batches?.[1]?.current && checkpoint(ctx) === 'sealed')
          throw new Error('stop after seal')
      }
      return dispatch(ctx, { plans: only }, pass)
    }),
    /stop after seal/,
  )
  await withRun(root, 'resume', async (ctx) => {
    assert.deepEqual(
      ctx.state.batches?.map((batch) => batch.current),
      [
        { id: 'E1', index: 1 },
        { id: 'E1', index: 1, reserved: true },
      ],
    )
    const legacy = await dispatch(ctx, { plans, resume: 'B1' }, noExecution)
    assert.deepEqual(legacy.executed, [{ index: 1, id: 'B1:1', status: 'interrupted', risk: 'R1' }])
    assert.deepEqual(legacy.skipped, [2])
    assert.equal(ctx.state.batches?.[1]?.current?.id, 'E1')
  })
  await withRun(root, 'resume', async (ctx) => {
    const actual = await dispatch(ctx, { plans: only, resume: 'B2' }, noExecution)
    assert.deepEqual(actual.executed, [{ index: 1, id: 'E1', status: 'passed', risk: 'R1' }])
    assert.equal(actual.current, undefined)
    assert.equal(ctx.state.runs.length, 1)
  })
})

test('dispatch checks every pending plan before the first reservation and accepts long API runs', async (t) => {
  const root = setup(t, { maxSteps: 101 })
  await withRun(root, 'dispatch', async (ctx) => {
    plan(ctx, { auto: false, risks: [{ title: 'Price', reason: 'Amount' }] })
    const first = invoice('R1', '20')
    const calls = Array.from({ length: 101 }, () => ({ action: 'api', url: '/total' }))
    const run = { ...first, steps: calls }
    for (const [steps, error] of [
      [[{ action: 'press' }], /press exige target/],
      [[...calls.slice(0, 100), { action: 'snapshot' }], /100 passos/],
    ] as const) {
      await assert.rejects(
        dispatch(ctx, { plans: [first, { ...first, steps: [...steps] }] }, noExecution),
        error,
      )
      assert.deepEqual(ctx.state.runs, [])
      assert.equal(ctx.state.batches, undefined)
    }
    const batch = await dispatch(ctx, { plans: [run] }, async ({ steps }) => {
      assert.equal(steps?.length, 101)
      return { status: 'passed', observations: [] }
    })
    assert.equal(batch.executed[0]?.id, 'E1')
    assert.equal(batch.left.steps, 0)
  })
})

test('resume reconciles a legacy attempt even if its steps no longer pass admission', async (t) => {
  const root = setup(t)
  await interrupt(root, 'before')
  await withRun(root, 'resume', async (ctx) => {
    const legacy = [{ ...invoice('R1', '20'), steps: [{ action: 'press' }] }, invoice('R2', '35')]
    const batch = present(ctx.state.batches?.[0])
    batch.signature = digest(JSON.stringify(legacy))
    const result = await dispatch(ctx, { plans: legacy, resume: batch.id }, pass)
    assert.deepEqual(
      result.executed.map(({ status }) => status),
      ['interrupted', 'passed'],
    )
    assert.equal(ctx.state.runs.length, 1)
  })
})
