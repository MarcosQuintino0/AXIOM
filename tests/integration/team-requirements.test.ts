import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'

import type {
  ExperimentPlan,
  ExperimentResult,
  ExperimentStep,
} from '../../src/contracts/planning.js'
import { save, withRun } from '../../src/core/store.js'
import type { RunContext } from '../../src/core/types.js'
import { experiment } from '../../src/modules/investigation.js'
import { plan } from '../../src/modules/planning.js'
import { orchestrate, pulse, team } from '../../src/modules/team.js'
import { field, record } from '../support/fixtures.js'

interface Requirement {
  parent: string
  child: string
  source: string
  position: number
  steps: ExperimentStep[]
}

// Distinct areas map to distinct specialist roles, so availability depends only on the gate.
const risks = [
  { title: 'Alpha record', area: 'api', priority: 'medium', reason: 'Synthetic prerequisite' },
  { title: 'Beta record', area: 'banco', priority: 'high', reason: 'Synthetic dependent' },
  { title: 'Gamma record', area: 'tela', priority: 'low', reason: 'Synthetic dependent' },
  { title: 'Delta record', area: 'acessibilidade', priority: 'low', reason: 'Synthetic peer' },
]

const assertion = (target: string): ExperimentStep => ({
  action: 'assert',
  actual: { target: '#' + target },
  operator: 'equals',
  expected: 'Yes',
})
const gate = (risk: string) => [assertion(risk + '-ready'), assertion(risk + '-done')]
const requirement = (parent: string, child: string): Requirement => ({
  parent,
  child,
  source: 'Synthetic rule ' + parent,
  position: 2,
  steps: gate(parent),
})

function setup(t: TestContext, requirements?: unknown, maxAgents = 4) {
  const root = mkdtempSync(join(tmpdir(), 'qa-team-requirements-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  save(join(root, 'mission.json'), {
    mode: 'explore',
    environment: 'lab',
    authorized: true,
    url: 'http://localhost:3456',
    prompt: 'Synthetic prerequisite gate',
    budget: { maxAgents, maxRuns: 12, maxSteps: 80, maxMinutes: 10 },
    ...(requirements === undefined ? {} : { requirements }),
  })
  return root
}

function session<T>(root: string, action: (ctx: RunContext) => Promise<T>) {
  return withRun(root, 'test', async (ctx) => {
    plan(ctx, { auto: false, risks })
    return action(ctx)
  })
}

function prerequisite(edge: Requirement, overrides: Partial<ExperimentPlan> = {}): ExperimentPlan {
  return {
    risks: [edge.parent],
    hypothesis: 'The prerequisite holds',
    expected: 'Yes',
    alternative: 'The prerequisite is missing',
    source: edge.source,
    steps: structuredClone(edge.steps),
    riskChecks: [{ risk: edge.parent, step: edge.position }],
    ...overrides,
  }
}

const dependent = (risk: string): ExperimentPlan => ({
  hypothesis: 'The dependent holds',
  expected: 'Yes',
  alternative: 'The dependent is missing',
  source: 'Synthetic rule ' + risk,
  steps: [assertion(risk + '-value')],
})

const reached =
  (...steps: number[]) =>
  async (): Promise<ExperimentResult> => ({
    status: 'passed',
    observations: steps.map((step) => ({ action: 'assert', step })),
  })
const passed = reached(1, 2)
const failedAtSecond = async (): Promise<ExperimentResult> => ({
  status: 'failed',
  observations: [{ action: 'assert', step: 1 }],
  error: { action: 'assert', step: 2, operator: 'equals', actual: 'No', expected: 'Yes' },
})
const unavailable = async (): Promise<ExperimentResult> => ({ status: 'error', message: 'down' })

const available = (ctx: RunContext) => pulse(ctx).available.map((job) => job.risk)
const claim = (ctx: RunContext, agent: string, risk?: string) =>
  team(ctx, { action: 'claim', agent, ...(risk === undefined ? {} : { risk }) })

async function assertBlocked(ctx: RunContext, risk: string) {
  assert.ok(!available(ctx).includes(risk))
  await assert.rejects(claim(ctx, 'qa-blocked', risk))
}

async function executeDependent(ctx: RunContext, id: string, agent: string, risk: string) {
  const result = await team(
    ctx,
    { action: 'execute', id, agent, plan: dependent(risk), note: 'Dependent check' },
    passed,
  )
  assert.equal(field(result, 'status'), 'passed')
}

function rewrite(ctx: RunContext, run: string, kind: 'plan' | 'result', change: string) {
  const file = join(ctx.dir, run, kind + '.json')
  const sealed = readFileSync(file, 'utf8')
  const next =
    change === 'whitespace'
      ? sealed + '\n'
      : JSON.stringify({ ...record(JSON.parse(sealed)), source: change })
  writeFileSync(file, next)
}

for (const requirements of [undefined, []]) {
  test(
    'a mission with ' +
      (requirements ? 'empty' : 'absent') +
      ' requirements keeps risks assignable',
    async (t) => {
      await session(setup(t, requirements), async (ctx) => {
        assert.deepEqual(available(ctx).sort(), ['R1', 'R2', 'R3', 'R4'])
        const job = await claim(ctx, 'qa-free', 'R2')
        await executeDependent(ctx, job.id, 'qa-free', 'R2')
      })
    },
  )
}

const valid = requirement('R1', 'R2')
const malformed: [string, unknown][] = [
  ['a non-array value', { ...valid }],
  ['a non-object edge', ['R1']],
  ['a missing child', [{ ...valid, child: undefined }]],
  ['an empty parent', [{ ...valid, parent: '' }]],
  ['a non-string source', [{ ...valid, source: 7 }]],
  ['a blank source', [{ ...valid, source: '  ' }]],
  ['a zero position', [{ ...valid, position: 0 }]],
  ['a fractional position', [{ ...valid, position: 1.5 }]],
  ['a textual position', [{ ...valid, position: '2' }]],
  ['a position past the steps', [{ ...valid, position: 3 }]],
  [
    'a position on a non-assert step',
    [{ ...valid, position: 1, steps: [{ action: 'text', target: '#R1-ready' }, gate('R1')[1]] }],
  ],
  ['empty steps', [{ ...valid, steps: [] }]],
  ['non-array steps', [{ ...valid, steps: {} }]],
  ['a step without an action', [{ ...valid, steps: [{ target: '#R1' }, gate('R1')[1]] }]],
  ['a self edge', [requirement('R1', 'R1')]],
  ['a two-risk cycle', [requirement('R1', 'R2'), requirement('R2', 'R1')]],
  [
    'a three-risk cycle',
    [requirement('R1', 'R2'), requirement('R2', 'R3'), requirement('R3', 'R1')],
  ],
  ['an unknown parent', [requirement('R9', 'R2')]],
  ['an unknown child', [requirement('R1', 'R9')]],
]

for (const [name, requirements] of malformed) {
  test('pulse rejects requirements with ' + name + ' before any assignment', async (t) => {
    await session(setup(t, requirements), async (ctx) => {
      const board = pulse(ctx)
      assert.deepEqual(board.available, [])
      assert.equal(board.deferred?.length, 4)
      assert.ok(
        board.deferred?.every(({ reason }) =>
          ['malformed-requirements', 'unknown-risk', 'requirement-cycle'].includes(reason),
        ),
      )
      await assert.rejects(claim(ctx, 'qa-any'))
      assert.equal((ctx.state.jobs ?? []).length, 0)
      assert.equal(ctx.state.runs.length, 0)
    })
  })
}

test('a dependent waits for evidence at the declared assertion, including sole-risk credit', async (t) => {
  await session(setup(t, [valid]), async (ctx) => {
    assert.deepEqual(available(ctx).sort(), ['R1', 'R3', 'R4'])
    await assertBlocked(ctx, 'R2')
    const { riskChecks: _implicit, ...implicit } = prerequisite(valid)
    await experiment(ctx, implicit, passed)
    assert.ok(available(ctx).includes('R2'))
    const attempts: [ExperimentPlan, () => Promise<ExperimentResult>][] = [
      [prerequisite(valid, { riskChecks: [] }), passed],
      [prerequisite(valid, { riskChecks: [{ risk: 'R1', step: 1 }] }), passed],
      [prerequisite(valid), reached(1)],
      [prerequisite(valid), failedAtSecond],
      [prerequisite(valid), unavailable],
    ]
    for (const [attempt, runner] of attempts) {
      await experiment(ctx, attempt, runner)
      await assertBlocked(ctx, 'R2')
    }
    await experiment(ctx, prerequisite(valid), passed)
    assert.ok(available(ctx).includes('R2'))
    const job = await claim(ctx, 'qa-child', 'R2')
    await executeDependent(ctx, job.id, 'qa-child', 'R2')
  })
})

test('only the latest linked run with the exact source and steps unlocks a dependent', async (t) => {
  await session(setup(t, [valid]), async (ctx) => {
    await experiment(ctx, prerequisite(valid, { source: 'Another rule' }), passed)
    await assertBlocked(ctx, 'R2')
    const altered = [assertion('R1-ready'), assertion('R1-other')]
    await experiment(ctx, prerequisite(valid, { steps: altered }), passed)
    await assertBlocked(ctx, 'R2')
    await experiment(ctx, prerequisite(valid), passed)
    assert.ok(available(ctx).includes('R2'))
    // A newer attempt mentioning the parent without proof cannot inherit the older pass.
    await experiment(
      ctx,
      {
        ...dependent('R4'),
        risks: ['R1', 'R4'],
        riskChecks: [{ risk: 'R4', step: 1 }],
      },
      reached(1),
    )
    await assertBlocked(ctx, 'R2')
    await experiment(ctx, prerequisite(valid, { source: 'Another rule' }), passed)
    await assertBlocked(ctx, 'R2')
  })
})

const tampering: [string, 'plan' | 'result', string, Partial<ExperimentPlan>][] = [
  ['an appended byte in the plan', 'plan', 'whitespace', {}],
  ['an appended byte in the result', 'result', 'whitespace', {}],
  ['a plan forged to match the source', 'plan', valid.source, { source: 'Another rule' }],
]

for (const [name, kind, change, overrides] of tampering) {
  test('sealed prerequisite evidence with ' + name + ' does not unlock a dependent', async (t) => {
    await session(setup(t, [valid]), async (ctx) => {
      await experiment(ctx, prerequisite(valid, overrides), passed)
      if (!Object.keys(overrides).length) assert.ok(available(ctx).includes('R2'))
      rewrite(ctx, 'E1', kind, change)
      await assert.rejects(claim(ctx, 'qa-child', 'R2'))
      assert.equal((ctx.state.jobs ?? []).length, 0)
    })
  })
}

test('a stale ancestor blocks every transitive dependent until it passes again', async (t) => {
  const second = requirement('R2', 'R3')
  await session(setup(t, [valid, second]), async (ctx) => {
    assert.ok(available(ctx).includes('R1'))
    await assertBlocked(ctx, 'R2')
    await assertBlocked(ctx, 'R3')
    await experiment(ctx, prerequisite(valid), passed)
    assert.ok(available(ctx).includes('R2'))
    await assertBlocked(ctx, 'R3')
    await experiment(ctx, prerequisite(second), passed)
    assert.ok(available(ctx).includes('R3'))
    await experiment(ctx, prerequisite(valid), failedAtSecond)
    await assertBlocked(ctx, 'R3')
    await experiment(ctx, prerequisite(valid), passed)
    await assertBlocked(ctx, 'R3')
    assert.equal(pulse(ctx).deferred?.find(({ risk }) => risk === 'R3')?.reason, 'out-of-order')
    await experiment(ctx, prerequisite(second), passed)
    const job = await claim(ctx, 'qa-leaf', 'R3')
    await executeDependent(ctx, job.id, 'qa-leaf', 'R3')
  })
})

test('a dependent with multiple parents waits for every prerequisite', async (t) => {
  const first = requirement('R1', 'R3')
  const second = requirement('R2', 'R3')
  await session(setup(t, [first, second]), async (ctx) => {
    await assertBlocked(ctx, 'R3')
    await experiment(ctx, prerequisite(first), passed)
    await assertBlocked(ctx, 'R3')
    await experiment(ctx, prerequisite(second), passed)
    const job = await claim(ctx, 'qa-leaf', 'R3')
    await executeDependent(ctx, job.id, 'qa-leaf', 'R3')
  })
})

const staleAfterClaim: [string, (ctx: RunContext) => Promise<unknown> | void][] = [
  [
    'a newer failed prerequisite run',
    (ctx) => experiment(ctx, prerequisite(valid), failedAtSecond),
  ],
  [
    'a newer prerequisite run with another source',
    (ctx) => experiment(ctx, prerequisite(valid, { source: 'Another rule' }), passed),
  ],
  ['a tampered prerequisite plan', (ctx) => rewrite(ctx, 'E1', 'plan', 'whitespace')],
]

for (const [name, invalidate] of staleAfterClaim) {
  test('execute rechecks prerequisites after a claim and rejects ' + name, async (t) => {
    await session(setup(t, [valid]), async (ctx) => {
      await experiment(ctx, prerequisite(valid), passed)
      const job = await claim(ctx, 'qa-child', 'R2')
      await invalidate(ctx)
      const runs = ctx.state.runs.length
      let calls = 0
      await assert.rejects(
        team(
          ctx,
          { action: 'execute', id: job.id, agent: 'qa-child', plan: dependent('R2'), note: 'Go' },
          async () => {
            calls++
            return passed()
          },
        ),
      )
      assert.equal(calls, 0)
      assert.equal(ctx.state.runs.length, runs)
      assert.ok(!ctx.state.runs.some((run) => run.risks?.includes('R2')))
    })
  })
}

test('a blocked dependent does not consume limited slots from independent work', async (t) => {
  await session(setup(t, [valid], 2), async (ctx) => {
    assert.deepEqual(available(ctx).sort(), ['R1', 'R3'])
    const parent = await claim(ctx, 'qa-a', 'R1')
    assert.deepEqual(available(ctx), ['R3'])
    const peer = await claim(ctx, 'qa-b')
    assert.equal(peer.risk, 'R3')
    assert.deepEqual(available(ctx), [])
    const result = await team(
      ctx,
      { action: 'execute', id: parent.id, agent: 'qa-a', plan: prerequisite(valid), note: 'Gate' },
      passed,
    )
    assert.equal(field(result, 'status'), 'passed')
    assert.deepEqual(available(ctx), ['R2'])
    const job = await claim(ctx, 'qa-c', 'R2')
    await executeDependent(ctx, job.id, 'qa-c', 'R2')
  })
})

test('a dependent assignment can be released after its prerequisite becomes stale', async (t) => {
  await session(setup(t, [valid]), async (ctx) => {
    await experiment(ctx, prerequisite(valid), passed)
    const first = await claim(ctx, 'qa-a', 'R2')
    assert.ok(!available(ctx).includes('R2'))
    await experiment(ctx, prerequisite(valid), failedAtSecond)
    await team(ctx, { action: 'release', id: first.id, agent: 'qa-a', note: 'Gate is stale' })
    assert.equal(ctx.state.jobs?.find((job) => job.id === first.id)?.status, 'released')
    await assertBlocked(ctx, 'R2')
    await assert.rejects(
      team(
        ctx,
        { action: 'execute', id: first.id, agent: 'qa-a', plan: dependent('R2'), note: 'Go' },
        passed,
      ),
    )
    await experiment(ctx, prerequisite(valid), passed)
    const second = await claim(ctx, 'qa-b', 'R2')
    assert.equal(second.risk, 'R2')
    await executeDependent(ctx, second.id, 'qa-b', 'R2')
  })
})

test('a failed prerequisite does not consume a second proposal while peers advance', async (t) => {
  await session(setup(t, [valid], 2), async (ctx) => {
    const proposed: string[] = []
    const result = await orchestrate(ctx, {
      propose: ({ risk }) => {
        proposed.push(risk)
        return { note: 'Check', plan: risk === 'R1' ? prerequisite(valid) : dependent(risk) }
      },
      runner: async ({ steps }) => (steps?.length === 2 ? failedAtSecond() : reached(1)()),
    })
    assert.deepEqual(proposed, ['R1', 'R3', 'R4'])
    assert.equal(result.events.length, 3)
    assert.equal(result.board.deferred?.[0]?.prerequisite, 'R1')
    assert.ok(available(ctx).includes('R1'))
  })
})

test('only an explicit refresh can repeat a failed prerequisite through team', async (t) => {
  await session(setup(t, [valid]), async (ctx) => {
    const execute = async (refreshPrerequisite: boolean, runner: typeof passed) => {
      const job = await claim(ctx, 'qa-parent', 'R1')
      const input = {
        id: job.id,
        agent: job.agent,
        note: 'Retry after setup review',
        plan: prerequisite(valid),
      }
      return team(ctx, { ...input, action: 'execute', refreshPrerequisite }, runner)
    }
    assert.equal(field(await execute(false, failedAtSecond), 'status'), 'failed')
    await assertBlocked(ctx, 'R2')
    assert.equal(field(await execute(false, passed), 'status'), 'duplicate')
    assert.equal(ctx.state.runs.length, 1)
    assert.equal(field(await execute(true, passed), 'status'), 'passed')
    assert.equal(ctx.state.runs.length, 2)
    assert.ok(!available(ctx).includes('R1'))
    const child = await claim(ctx, 'qa-child', 'R2')
    await executeDependent(ctx, child.id, child.agent, 'R2')
  })
})

test('refresh rejects a changed source, unrelated steps and a currently proven parent', async (t) => {
  await session(setup(t, [valid]), async (ctx) => {
    const job = await claim(ctx, 'qa-parent', 'R1')
    const input = {
      action: 'execute' as const,
      id: job.id,
      agent: job.agent,
      note: 'Inspect new proof',
      refreshPrerequisite: true,
    }
    const reject = (plan: ExperimentPlan) =>
      assert.rejects(team(ctx, { ...input, plan }, passed), /pré-requisito pendente/)
    await reject(prerequisite(valid, { riskChecks: [{ risk: 'R1', step: 1 }] }))
    await reject(prerequisite(valid, { source: 'Unrelated' }))
    await reject(prerequisite(valid, { steps: gate('Other') }))
    assert.equal(ctx.state.runs.length, 0)
    await experiment(ctx, prerequisite(valid), passed)
    await reject(prerequisite(valid))
    assert.equal(ctx.state.runs.length, 1)
    assert.equal(pulse(ctx).deferred?.[0]?.reason, 'parent-active')
  })
})

test('exhausted prerequisites report the attempt limit without extending the budget', async (t) => {
  await session(setup(t, [valid]), async (ctx) => {
    for (const risk of ['R3', 'R4'])
      await experiment(ctx, { ...dependent(risk), risks: [risk] }, reached(1))
    for (let i = 0; i < 3; i++) await experiment(ctx, prerequisite(valid), failedAtSecond)
    const board = pulse(ctx)
    assert.deepEqual(board.available, [])
    assert.deepEqual(board.deferred, [{ risk: 'R2', prerequisite: 'R1', reason: 'attempt-limit' }])
    assert.match(board.stopReason ?? '', /limite de tentativas/)
  })
})
