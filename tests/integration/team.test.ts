import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'

import { main } from '../../src/cli.js'
import type { TeamJob } from '../../src/contracts/planning.js'
import { save, withRun } from '../../src/core/store.js'
import { evaluate } from '../../src/modules/improve.js'
import { close, experiment } from '../../src/modules/investigation.js'
import { plan, remaining } from '../../src/modules/planning.js'
import { orchestrate, pulse, team } from '../../src/modules/team.js'
import { field, present, stringValue } from '../support/fixtures.js'

function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'qa-team-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  save(join(root, 'mission.json'), {
    mode: 'explore',
    environment: 'lab',
    authorized: true,
    url: 'http://localhost:3456',
    prompt: 'Conferir o registro',
    budget: { maxAgents: 2, maxRuns: 6, maxSteps: 40, maxTokens: 4000 },
    pricing: { currency: 'BRL', input: 2, cached: 1, output: 10 },
  })
  return root
}
const risks = [
  { title: 'Duas sessões', area: 'concorrência', priority: 'high', reason: 'Revisões' },
  { title: 'Tela inicial', area: 'interface', reason: 'Dados' },
]
const job = (id = 'R1') => ({
  hypothesis: 'Valor preservado',
  source: 'Manual',
  alternative: 'Valor padrão',
  expected: 'Sim',
  steps: [{ action: 'assert', actual: { target: '#' + id }, operator: 'equals', expected: 'Sim' }],
})
const runner = async () => ({
  status: 'passed',
  observations: [{ action: 'assert', step: 1, value: { actual: 'Sim' } }],
})
test('the first failure identifies pending checks and later reads cannot support findings', async (t) => {
  const root = fixture(t)
  await withRun(root, 'test', async (ctx) => {
    const steps = [
      { action: 'assert', actual: 0, operator: 'equals', expected: 1 },
      { action: 'text', target: '#item' },
      ...job().steps,
    ]
    const r = await experiment(ctx, { ...job(), steps }, async () => ({
      status: 'failed',
      observations: [],
      error: { action: 'assert', step: 1 },
    }))
    assert.deepEqual(r.uncheckedAssertions, [3])
    const finding = {
      ...job(),
      title: 'Teste',
      run: r.id,
      observed: '0',
      steps: 'Ler',
      impact: 'Divergência',
    }
    assert.throws(
      () => close(ctx, { summary: 'Teste', findings: [finding], limitations: [], discarded: [] }),
      /sem observação/,
    )
  })
  assert.deepEqual((await main(root, ['digest', 'E1'])).uncheckedAssertions, [3])
})
test('specialists plan in parallel and execute under a global quota', async (t) => {
  const root = fixture(t)
  await withRun(root, 'test', async (ctx) => {
    plan(ctx, { risks })
    assert.equal(pulse(ctx).available.length, 2)
    let concurrent = 0,
      peak = 0
    const result = await orchestrate(ctx, {
      runner,
      propose: async (task: Pick<TeamJob, 'risk' | 'tokens'>) => {
        assert.equal(task.tokens, 2000)
        peak = Math.max(++concurrent, peak)
        await new Promise((ok) => setTimeout(ok, 20))
        concurrent--
        return {
          usage: { input: 200, cached: 80, output: 20 },
          note: 'Regra documentada',
          plan: job(task.risk),
        }
      },
    })
    assert.equal(peak, 2)
    assert.equal(result.events.length, 2)
    assert.equal(result.board.pending, 0)
    assert.deepEqual(
      present(ctx.state.jobs).map((t) => t.effort),
      ['xhigh', 'high'],
    )
    assert.equal(result.board.left.tokens, 3560)
  })
  const metrics = await main(root, ['cost'])
  assert.equal(metrics.amount, 1040 / 1e6)
  assert.equal(metrics.costPerIssue, null)
  assert.equal((await main(root, ['digest', 'E1'])).verifiedAssertions, 1)
  assert.ok((await main(root, ['orient'])).length < (await main(root, ['brief'])).length / 2)
})
test('assignments expire, duplicates grant no coverage and the comparison budget reduces the remaining quota', async (t) => {
  await withRun(fixture(t), 'test', async (ctx) => {
    plan(ctx, { risks })
    const a = await team(ctx, { action: 'claim', agent: 'qa1' }, runner)
    assert.match(
      stringValue(field(a, 'limits')),
      /somente leitura.*commit ou push.*autorização explícita/,
    )
    await assert.rejects(
      team(ctx, { action: 'claim', agent: 'qa2', risk: stringValue(field(a, 'risk')) }, runner),
      /disponível/,
    )
    present(ctx.state.jobs?.[0]).until = '2000-01-01'
    const b = await team(
      ctx,
      { action: 'claim', agent: 'qa2', risk: stringValue(field(a, 'risk')) },
      runner,
    )
    const request = {
      action: 'execute',
      id: stringValue(field(b, 'id')),
      agent: 'qa2',
      plan: job(),
      note: 'Teste do campo',
    }
    await assert.rejects(team(ctx, { ...request, agent: 'qa1' }, runner), /inválida/)
    await team(ctx, request, runner)
    const c = await team(ctx, { action: 'claim', agent: 'qa3' }, runner)
    assert.equal(
      field(
        await team(ctx, { ...request, id: stringValue(field(c, 'id')), agent: 'qa3' }, runner),
        'status',
      ),
      'duplicate',
    )
    assert.equal(pulse(ctx).pending, 1)
    const receipt = { path: 'request.json', hash: 'fixture', bytes: 1 }
    assert.ok(ctx.mission.url)
    ctx.state.comparisons = [
      {
        id: 'C1',
        started: ctx.state.opened,
        status: 'started',
        fixture: { id: 'fixture' },
        request: receipt,
        baseline: { version: '1', url: ctx.mission.url },
        candidate: { version: '2', url: ctx.mission.url },
        runs: [
          {
            id: 'E1',
            side: 'baseline',
            viewport: 'desktop',
            attempt: 1,
            steps: 38,
            started: ctx.state.opened,
            status: 'passed',
            plan: receipt,
          },
        ],
      },
    ]
    assert.equal(remaining(ctx).steps, 1)
    await assert.rejects(experiment(ctx, { steps: [{}, {}] }, runner), /Limite/)
  })
})
test('exceeding the quota or a model failure stops the round before issuing actions', async (t) => {
  await withRun(fixture(t), 'test', async (ctx) => {
    plan(ctx, { risks })
    const res = await orchestrate(ctx, {
      runner,
      propose: async (t: Pick<TeamJob, 'risk' | 'tokens'>) => {
        if (t.risk === 'R1') throw Error('falha')
        return { usage: { input: 2300, output: 2 }, plan: job(), note: 'controle' }
      },
    })
    assert.equal(ctx.state.runs.length, 0)
    assert.equal(res.events.length, 2)
    assert.equal(res.board.left.tokens, 1698)
  })
})
function pairs() {
  return {
    baseline: 'a'.repeat(64),
    candidate: 'b'.repeat(64),
    cases: Array.from({ length: 10 }, (_, i) => {
      const arm = {
        detected: i < 2 ? [] : ['x'],
        blind: true,
        errors: 0,
        falsePositives: 0,
        tokens: 100,
        durationMs: 120,
      }
      return {
        id: 'c' + i,
        family: i % 2 ? 'a' : 'b',
        truth: i < 2 ? [] : ['x'],
        sameBudget: true,
        split: 'holdout',
        independentReview: true,
        evidence: 'parecer ' + i,
        before: { ...arm, session: 'old' + i },
        after: { ...arm, session: 'new' + i, tokens: 80 },
      }
    }),
  }
}
test('evaluation blocks quality loss, small samples and repeated sessions', () => {
  const input = pairs()
  assert.equal(evaluate(input).status, 'eligible-for-review')
  present(input.cases[2]).after.detected = []
  assert.equal(evaluate(input).status, 'blocked')
  input.cases.pop()
  assert.match(evaluate(input).reasons.join(), /insuficiente/)
  present(input.cases[1]).before.session = 'old0'
  assert.throws(() => evaluate(input), /Reutilização/)
})
test('incident learning is auditable and preserves the skill', async (t) => {
  const root = fixture(t)
  const call = (cmd: string, body: Record<string, unknown>) => {
    const p = join(root, 'input.json')
    save(p, body)
    return main<{ status: string; revision?: string }>(root, [cmd, p])
  }
  const skill = await main(root, ['skill'])
  await call('close', {
    summary: 'Sem evidência',
    limitations: ['Sem massa'],
    discarded: [],
    findings: [],
  })
  const proposal = await call('learn', {
    external: 'issue-1',
    observation: 'Regra desconhecida',
    evidence: 'contrato 4',
    category: 'context',
  })
  assert.equal(proposal.status, 'draft')
  const input = { ...pairs(), proposal: proposal.revision }
  assert.equal((await call('evaluate', input)).status, 'eligible-for-review')
  await assert.rejects(call('evaluate', input), /registrada/)
  const file = join(root, '.qa/improvements.json')
  const log: Array<{ record: { evidence: string } }> = JSON.parse(readFileSync(file, 'utf8'))
  present(log[0]).record.evidence = 'x'
  save(file, log)
  await assert.rejects(call('evaluate', input), /alterado/)
  assert.equal(await main(root, ['skill']), skill)
})
