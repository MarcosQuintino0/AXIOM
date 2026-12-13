import test from 'node:test'
import { main } from '../src/cli.mjs'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { digest, read, save, withRun } from '../src/core/store.mjs'
import { flowReview } from '../src/modules/flows.mjs'
import { critic } from '../src/modules/coverage.mjs'
import { plan, schedule } from '../src/modules/planning.mjs'
import { close, experiment } from '../src/modules/investigation.mjs'
import { scenarioSignature } from '../src/modules/scenario.mjs'

const flow = {
  from: 'Pedido em rascunho', event: 'Confirmar pedido', to: 'Pedido confirmado',
  effects: ['Saldo reservado'], strategies: ['state', 'boundary'],
}
const candidate = { title: 'Reserva', reason: 'Saldo divergente impede o próximo pedido', priority: 'high', flow }
const hypothesis = {
  risks: ['R1'], hypothesis: 'A confirmação atualiza o saldo', expected: 'Saldo disponível 3',
  source: 'Regra de reserva', alternative: 'A reserva usa o saldo de outro local',
}
const action = { action: 'api', url: '/pedidos/base', saveAs: 'pedido' }
const assertion = { action: 'assert', actual: { ref: 'pedido', path: ['body', 'saldo'] }, operator: 'equals', expected: 3 }
const probe = { risk: 'R1', effect: 1, role: 'control', strategy: 'state', condition: 'Pedido novo', step: 2 }
const passed = { status: 'passed', observations: [{ step: 2, action: 'assert' }] }
const failed = { status: 'failed', error: { step: 2, action: 'assert', operator: 'equals', expected: 3, actual: 7 } }

function session(t, budget = {}) {
  const root = mkdtempSync(join(tmpdir(), 'qa-flows-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  save(join(root, 'mission.json'), {
    authorized: true, environment: 'lab', url: 'http://127.0.0.1:3211', mode: 'explore', prompt: 'Reserva',
    budget,
  })
  return {
    root,
    plan: (...risks) => withRun(root, 'plan', ctx => plan(ctx, { auto: false, risks })),
    schedule: () => withRun(root, 'schedule', schedule),
    review: () => withRun(root, 'review', critic),
    run: (overrides = {}, result = passed) => withRun(root, 'run', ctx =>
      experiment(ctx, { ...hypothesis, steps: [action, assertion], probes: [probe], ...overrides }, async () => result)),
    close: () => withRun(root, 'close', ctx => close(ctx, {
      summary: 'Investigação da reserva', limitations: [], discarded: [], findings: [],
    })),
  }
}

test('mantém sessões antigas e permite anexar flow sem trocar o ID do risco', async t => {
  const qa = session(t)
  assert.equal(flowReview({ candidates: [], runs: [] }), undefined)
  assert.equal((await qa.plan({ ...candidate, flow: undefined })).flows, undefined)
  const next = (await qa.plan(candidate)).flows?.next
  assert.equal(next.risk, 'R1')
  assert.equal(next.effect, 1)
  assert.equal(next.role, 'control')
  await assert.rejects(qa.plan({ ...candidate, flow: { ...flow, effects: ['Novo significado'] } }), /já registrado/)
  await assert.rejects(qa.plan({ ...candidate, flow: { ...flow, effects: ['Saldo', ' saldo '] } }), /duplicado/)
  await assert.rejects(qa.plan({ ...candidate, flow: { ...flow, effects: Array.from({ length: 13 }, (_, i) => 'Efeito ' + i) } }),
    /1 a 12 efeitos/)
})

test('a revisão aponta o efeito sem contraste e evita pedir um segundo mapeamento', async t => {
  const qa = session(t)
  await qa.plan(candidate)
  await qa.run()
  const review = await qa.review()
  assert.equal(review.totals['effect-gap'], 1)
  assert.equal(review.totals['unmapped-experiment'], undefined)
  assert.equal(review.totals['no-rules'], undefined)
  assert.equal(review.next.probe.role, 'challenge')
})

test('recusa probes inválidos sem gastar ações nem criar execução', async t => {
  const qa = session(t)
  await qa.plan(candidate)
  for (const overrides of [
    { probes: [{}] },
    { probes: [{ ...probe, effect: 0 }] },
    { risks: [], probes: [probe] },
    { probes: [{ ...probe, strategy: 'visual' }] },
    { probes: [{ ...probe, step: 1 }] },
    { probes: [probe, probe] },
    { probes: [probe, probe, probe] },
    { steps: [action, { ...assertion, actual: 3 }] },
    { steps: [action, { ...assertion, actual: { ref: 'pedido', path: 'saldo' } }] },
    { steps: [action, assertion, assertion], probes: [probe, { ...probe, role: 'challenge', step: 3 }] },
  ]) {
    await assert.rejects(qa.run(overrides), /probe|controle e desafio/)
  }
  const result = await qa.schedule()
  assert.equal(result.left.runs, 12)
  assert.equal(result.left.steps, 150)
  assert.deepEqual(result.cases[0].runs, [])
})

test('escolhe variação e confirmação pelo resultado observado', async t => {
  const qa = session(t)
  await qa.plan(candidate)
  await qa.run()
  let flows = (await qa.schedule()).flows
  assert.equal(flows.next.role, 'challenge')
  assert.equal(flows.next.strategy, 'state')
  const varied = { ...probe, role: 'challenge', condition: 'Pedido confirmado anteriormente' }
  const confirm = { ...varied, role: 'confirmation' }
  const steps = [{ ...action, url: '/pedidos/confirmado' }, assertion]
  await qa.run({ steps, probes: [confirm] }, failed)
  const response = await qa.run({ steps, probes: [varied] }, failed)
  flows = (await qa.schedule()).flows
  assert.equal(flows.next.role, 'confirmation')
  assert.equal(flows.next.run, response.id)
  assert.equal(flows.next.condition, varied.condition)
  await qa.run({ replay: response.id }, failed)
  assert.equal((await qa.schedule()).flows.next.role, 'confirmation')
  await qa.run({ steps, probes: [confirm] })
  assert.equal((await qa.schedule()).flows.next.role, 'confirmation')
  await qa.run({ steps, probes: [confirm] }, { ...failed, error: { ...failed.error, actual: 5 } })
  assert.equal((await qa.schedule()).flows.next.role, 'confirmation')
  await qa.run({ steps: [{...action,url:'/caminho-diferente'},assertion], probes: [confirm] }, failed)
  assert.equal((await qa.schedule()).flows.next.role, 'confirmation')
  await qa.run({ steps, probes: [confirm] }, failed)
  assert.equal((await qa.schedule()).flows.next.strategy, 'boundary')
  await qa.run({
    steps: [{ ...action, url: '/pedidos/limite' }, assertion],
    probes: [{ ...varied, strategy: 'boundary', condition: 'Quantidade igual ao saldo' }],
  })
  flows = (await qa.schedule()).flows
  assert.equal(flows.total, 1)
  assert.equal(flows.observed, 1)
  assert.equal(flows.unresolved, 0)
  assert.equal(flows.next, null)
  assert.ok(flows.edges[0].effects[0].strategies[0].confirmed.includes(response.id))
})

test('controle e desafio não formam contraste se só mudou a expectativa ou o rótulo', async t => {
  const qa = session(t)
  await qa.plan(candidate)
  await qa.run()
  await qa.run({
    steps: [{ saveAs: 'pedido', url: '/pedidos/base', action: 'api' }, { ...assertion, expected: 7 }],
    probes: [{ ...probe, role: 'challenge', condition: 'Pedido atualizado' }],
  }, failed)
  await qa.run({
    steps: [{ ...action, url: '/pedidos/atualizado' }, assertion],
    probes: [{ ...probe, role: 'challenge', condition: ' pedido   NOVO ' }],
  })
  const { flows } = await qa.schedule()
  assert.equal(flows.edges[0].effects[0].strategies[0].contrasted, false)
  assert.equal(flows.unresolved, 1)
  assert.equal(flows.next.role, 'challenge')
  assert.equal(flows.next.strategy, 'boundary')
})

test('opções padrão de leitura não encerram a lacuna do fluxo', async t => {
  const qa = session(t)
  await qa.plan(candidate)
  await qa.run()
  const challenge = { ...probe, role: 'challenge', condition: 'Uma nova descrição da leitura' }
  await qa.run({
    steps: [{ ...action, method: 'GET', format: 'json', resolveRefs: false }, assertion],
    probes: [challenge],
  })
  const { flows } = await qa.schedule()
  assert.equal(flows.edges[0].effects[0].strategies[0].contrasted, false)
  assert.equal(flows.next.role, 'challenge')
})

test('a leitura adicional depois da captura não varia o efeito já observado', async t => {
  const qa = session(t)
  await qa.plan(candidate)
  await qa.run()
  const challenge = { ...probe, role: 'challenge', condition: 'Consulta auxiliar adicionada' }
  await qa.run({
    steps: [action, { action: 'api', url: '/auxiliar' }, assertion],
    probes: [{ ...challenge, step: 3 }],
  }, { status: 'passed', observations: [{ step: 3, action: 'assert' }] })
  const { flows } = await qa.schedule()
  assert.equal(flows.edges[0].effects[0].strategies[0].contrasted, false)
  assert.equal(flows.next.role, 'challenge')
})

test('a revisão usa o plano selado de uma execução de fluxo anterior', async t => {
  const qa = session(t)
  await qa.plan(candidate)
  await qa.run({ steps: [{ ...action, method: 'GET' }, assertion] })
  const statePath = join(qa.root, '.qa', 'state.json')
  const state = read(statePath)
  const savedProbe = state.runs[0].probes[0]
  delete savedProbe.signatureVersion
  savedProbe.signature = digest(JSON.stringify([{ action: 'api', method: 'GET', url: action.url }]))
  save(statePath, state)
  const challenge = { ...probe, role: 'challenge', condition: 'Outra descrição' }
  await qa.run({ probes: [challenge] })
  let flows = (await qa.schedule()).flows
  assert.equal(flows.edges[0].effects[0].strategies[0].contrasted, false)
  assert.equal(read(statePath).runs[0].probes[0].signature, savedProbe.signature)
  await qa.run({
    steps: [{ ...action, query: { situacao: 'confirmado' } }, assertion],
    probes: [{ ...challenge, condition: 'Pedido já confirmado' }],
  })
  flows = (await qa.schedule()).flows
  assert.equal(flows.edges[0].effects[0].strategies[0].contrasted, true)
})

test('o contraste preserva produtores dos dados, a ordem e entradas de uma mutação', () => {
  const lookup = { action: 'api', url: '/identificador', saveAs: 'id' }
  const mutation = { action: 'api', method: 'POST', url: '/pedidos', resolveRefs: true, body: { codigo: { ref: 'id' }, quantidade: 2 } }
  const baseline = scenarioSignature([lookup, mutation, action, assertion], 4)

  const renamed = { ...mutation, body: { ...mutation.body, codigo: { ref: 'identificador', path: [] } } }
  assert.equal(scenarioSignature([{ ...lookup, saveAs: 'identificador' }, renamed, action, assertion], 4), baseline)
  assert.notEqual(scenarioSignature([{ ...lookup, url: '/outro-id' }, mutation, action, assertion], 4), baseline)
  assert.notEqual(scenarioSignature([lookup, { ...mutation, body: { ...mutation.body, quantidade: 3 } }, action, assertion], 4), baseline)
  assert.notEqual(scenarioSignature([lookup, { ...mutation, method: 'PUT' }, action, assertion], 4), baseline)

  const before = { action: 'click', target: '#antes' }
  const after = { action: 'click', target: '#depois' }
  assert.notEqual(scenarioSignature([before, after, action, assertion], 4), scenarioSignature([after, before, action, assertion], 4))
})

test('separa passos observados, erro técnico e asserções ainda pendentes e preserva a revisão no relatório', async t => {
  const qa = session(t, { maxRuns: 3 })
  await qa.plan({ ...candidate, flow: { ...flow, effects: [...flow.effects, 'Registro persistido'] } })
  const second = { ...probe, effect: 2, step: 3 }
  const steps = [action, assertion, assertion]
  await qa.run({ steps, probes: [probe, second] }, failed)
  await qa.run({
    steps, probes: [probe, second],
  }, { status: 'error', observations: [{ step: 2, action: 'assert' }], error: { step: 3, action: 'assert' } })
  await qa.run({ steps, probes: [probe, second] }, { ...failed, unsettledNetwork: [{ message: 'Regra incompleta' }] })
  const { flows } = await qa.schedule()
  const [first, last] = flows.edges[0].effects
  assert.deepEqual(first.attempts.map(({ reached, outcome }) => [reached, outcome]),
    [[true, 'failed'], [true, 'technical'], [true, 'technical']])
  assert.deepEqual(last.attempts.map(({ reached, outcome }) => [reached, outcome]),
    [[false, 'pending'], [true, 'technical'], [false, 'pending']])
  assert.equal(flows.total, 2)
  assert.equal(flows.observed, 1)
  assert.equal(flows.unresolved, 2)
  assert.equal(flows.next, null)
  assert.deepEqual((await qa.close()).flows, flows)
})

test('a primeira orientação distingue a ação da asserção sem criar execução ou conceder cobertura', async t => {
  const qa=session(t)
  const file=join(qa.root,'roteiro.json')
  save(file,{auto:false,operations:['Reservar'],risks:[candidate]})
  const agenda=await main(qa.root,['plan',file])
  assert.match(agenda.runLinks.operations,/Não inclua assert/)
  assert.match(agenda.runLinks.probes,/execuções distintas/)
  assert.equal(agenda.portfolio.verified,0)
  assert.equal(agenda.flows.observed,0)
  assert.equal((await main(qa.root,['status'])).runs.length,0)
  await qa.run({})
  assert.equal((await main(qa.root,['plan',file])).runLinks,undefined)
})

test('o formato de probes só aparece quando há fluxo', async t => {
  const qa=session(t)
  const file=join(qa.root,'orientacao.json')
  save(file,{auto:false,risks:[{...candidate,flow:undefined}]})
  assert.equal((await main(qa.root,['plan',file])).runLinks,undefined)
  save(file,{operations:['Reservar']})
  const agenda=await main(qa.root,['plan',file])
  assert.ok(agenda.runLinks.operations)
  assert.equal(agenda.runLinks.probes,undefined)
})
