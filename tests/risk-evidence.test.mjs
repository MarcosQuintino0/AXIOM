import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { digest, save, withRun } from '../src/core/store.mjs'
import { dispatch } from '../src/modules/dispatch.mjs'
import { experiment } from '../src/modules/investigation.mjs'
import { plan, schedule } from '../src/modules/planning.mjs'
import { pulse } from '../src/modules/team.mjs'

const flow = { from: 'Aberto', event: 'Confirmar', to: 'Confirmado', effects: ['Valor calculado'], strategies: ['state'] }
const risks = [
  { title: 'Total', area: 'serviço', reason: 'Cálculo do pedido', flow },
  { title: 'Estoque', area: 'persistência', reason: 'Saldo atualizado', flow },
  { title: 'Nova reserva', area: 'persistência', reason: 'Reuso do saldo', after: ['R2'], flow },
  { title: 'Comprovante', area: 'interface', reason: 'Consome o total', after: ['R1'], flow },
]
const hypothesis = {
  hypothesis: 'O pedido calcula e registra os valores', expected: 'O total e o saldo seguem o contrato',
  source: 'Contrato de confirmação', alternative: 'A confirmação lê uma versão anterior dos valores',
}
const request = { action: 'api', url: '/pedido', saveAs: 'pedido' }
const assertEquals = (path, expected) => ({ action: 'assert', operator: 'equals', actual: { ref: 'pedido', path }, expected })
const total = assertEquals(['body', 'total'], 18)
const stock = assertEquals(['body', 'saldo'], 5)
const probe = { risk: 'R1', effect: 1, role: 'challenge', strategy: 'state', condition: 'Pedido com dois itens', step: 2 }
const passes = (...steps) => ({ status: 'passed', observations: steps.map(step => ({ step, action: 'assert' })) })
const fails = (step, actual, expected, ...passed) => ({
  ...passes(...passed), status: 'failed', error: { step, action: 'assert', operator: 'equals', actual, expected },
})

async function session(t, run) {
  const root = mkdtempSync(join(tmpdir(), 'qa-risk-evidence-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  save(join(root, 'mission.json'), {
    mode: 'explore', environment: 'lab', authorized: true, url: 'http://127.0.0.1:3211',
    prompt: 'Total e saldo variam ao confirmar pedido', budget: { maxAgents: 4 },
  })
  await withRun(root, 'plan', ctx => plan(ctx, { auto: false, risks }))
  return run((command, fn) => withRun(root, command, fn))
}

function runPlan(ctx, changes, result) {
  return experiment(ctx, { ...hypothesis, risks: ['R1', 'R2'], steps: [request, total], ...changes }, async () => result)
}

test('rótulos de múltiplos riscos sem vínculo não atribuem passe, falha, gatilho ou cota por risco', t =>
  session(t, qa => qa('run', async ctx => {
    assert.deepEqual((await runPlan(ctx, {}, passes(2))).riskEvidence, [])
    assert.deepEqual((await runPlan(ctx, {}, fails(2, 0, 18))).riskEvidence, [])
    assert.deepEqual((await runPlan(ctx, {}, passes(2))).riskEvidence, [])
    const { cases, next } = schedule(ctx)
    assert.deepEqual(cases.slice(0, 2).map(({ status }) => status), ['observed', 'observed'])
    assert.deepEqual(cases[1].runs, ['E1', 'E2', 'E3'])
    assert.deepEqual(cases[1].linkedRuns, [])
    assert.deepEqual(cases.flatMap(risk => risk.triggered), [])
    assert.ok(ctx.state.runs[1].failureKey)
    assert.equal(next.id, 'R1')
    assert.ok(pulse(ctx).available.some(task => task.risk === 'R2'))
  })))

test('probe atribui a falha, o replay e os gatilhos apenas ao risco da asserção', t =>
  session(t, qa => qa('run', async ctx => {
    const result = await runPlan(ctx, { probes: [probe] }, fails(2, 0, 18))
    assert.deepEqual(result.riskEvidence, [{ risk: 'R1', step: 2, outcome: 'failed', failureKey: ctx.state.runs[0].failureKey }])
    const { cases, flows } = schedule(ctx)
    assert.equal(cases[0].status, 'divergence')
    assert.deepEqual(cases[0].evidence, [{ run: 'E1', step: 2, outcome: 'failed', failureKey: ctx.state.runs[0].failureKey }])
    assert.equal(cases[1].status, 'observed')
    assert.deepEqual(cases[2].triggered, [])
    assert.deepEqual(cases[3].triggered, ['R1'])
    assert.equal(flows.next.risk, 'R4')

    await experiment(ctx, { replay: result.id }, async () => fails(2, 0, 18))
    const replayView = schedule(ctx)
    assert.equal(replayView.cases[0].status, 'repeated')
    assert.equal(replayView.cases[1].status, 'observed')
    const dispatched = await dispatch(ctx, { plans: [
      { ...hypothesis, when: 'divergence', risks: ['R3'], steps: [request, stock] },
      { ...hypothesis, when: 'divergence', risks: ['R4'], steps: [request, total] },
    ] }, async () => passes(2))
    assert.deepEqual(dispatched.executed.map(item => item.risk), ['R4'])
    assert.deepEqual(dispatched.skipped, [1])
  })))

test('vínculos explícitos distinguem asserção passada, falha e passo inalcançado na mesma execução', t =>
  session(t, qa => qa('run', async ctx => {
    const result = await runPlan(ctx, {
      risks: ['R1', 'R2', 'R3'], steps: [request, total, stock, stock],
      riskChecks: [{ risk: 'R1', step: 2 }, { risk: 'R3', step: 4 }],
      probes: [{ ...probe, risk: 'R2', step: 3 }],
    }, fails(3, 0, 5, 2))
    assert.deepEqual(result.riskEvidence.map(({ risk, step, outcome }) => [risk, step, outcome]), [
      ['R1', 2, 'passed'], ['R2', 3, 'failed'],
    ])
    assert.deepEqual(result.uncheckedAssertions, [4])
    const { cases } = schedule(ctx)
    assert.deepEqual(cases.map(risk => risk.status), ['checked', 'divergence', 'observed', 'open'])
    assert.deepEqual(cases.map(risk => risk.triggered), [[], [], ['R2'], []])
    assert.deepEqual(cases[2].evidence, [])
    assert.deepEqual(cases[2].linkedRuns, ['E1'])
  })))

test('valida vínculos e não dá cobertura a um status HTTP bem-sucedido isolado', t =>
  session(t, qa => qa('run', async ctx => {
    const status = assertEquals(['status'], 200)
    for (const riskChecks of [null, [{ risk: 'R3', step: 2 }], [{ risk: 'R1', step: 1 }],
      [{ risk: 'R1', step: 2 }, { risk: 'R1', step: 2 }]]) {
      await assert.rejects(runPlan(ctx, { riskChecks }, passes(2)), /riskChecks/)
    }
    await assert.rejects(runPlan(ctx, { probes: [probe], riskChecks: [{ risk: 'R2', step: 2 }] }, passes(2)), /único risco/)
    await assert.rejects(runPlan(ctx, { steps: [request, status], riskChecks: [{ risk: 'R1', step: 2 }] }, passes(2)), /funcional/)
    assert.equal(ctx.state.runs.length, 0)

    await runPlan(ctx, { risks: ['R1'], steps: [request, status] }, passes(2))
    await runPlan(ctx, { risks: ['R1'], steps: [request, status] }, fails(2, 500, 200))
    assert.equal(ctx.state.runs[0].checked, false)
    assert.ok(ctx.state.runs[1].failureKey)
    assert.equal(schedule(ctx).cases[0].status, 'observed')
    assert.deepEqual(schedule(ctx).cases[3].triggered, [])

    await runPlan(ctx, { risks: ['R2'], steps: [request, assertEquals(['status'], 409)] }, passes(2))
    assert.equal(schedule(ctx).cases[1].status, 'checked')
  })))

test('reconstrói vínculos válidos de sessões antigas sem reativar o crédito agregado', t =>
  session(t, async qa => {
    await qa('run', async ctx => {
      await runPlan(ctx, {}, fails(2, 0, 18))
      await runPlan(ctx, { probes: [probe] }, fails(2, 0, 18))
      await runPlan(ctx, { risks: ['R2'], steps: [request, stock] }, passes(2))
      await runPlan(ctx, { risks: ['R2'], steps: [request, assertEquals(['status'], 200)] }, passes(2))
      for (const run of ctx.state.runs) {
        delete run.riskEvidence
        run.checked = true
      }
    })
    await qa('schedule', ctx => {
      const { cases, flows } = schedule(ctx)
      assert.equal(cases[0].status, 'divergence')
      assert.deepEqual(cases[0].evidence.map(item => item.run), ['E2'])
      assert.equal(cases[1].status, 'checked')
      assert.deepEqual(cases[1].evidence.map(item => item.run), ['E3'])
      assert.deepEqual(cases[2].triggered, [])
      assert.deepEqual(cases[3].triggered, ['R1'])
      assert.equal(flows.edges[0].effects[0].attempts[0].outcome, 'failed')
      assert.ok(ctx.state.runs.every(run => !Object.hasOwn(run, 'riskEvidence')))
    })
  }))

test('replay de um probe legado de sucesso HTTP preserva a tentativa sem contar cobertura', t =>
  session(t, qa => qa('run', async ctx => {
    const steps = [request, assertEquals(['status'], 200)]
    const original = await runPlan(ctx, { risks: ['R1'], steps }, passes(2))
    const run = ctx.state.runs[0]
    const path = join(ctx.dir, run.id, 'plan.json')
    save(path, { ...hypothesis, risks: ['R1'], steps, probes: [probe] })
    run.planHash = digest(readFileSync(path))
    run.probes = [{ ...probe, signature: 'legacy', reached: true, outcome: 'passed' }]
    run.checked = true
    delete run.riskEvidence

    const replay = await experiment(ctx, { replay: original.id }, async () => passes(2))
    assert.deepEqual(replay.riskEvidence, [])
    const { cases, flows } = schedule(ctx)
    const { attempts } = flows.edges[0].effects[0]
    assert.deepEqual(attempts.map(({ reached, outcome }) => [reached, outcome]), [[true, 'insufficient'], [true, 'insufficient']])
    assert.equal(cases[0].status, 'observed')
  })))
