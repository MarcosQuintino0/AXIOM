import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { main } from '../../src/cli.js'
import { save, writeArtifact } from '../../src/core/store.js'
import { findLeads } from '../../src/modules/leads.js'
import { collectRiskEvidence } from '../../src/modules/planning.js'
import { validateOperationLinks } from '../../src/modules/portfolio.js'
import { expandSamples } from '../../src/modules/samples.js'
import { followEffects, strategy } from '../../src/modules/strategy.js'
import { port, present, runFixture } from '../support/fixtures.js'

test('a write or rejection suggests a second read without repeating the operation', () => {
  const write = { action: 'api', method: 'PATCH', saveAs: 'write' }
  const get = { action: 'api', saveAs: 'read' }
  const assertion = (ref: string, path: string[]) => ({
    action: 'assert',
    actual: { ref, path },
    operator: 'equals',
    expected: 1,
  })
  const probe = (steps: { action: string; saveAs?: string }[], status = 200) =>
    followEffects(
      { steps },
      {
        status: 'passed',
        observations: steps.map(({ action, saveAs }, i) => ({
          action,
          step: i + 1,
          ...(saveAs === undefined ? {} : { saveAs }),
          value: { status },
        })),
      },
    )
  assert.match(present(probe([write, assertion('write', ['body', 'n'])])).action, /nova leitura/)
  assert.match(present(probe([write, get, assertion('read', ['status'])], 422)).action, /recusa/)
  assert.equal(probe([write, get, assertion('read', ['body', 'n'])]), undefined)
  assert.equal(probe([get, assertion('read', ['body', 'n'])]), undefined)
})

test('the table identifies the operation and risk on each row without crediting a pending comparison', () => {
  const cases = [
    { body: { x: 1 }, expected: 2, risk: 'R1', operation: 'A' },
    { body: { x: 2 }, expected: 3, risk: 'R2', operation: 'B' },
    { body: { x: 3 }, expected: 4, risk: 'R1', operation: 'A' },
  ]
  const samples = { url: '/compute', path: ['body', 'n'], sideEffectFree: true, cases }
  const input = { risks: ['R1', 'R2'], samples }
  const plan = expandSamples(input)
  assert.ok('steps' in plan)
  assert.deepEqual(plan.operations, [
    { name: 'A', steps: [1, 3] },
    { name: 'B', steps: [2] },
  ])
  validateOperationLinks(
    runFixture({
      state: {
        operations: [
          { name: 'A', area: 'API', priority: 'medium' },
          { name: 'B', area: 'API', priority: 'medium' },
        ],
      },
    }),
    plan,
  )
  assert.deepEqual(
    collectRiskEvidence(
      plan,
      {
        status: 'failed',
        error: { action: 'assert', step: 5 },
        observations: [{ action: 'assert', step: 4 }],
      },
      {
        id: 'E1',
        status: 'failed',
        steps: plan.steps.length,
        failureKey: 'F',
        risks: present(plan.risks),
        riskChecks: present(plan.riskChecks),
      },
    ),
    [
      { risk: 'R1', step: 4, outcome: 'passed' },
      { risk: 'R2', step: 5, outcome: 'failed', failureKey: 'F' },
    ],
  )
  for (const invalid of [
    { operations: ['A'] },
    { riskChecks: [] },
    { risks: ['R1'] },
    { samples: { ...samples, cases: [cases[0], { body: {}, expected: 1 }] } },
  ])
    assert.throws(() => expandSamples({ ...input, ...invalid }))
})

test('capacity leaves a reserve, honors the mission type and avoids suggesting batches for flows or screens', () => {
  const ctx = runFixture({
    state: { runs: [{ id: 'E1', status: 'passed', steps: 1 }] },
    mission: { mode: 'explore' },
  })
  const stats = { portfolio: { unprobed: 2 }, left: { stop: false, runs: 7, steps: 102 } }
  const api = { status: 'passed', observations: [{ action: 'api' }] }
  assert.equal(present(strategy(ctx, stats, api)).capacity, 8)
  assert.equal(present(strategy(ctx, { ...stats, flows: { total: 1 } }, api)).capacity, undefined)
  assert.equal(
    present(strategy(ctx, stats, { observations: [{ action: 'click' }] })).capacity,
    undefined,
  )
  assert.equal(
    present(strategy(ctx, { ...stats, left: { stop: false, runs: 1, steps: 50 } }, api)).phase,
    'confirm',
  )
  assert.equal(present(strategy(ctx, stats, { status: 'error' })).phase, 'recover')
  assert.equal(
    present(strategy({ ...ctx, mission: { ...ctx.mission, mode: 'ticket' } }, stats, api)).phase,
    'reproduce',
  )
  assert.equal(strategy(ctx, { left: { stop: true } }, api), null)
})

test('a repeat suggests revisiting a serious risk while accounting for the control, ticket and last attempt', () => {
  const ctx = runFixture({
    state: {
      runs: [
        { id: 'E1', status: 'failed', steps: 1, failureKey: 'd' },
        { id: 'E2', status: 'failed', steps: 1, failureKey: 'd', replayOf: 'E1' },
      ],
    },
    mission: { mode: 'explore' },
  })
  const stats = {
    left: { stop: false, runs: 3, steps: 30 },
    cases: [
      { id: 'R1', status: 'repeated', priority: 'medium' as const, weight: 0 },
      { id: 'R2', priority: 'high' as const, status: 'open', weight: 30 },
      { id: 'R3', priority: 'high' as const, status: 'open', weight: 50 },
    ],
  }
  const result = { status: 'failed' }
  assert.match(present(strategy(ctx, stats, result)).action, /controle.*R3/)
  assert.equal(
    present(strategy(ctx, { ...stats, left: { stop: false, runs: 1, steps: 20 } }, result)).phase,
    'confirm',
  )
  assert.equal(
    present(strategy({ ...ctx, mission: { ...ctx.mission, mode: 'ticket' } }, stats, result)).phase,
    'reproduce',
  )
  assert.equal(present(strategy(ctx, stats, { status: 'error' })).phase, 'recover')
  assert.doesNotMatch(present(strategy(ctx, { ...stats, flows: {} }, result)).action, /R3/)
})

test('two mismatches for one risk suggest another rule without treating the symptoms as equivalent', () => {
  const ctx = runFixture({
    state: {
      runs: [
        { id: 'E1', status: 'failed', steps: 1, failureKey: 'a' },
        { id: 'E2', status: 'failed', steps: 1, failureKey: 'b' },
      ],
    },
    mission: { mode: 'explore' },
  })
  const cases = [
    {
      id: 'R1',
      status: 'divergence',
      priority: 'medium' as const,
      weight: 0,
      evidence: [
        { run: 'E1', outcome: 'failed' },
        { run: 'E2', outcome: 'failed' },
      ],
    },
    { id: 'R2', priority: 'high' as const, weight: 30, status: 'open' },
  ]
  const action = () =>
    present(
      strategy(ctx, { left: { stop: false, runs: 3, steps: 22 }, cases }, { status: 'failed' }),
    ).action
  assert.match(action(), /controle.*R2/)
  assert.doesNotMatch(action(), /repetida/)
  present(cases[0]?.evidence?.[1]).run = 'E1'
  assert.doesNotMatch(action(), /R2/)
})

test('leads consult only authorized sources and omit the source text', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'qa-lead-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  writeArtifact(join(root, 'total.js'), '// Math.round()\nreturn Math.round(privado)')
  writeArtifact(join(root, 'saldo.js'), 'return Math.floor(privado)')
  const ctx = {
    root,
    mission: { sources: ['total.js', '../saldo.js', 'secret.js', 'arquivo-faltante.js'] },
    state: { operations: [{ name: 'total' }, { name: 'saldo' }] },
  }
  const leads = await findLeads(ctx)
  assert.deepEqual(
    leads.map((x) => [x.operation, x.file, x.line]),
    [['total', 'total.js', 2]],
  )
  assert.doesNotMatch(JSON.stringify(leads), /privado/)
})

test('the decision uses the previous review without attributing an automatic choice to the agent', async (t) => {
  const server = createServer((_, res) => {
    res.setHeader('content-type', 'application/json')
    res.end('{"total":8,"saldo":2}')
  }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.close()
  })
  const root = mkdtempSync(join(tmpdir(), 'qa-adaptive-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  save(join(root, 'mission.json'), {
    url: 'http://127.0.0.1:' + port(server),
    prompt: 'Compra',
    environment: 'lab',
    mode: 'explore',
    authorized: true,
    budget: { maxRuns: 3 },
    sources: ['total.js'],
    output: 'compact',
  })
  writeArtifact(join(root, 'total.js'), 'return Math.round(x)')
  type GuidedRun = {
    id: string
    guidance: {
      review: { next: { kind: string; subject: string } | null }
      lead?: { operation: string }
    }
  }
  type Responses = {
    plan: { leads: { operation: string }[] }
    run: GuidedRun
    map: {
      counts: { decisions: number; reviews: number }
      decisions: { appliedTo: string }[]
      reviews: { throughDecision: string; totals: Record<string, number> }[]
    }
    close: unknown
  }
  const send = <Command extends keyof Responses>(cmd: Command, data: unknown) => {
    const file = join(root, 'arg.json')
    save(file, data)
    return main<Responses[Command]>(root, [cmd, file])
  }
  const plan = await send('plan', {
    operations: ['total', 'saldo'],
    risks: ['total', 'saldo'].map((title) => ({ title, reason: title, priority: 'high' })),
  })
  assert.equal(plan.leads[0]?.operation, 'total')
  const run = (
    risk: string,
    name: string,
    expected: number,
    choice?: { review: string; subject: string; reason: string; considered: string[] },
  ) =>
    send('run', {
      risks: [risk],
      hypothesis: name,
      expected: 'contrato',
      alternative: 'massa anterior',
      source: 'manual',
      operations: [{ name, steps: [1] }],
      choice,
      steps: [
        { action: 'api', url: '/', saveAs: 'dados' },
        {
          action: 'assert',
          operator: 'equals',
          actual: { ref: 'dados', path: ['body', name] },
          expected,
        },
      ],
    })
  const first = await run('R1', 'total', 8)
  assert.equal(first.guidance.review.next?.subject, 'R2')
  assert.equal(first.guidance.review.next?.kind, 'untested-risk')
  assert.equal(first.guidance.lead?.operation, 'total')
  const choice = {
    review: 'V1',
    subject: 'R2',
    reason: 'Total observado, falta saldo',
    considered: ['R1'],
  }
  await assert.rejects(run('R2', 'saldo', 2, { ...choice, review: 'V9' }), /revisão atual/)
  await assert.rejects(run('R2', 'saldo', 2, { ...choice, considered: [] }), /alternativa/)
  assert.equal((await send('map', {})).counts.decisions, 0)
  const second = await run('R2', 'saldo', 3, choice)
  assert.equal(second.id, 'E2')
  assert.equal(second.guidance.review.next?.kind, 'divergence-to-isolate')
  assert.equal(second.guidance.review.next?.subject, 'E2')
  assert.equal(second.guidance.lead, undefined)
  const replay = await main<GuidedRun>(root, ['replay', 'E2'])
  assert.equal(replay.guidance.review.next, null)
  const view = await send('map', {})
  assert.equal(view.counts.reviews, 3)
  assert.equal(view.counts.decisions, 1)
  assert.equal(view.decisions[0]?.appliedTo, 'E2')
  assert.equal(view.reviews[1]?.throughDecision, 'D1')
  assert.equal(view.reviews[2]?.totals['repeated-divergence'], 1)
  await send('close', { summary: 'testes', findings: [], discarded: [], limitations: ['dúvida'] })
  const html = readFileSync(join(root, '.qa', 'report.html'), 'utf8')
  assert.match(html, /Total observado, falta saldo/)
  assert.match(html, /E1 passo 2/)
})
