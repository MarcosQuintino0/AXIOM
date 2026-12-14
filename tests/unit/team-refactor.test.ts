import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'

import type { ExperimentPlan } from '../../src/contracts/planning.js'
import { dispatch } from '../../src/modules/dispatch.js'
import { plan } from '../../src/modules/planning.js'
import { release } from '../../src/modules/release.js'
import { orchestrate, pulse, team } from '../../src/modules/team.js'
import { present, runFixture } from '../support/fixtures.js'

function session(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'qa-team-refactor-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const context = runFixture({
    dir,
    mission: {
      environment: 'lab',
      authorized: true,
      version: '1.2',
      models: { deep: 'specialist', standard: 'generalist' },
      budget: { maxAgents: 3, maxRuns: 8, maxSteps: 17, maxTokens: 23 },
    },
  })
  plan(context, {
    auto: false,
    risks: [
      { title: 'Invoice view', area: 'interface', priority: 'medium', reason: 'Display' },
      { title: 'Concurrent events', area: 'race', priority: 'high', reason: 'Ordering' },
      { title: 'Invoice form', area: 'interface', priority: 'low', reason: 'Input' },
      { title: 'Database', area: 'persist', priority: 'medium', reason: 'Storage' },
    ],
  })
  return context
}

function task(risk: string): ExperimentPlan {
  return {
    risks: [risk],
    hypothesis: 'The amount stays unchanged',
    alternative: 'A cached value is shown',
    expected: '20',
    source: 'Guide',
    steps: [
      { action: 'assert', actual: { target: '#' + risk }, operator: 'equals', expected: '20' },
    ],
  }
}

test('specialists share remaining steps and tokens in priority order with one assignment per role', async (t) => {
  const context = session(t)
  const board = pulse(context)
  assert.equal(board.pending, 4)
  assert.deepEqual(
    board.available.map(({ risk, steps, tokens, model, effort }) => ({
      risk,
      steps,
      tokens,
      model,
      effort,
    })),
    [
      { risk: 'R2', steps: 6, tokens: 8, model: 'specialist', effort: 'xhigh' },
      { risk: 'R1', steps: 6, tokens: 8, model: 'generalist', effort: 'high' },
      { risk: 'R4', steps: 5, tokens: 7, model: 'generalist', effort: 'high' },
    ],
  )
  const first = await team(context, { action: 'claim', agent: 'A' })
  await assert.rejects(team(context, { action: 'claim', agent: 'A' }), /já tem uma atribuição/)
  assert.deepEqual(
    pulse(context).available.map(({ risk, steps, tokens }) => [risk, steps, tokens]),
    [
      ['R1', 6, 8],
      ['R4', 5, 7],
    ],
  )
  await team(context, { action: 'release', agent: 'A', id: first.id, note: 'Ready for follow-up' })
  assert.equal(pulse(context).shared[0]?.note, 'Ready for follow-up')
  assert.equal(pulse(context).available[0]?.risk, 'R2')
})

test('the full proposal round is billed before any runner starts and proposals use private task copies', async (t) => {
  const context = session(t)
  const charged: number[] = []
  const { events } = await orchestrate(context, {
    rounds: 1,
    propose(assignment) {
      const risk = assignment.risk
      assignment.agent = 'changed-in-proposal'
      if (risk === 'R1') throw new Error('unavailable')
      return { plan: task(risk), usage: { input: 2, output: 1 }, note: 'Check' }
    },
    runner: async () => {
      charged.push(context.state.usage?.length ?? 0)
      return { status: 'passed', observations: [{ step: 1, action: 'assert' }] }
    },
  })
  assert.deepEqual(charged, [2, 2])
  assert.deepEqual(
    events.map((event) => ('status' in event ? event.status : null)),
    ['passed', 'blocked', 'passed'],
  )
  assert.deepEqual(
    context.state.usage?.map((entry) => entry.agent),
    ['worker-1', 'worker-3'],
  )
  assert.deepEqual(
    context.state.runs.map((run) => run.risks),
    [['R2'], ['R4']],
  )
})

test('resume records an interrupted assignment once and continues only with pending plans', async (t) => {
  const context = session(t)
  const plans = [task('R1'), task('R2')]
  let interrupted = false
  context.flush = () => {
    if (!interrupted && context.state.batches?.[0]?.current) {
      interrupted = true
      throw new Error('simulated stop')
    }
  }
  let executions = 0
  const runner = async () => {
    executions++
    return { status: 'passed', observations: [{ step: 1, action: 'assert' }] }
  }
  await assert.rejects(dispatch(context, { plans }, runner), /simulated stop/)
  const batch = present(context.state.batches?.[0])
  assert.deepEqual(batch.current, { index: 2, id: 'B1:2' })
  assert.deepEqual(batch.skipped, [1])
  const resumed = await dispatch(context, { plans, resume: batch.id }, runner)
  assert.equal(executions, 1)
  assert.deepEqual(
    resumed.executed.map(({ index, status, risk }) => [index, status, risk]),
    [
      [2, 'interrupted', 'R2'],
      [1, 'passed', 'R1'],
    ],
  )
  assert.deepEqual(
    resumed.executed.map((item) => item.id),
    ['B1:2', 'E1'],
  )
  assert.deepEqual(resumed.skipped, [])
  await assert.rejects(dispatch(context, { plans, resume: batch.id }, runner), /pendentes/)
  assert.equal(executions, 1)
})

test('draft notes retain the input order in JSON, group Markdown by category and reject unknown changes before writing', (t) => {
  const context = session(t)
  context.state.analysis = {
    changes: [{ id: 'C1', repository: 'Store', status: 'M', layer: 'backend', source: 'fees.ts' }],
    provenance: { repositories: [{ repository: 'Store', base: 'a', head: 'b', path: '.' }] },
    gaps: [{ code: 'example-gap' }],
    risks: [],
  }
  const doc = release(context, {
    entries: [
      { type: 'changed', text: 'Show **fee**', changes: ['C1', 'C1'] },
      { type: 'new', text: 'Include tax', changes: ['C1'] },
    ],
  })
  assert.deepEqual(
    doc.entries.map(({ type, changes }) => [type, changes]),
    [
      ['changed', ['C1']],
      ['new', ['C1']],
    ],
  )
  const markdown = readFileSync(join(context.dir, 'release.md'), 'utf8')
  assert.ok(
    markdown.includes('## Novidades') &&
      markdown.indexOf('## Novidades') < markdown.indexOf('## Alterações'),
  )
  assert.ok(markdown.includes('Show \\*\\*fee\\*\\*'))
  assert.ok(markdown.includes('Revisão Store · a → b'))
  assert.ok(markdown.endsWith('- example-gap\n'))
  assert.throws(
    () =>
      release(context, {
        entries: [{ type: 'changed', text: 'No matching source', changes: ['C2'] }],
      }),
    /alterações conhecidas/,
  )
  assert.equal(readFileSync(join(context.dir, 'release.md'), 'utf8'), markdown)
  assert.deepEqual(JSON.parse(readFileSync(join(context.dir, 'release.json'), 'utf8')), doc)
})

test('blocked proposals release the stored lease and never point to a later successful run', async (t) => {
  const context = session(t)
  const saved: string[][] = []
  context.flush = () => {
    saved.push(context.state.jobs?.map((job) => job.status) ?? [])
  }
  let executions = 0
  const { events, board } = await orchestrate(context, {
    rounds: 1,
    propose({ risk }) {
      if (risk === 'R1') throw new Error('cancelled')
      const plan = task(risk)
      if (risk === 'R2') plan.operations = ['unregistered']
      return { plan, note: 'Check amount', usage: { input: 2, output: 1 } }
    },
    runner: async () => {
      executions++
      return { status: 'passed', observations: [{ step: 1, action: 'assert' }] }
    },
  })
  assert.equal(executions, 1)
  assert.deepEqual(
    events.map((event) => ('status' in event ? event.status : null)),
    ['blocked', 'blocked', 'passed'],
  )
  const jobs = present(context.state.jobs)
  assert.deepEqual(
    jobs.map(({ risk, status, run }) => [risk, status, run]),
    [
      ['R2', 'blocked', undefined],
      ['R1', 'blocked', undefined],
      ['R4', 'passed', 'E1'],
    ],
  )
  assert.match(present(jobs[0]?.note), /catálogo/)
  assert.match(present(jobs[1]?.note), /indisponível/)
  assert.ok(jobs.every((job) => job.finished))
  assert.deepEqual(saved.at(-1), ['blocked', 'blocked', 'passed'])
  assert.deepEqual(board.active, [])
  assert.equal(board.left.tokens, 17)
  assert.equal(board.available[0]?.risk, 'R2')
  const retry = await team(context, { action: 'claim', agent: 'worker-1', risk: 'R2' })
  assert.equal(retry.id, 'T4')
})

test('rejected proposals do not overwrite already released jobs', async (t) => {
  const context = session(t)
  const { events } = await orchestrate(context, {
    rounds: 1,
    async propose({ agent, id }) {
      await team(context, { agent, id, action: 'release', note: 'Manual review' })
      throw new Error('cancelled')
    },
    runner: async () => assert.fail('A released job cannot run'),
  })
  assert.equal(events.length, 3)
  assert.deepEqual(
    context.state.jobs?.map((job) => job.status),
    ['released', 'released', 'released'],
  )
  assert.ok(context.state.jobs?.every((job) => job.note === 'Manual review'))
})

test('invalid proposals retain their usage and free every assignment without executing a step', async (t) => {
  const context = session(t)
  let executions = 0
  const { board } = await orchestrate(context, {
    propose: ({ risk }) => ({
      usage: { input: 1, output: 1 },
      plan: { ...task(risk), steps: [] },
      note: 'Invalid plan',
    }),
    runner: async () => {
      executions++
      return { status: 'passed' }
    },
  })
  assert.equal(executions, 0)
  assert.equal(board.left.tokens, 17)
  assert.deepEqual(board.active, [])
  assert.deepEqual(
    context.state.jobs?.map((job) => job.status),
    ['blocked', 'blocked', 'blocked'],
  )
  assert.ok(
    context.state.jobs?.every(
      (job) => job.finished && job.note === 'Plano fora da cota' && !job.run,
    ),
  )
  assert.equal(context.state.runs.length, 0)
  assert.equal(board.available.length, 3)
})
