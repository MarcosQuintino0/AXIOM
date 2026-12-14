import { present } from '../support/fixtures.js'
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { digest, save, withRun } from '../../src/core/store.js'
import { dispatch } from '../../src/modules/dispatch.js'
import { experiment } from '../../src/modules/investigation.js'
import { plan, schedule } from '../../src/modules/planning.js'
import { pulse } from '../../src/modules/team.js'
import type {
  ExperimentResult,
  ProbeInput,
  RiskEvidence,
} from '../../src/modules/planning-types.js'
import type { RunContext } from '../../src/core/types.js'

const flow = {
  from: 'Aberto',
  event: 'Confirmar',
  to: 'Confirmado',
  effects: ['Valor calculado'],
  strategies: ['state'],
}
const risks = [
  { title: 'Total', area: 'serviço', reason: 'Cálculo do pedido', flow },
  { title: 'Estoque', area: 'persistência', reason: 'Saldo atualizado', flow },
  { title: 'Nova reserva', area: 'persistência', reason: 'Reuso do saldo', after: ['R2'], flow },
  { title: 'Comprovante', area: 'interface', reason: 'Consome o total', after: ['R1'], flow },
]
const hypothesis = {
  hypothesis: 'O pedido calcula e registra os valores',
  expected: 'O total e o saldo seguem o contrato',
  source: 'Contrato de confirmação',
  alternative: 'A confirmação lê uma versão anterior dos valores',
}
const request = { action: 'api', url: '/pedido', saveAs: 'pedido' }
const assertEquals = (path: string[], expected: number) => ({
  action: 'assert',
  operator: 'equals',
  actual: { ref: 'pedido', path },
  expected,
})
const total = assertEquals(['body', 'total'], 18)
const stock = assertEquals(['body', 'saldo'], 5)
const probe: ProbeInput = {
  risk: 'R1',
  effect: 1,
  role: 'challenge',
  strategy: 'state',
  condition: 'Pedido com dois itens',
  step: 2,
}
const passes = (...steps: number[]) => ({
  status: 'passed',
  observations: steps.map((step) => ({ step, action: 'assert' })),
})
const fails = (step: number, actual: number, expected: number, ...passed: number[]) => ({
  ...passes(...passed),
  status: 'failed',
  error: { step, action: 'assert', operator: 'equals', actual, expected },
})

type Session = <T>(command: string, fn: (ctx: RunContext) => T | Promise<T>) => Promise<T>

async function session(t: TestContext, run: (qa: Session) => Promise<void>) {
  const root = mkdtempSync(join(tmpdir(), 'qa-risk-evidence-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  save(join(root, 'mission.json'), {
    mode: 'explore',
    environment: 'lab',
    authorized: true,
    url: 'http://127.0.0.1:3211',
    prompt: 'Total e saldo variam ao confirmar pedido',
    budget: { maxAgents: 4 },
  })
  await withRun(root, 'plan', (ctx) => plan(ctx, { auto: false, risks }))
  return run((command, fn) => withRun(root, command, fn))
}

function runPlan(ctx: RunContext, changes: Record<string, unknown>, result: ExperimentResult) {
  return experiment(
    ctx,
    { ...hypothesis, risks: ['R1', 'R2'], steps: [request, total], ...changes },
    async () => result,
  )
}

test('unlinked labels for multiple risks grant no risk-level passes, failures, triggers or quota', (t) =>
  session(t, (qa) =>
    qa('run', async (ctx) => {
      assert.deepEqual((await runPlan(ctx, {}, passes(2))).riskEvidence, [])
      assert.deepEqual((await runPlan(ctx, {}, fails(2, 0, 18))).riskEvidence, [])
      assert.deepEqual((await runPlan(ctx, {}, passes(2))).riskEvidence, [])
      const { cases, next } = schedule(ctx)
      assert.deepEqual(
        cases.slice(0, 2).map(({ status }) => status),
        ['observed', 'observed'],
      )
      assert.deepEqual(present(cases[1]).runs, ['E1', 'E2', 'E3'])
      assert.deepEqual(present(cases[1]).linkedRuns, [])
      assert.deepEqual(
        cases.flatMap((risk) => risk.triggered),
        [],
      )
      assert.ok(present(ctx.state.runs[1]).failureKey)
      assert.equal(present(next).id, 'R1')
      assert.ok(pulse(ctx).available.some((task) => task.risk === 'R2'))
    }),
  ))

test('a probe attributes its failure, replay and triggers only to the assertion risk', (t) =>
  session(t, (qa) =>
    qa('run', async (ctx) => {
      const result = await runPlan(ctx, { probes: [probe] }, fails(2, 0, 18))
      assert.deepEqual(result.riskEvidence, [
        {
          risk: 'R1',
          step: 2,
          outcome: 'failed',
          failureKey: present(ctx.state.runs[0]).failureKey,
        },
      ])
      const { cases, flows } = schedule(ctx)
      assert.equal(present(cases[0]).status, 'divergence')
      assert.deepEqual(present(cases[0]).evidence, [
        {
          run: 'E1',
          step: 2,
          outcome: 'failed',
          failureKey: present(ctx.state.runs[0]).failureKey,
        },
      ])
      assert.equal(present(cases[1]).status, 'observed')
      assert.deepEqual(present(cases[2]).triggered, [])
      assert.deepEqual(present(cases[3]).triggered, ['R1'])
      assert.equal(present(flows?.next).risk, 'R4')

      await experiment(ctx, { replay: result.id }, async () => fails(2, 0, 18))
      const replayView = schedule(ctx)
      assert.equal(present(replayView.cases[0]).status, 'repeated')
      assert.equal(present(replayView.cases[1]).status, 'observed')
      const dispatched = await dispatch(
        ctx,
        {
          plans: [
            { ...hypothesis, when: 'divergence', risks: ['R3'], steps: [request, stock] },
            { ...hypothesis, when: 'divergence', risks: ['R4'], steps: [request, total] },
          ],
        },
        async () => passes(2),
      )
      assert.deepEqual(
        dispatched.executed.map((item: { risk: string }) => item.risk),
        ['R4'],
      )
      assert.deepEqual(dispatched.skipped, [1])
    }),
  ))

test('explicit links distinguish a passed assertion, failure and unreached step within one run', (t) =>
  session(t, (qa) =>
    qa('run', async (ctx) => {
      const result = await runPlan(
        ctx,
        {
          risks: ['R1', 'R2', 'R3'],
          steps: [request, total, stock, stock],
          riskChecks: [
            { risk: 'R1', step: 2 },
            { risk: 'R3', step: 4 },
          ],
          probes: [{ ...probe, risk: 'R2', step: 3 }],
        },
        fails(3, 0, 5, 2),
      )
      assert.deepEqual(
        present(result.riskEvidence).map(({ risk, step, outcome }: RiskEvidence) => [
          risk,
          step,
          outcome,
        ]),
        [
          ['R1', 2, 'passed'],
          ['R2', 3, 'failed'],
        ],
      )
      assert.deepEqual(result.uncheckedAssertions, [4])
      const { cases } = schedule(ctx)
      assert.deepEqual(
        cases.map((risk) => risk.status),
        ['checked', 'divergence', 'observed', 'open'],
      )
      assert.deepEqual(
        cases.map((risk) => risk.triggered),
        [[], [], ['R2'], []],
      )
      assert.deepEqual(present(cases[2]).evidence, [])
      assert.deepEqual(present(cases[2]).linkedRuns, ['E1'])
    }),
  ))

test('validates links and grants no coverage for a successful HTTP status alone', (t) =>
  session(t, (qa) =>
    qa('run', async (ctx) => {
      const status = assertEquals(['status'], 200)
      for (const riskChecks of [
        null,
        [{ risk: 'R3', step: 2 }],
        [{ risk: 'R1', step: 1 }],
        [
          { risk: 'R1', step: 2 },
          { risk: 'R1', step: 2 },
        ],
      ]) {
        await assert.rejects(runPlan(ctx, { riskChecks }, passes(2)), /riskChecks/)
      }
      await assert.rejects(
        runPlan(ctx, { probes: [probe], riskChecks: [{ risk: 'R2', step: 2 }] }, passes(2)),
        /único risco/,
      )
      await assert.rejects(
        runPlan(
          ctx,
          { steps: [request, status], riskChecks: [{ risk: 'R1', step: 2 }] },
          passes(2),
        ),
        /funcional/,
      )
      assert.equal(ctx.state.runs.length, 0)

      await runPlan(ctx, { risks: ['R1'], steps: [request, status] }, passes(2))
      await runPlan(ctx, { risks: ['R1'], steps: [request, status] }, fails(2, 500, 200))
      assert.equal(present(ctx.state.runs[0]).checked, false)
      assert.ok(present(ctx.state.runs[1]).failureKey)
      assert.equal(present(schedule(ctx).cases[0]).status, 'observed')
      assert.deepEqual(present(schedule(ctx).cases[3]).triggered, [])

      await runPlan(
        ctx,
        { risks: ['R2'], steps: [request, assertEquals(['status'], 409)] },
        passes(2),
      )
      assert.equal(present(schedule(ctx).cases[1]).status, 'checked')
    }),
  ))

test('reconstructs valid links from legacy sessions without restoring aggregate credit', (t) =>
  session(t, async (qa) => {
    await qa('run', async (ctx) => {
      await runPlan(ctx, {}, fails(2, 0, 18))
      await runPlan(ctx, { probes: [probe] }, fails(2, 0, 18))
      await runPlan(ctx, { risks: ['R2'], steps: [request, stock] }, passes(2))
      await runPlan(
        ctx,
        { risks: ['R2'], steps: [request, assertEquals(['status'], 200)] },
        passes(2),
      )
      for (const run of ctx.state.runs) {
        delete run.riskEvidence
        run.checked = true
      }
    })
    await qa('schedule', (ctx) => {
      const { cases, flows } = schedule(ctx)
      assert.equal(present(cases[0]).status, 'divergence')
      assert.deepEqual(
        present(cases[0]).evidence.map((item) => item.run),
        ['E2'],
      )
      assert.equal(present(cases[1]).status, 'checked')
      assert.deepEqual(
        present(cases[1]).evidence.map((item) => item.run),
        ['E3'],
      )
      assert.deepEqual(present(cases[2]).triggered, [])
      assert.deepEqual(present(cases[3]).triggered, ['R1'])
      assert.equal(
        present(present(present(present(flows).edges[0]).effects[0]).attempts[0]).outcome,
        'failed',
      )
      assert.ok(ctx.state.runs.every((run) => !Object.hasOwn(run, 'riskEvidence')))
    })
  }))

test('replaying a legacy HTTP success probe preserves the attempt without granting coverage', (t) =>
  session(t, (qa) =>
    qa('run', async (ctx) => {
      const steps = [request, assertEquals(['status'], 200)]
      const original = await runPlan(ctx, { risks: ['R1'], steps }, passes(2))
      const run = ctx.state.runs[0]
      const path = join(ctx.dir, present(run).id, 'plan.json')
      save(path, { ...hypothesis, risks: ['R1'], steps, probes: [probe] })
      present(run).planHash = digest(readFileSync(path))
      present(run).probes = [{ ...probe, signature: 'legacy', reached: true, outcome: 'passed' }]
      present(run).checked = true
      delete present(run).riskEvidence

      const replay = await experiment(ctx, { replay: original.id }, async () => passes(2))
      assert.deepEqual(replay.riskEvidence, [])
      const { cases, flows } = schedule(ctx)
      const { attempts } = present(present(present(flows).edges[0]).effects[0])
      assert.deepEqual(
        attempts.map(({ reached, outcome }) => [reached, outcome]),
        [
          [true, 'insufficient'],
          [true, 'insufficient'],
        ],
      )
      assert.equal(present(cases[0]).status, 'observed')
    }),
  ))
