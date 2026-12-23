import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'

import { buildGraph } from '../../src/modules/automation/maintenance/impact/graph.js'
import { planImpact } from '../../src/modules/automation/maintenance/impact/index.js'
import { endpointKey } from '../../src/modules/automation/maintenance/impact/operations.js'
import { loadMaintenance } from '../../src/modules/automation/maintenance/request.js'
import {
  capture,
  CASE,
  catalog,
  CLIENT,
  match,
  mismatch,
  requirement,
  requirements,
  rule,
  SPEC,
  workspace,
} from '../support/maintenance-fixtures.js'

const PAY = 'RES-02-PAGAR'
const HOTEL = 'HOT-01-LISTAR'
const PAY_SPEC = 'tests/reservas/pagar.spec.ts'
const HOTEL_SPEC = 'tests/hoteis/listar.spec.ts'
const FLOW = 'tests/suporte/fluxo.ts'
const SHARED = 'src/clientes/comum.ts'
const ALL = [HOTEL, CASE, PAY].sort()

function specText(id: string, imports: string) {
  return `// Escopo: reservas
// Limite: laboratório local
// Regra: RES-01
import { expect, test } from '@playwright/test'
${imports}

test.describe('Fluxo', () => {
  test('Executar o comportamento [${id}]', async () => {
    expect(1).toBe(1)
  })
})
`
}

const PAY_RULE = rule({
  code: 'RES-02',
  domain: 'pagamento',
  name: 'registraPagamento',
  description: 'Pagar registra o pagamento',
  source: { title: 'Contrato', revision: '1', path: 'docs/pagamento.md' },
  cases: [{ id: PAY, spec: PAY_SPEC }],
})

const HOTEL_RULE = rule({
  code: 'HOT-01',
  domain: 'hoteis',
  name: 'listaHoteis',
  description: 'Listar devolve os hotéis',
  source: { title: 'Contrato', revision: '1' },
  cases: [{ id: HOTEL, spec: HOTEL_SPEC }],
})

function manifest(rules: object[] = [rule(), PAY_RULE, HOTEL_RULE]) {
  return {
    ...catalog(rules),
    domains: ['cancelamento', 'pagamento', 'hoteis'].map((key) => ({ key, title: key })),
  }
}

const payRequirement = requirement({
  id: 'RES-02-A',
  rule: 'RES-02',
  revision: '1',
  operation: 'pagar',
  case: PAY,
})

const links = [
  { id: 'cancelar', endpoint: 'POST /reservas/{id}/cancelar', clients: [CLIENT] },
  { id: 'pagar', endpoint: 'POST /reservas/:reservaId/pagar', clients: [] },
]

const requirementSet = (items: object[] = [requirement(), payRequirement]) =>
  requirements(items, { operations: links })

/** Two more domains: payment uses a helper chain that ends in a shared client with a cycle. */
function suite(t: TestContext) {
  const work = workspace(t)
  const { save } = work
  save(
    'suite/' + PAY_SPEC,
    specText(PAY, "import { fluxo } from '../suporte/fluxo.js'\nvoid fluxo"),
  )
  save('suite/' + HOTEL_SPEC, specText(HOTEL, "import fs from 'node:fs'\nvoid fs"))
  save('suite/' + FLOW, "export * from '../../src/clientes/comum'\nexport const fluxo = 1\n")
  save('suite/' + SHARED, "import '../../tests/suporte/fluxo.ts'\nexport const comum = 1\n")
  save('suite/docs/pagamento.md', '# Pagamento\n')
  save('suite/docs/regras.json', manifest())
  save('suite/docs/requisitos.json', requirementSet())
  const request = (extra: object = {}) => work.request(extra)
  const plan = async (extra: object = {}) =>
    planImpact(await loadMaintenance(work.root, request(extra)))
  return { ...work, request, plan }
}

type Suite = ReturnType<typeof suite>

const body = (properties: object, required: string[] = []) => ({
  requestBody: {
    content: { 'application/json': { schema: { type: 'object', properties, required } } },
  },
  responses: { '200': { description: 'ok' } },
})

function contract(work: Suite, before: object, after: object) {
  const document = (paths: object) => ({
    openapi: '3.0.0',
    info: { title: 'x', version: '1' },
    paths,
  })
  return {
    before: work.save('qa/antes.json', document(before)),
    after: work.save('qa/depois.json', document(after)),
  }
}

const text = { type: 'string' }

function operations(items: object[]) {
  return {
    schema: 1,
    operations: items.map((item) => ({
      method: 'POST',
      risk: 'low',
      traits: [],
      rules: [],
      ...item,
    })),
  }
}

const ids = (items: { id: string }[]) => items.map(({ id }) => id)

test('ignores how path parameters are written', () => {
  assert.equal(endpointKey('GET /a/{id}/b/:other'), endpointKey('GET /a/{x}/b/{y}'))
  assert.notEqual(endpointKey('GET /a/{id}'), endpointKey('POST /a/{id}'))
})

test('reports no impact and still requires the complete run on acceptance', async (t) => {
  const report = await suite(t).plan()
  assert.equal(report.status, 'no-impact')
  assert.equal(report.scope, 'targeted')
  assert.deepEqual([report.queue, report.retest.affected, report.changes], [[], [], []])
  assert.deepEqual(report.retest.onAcceptance, ALL)
  assert.match(report.retest.reason, /execução completa/u)
})

test('separates direct from transitive reach and survives an import cycle', async (t) => {
  const work = suite(t)
  const report = await work.plan({ changedFiles: [SHARED, PAY_SPEC] })
  assert.equal(report.scope, 'targeted')
  assert.deepEqual(
    report.queue.map((item) => [item.id, item.cases.map((entry) => entry.reach)]),
    [
      ['file:' + SHARED, ['transitive']],
      ['file:' + PAY_SPEC, ['direct']],
    ].sort(),
  )
  assert.deepEqual(report.retest.affected, [PAY])
})

test('marks imports that static reading cannot follow', (t) => {
  const { root, save } = suite(t)
  const specs = [
    "import './nada.js'",
    "const name = './x'\nawait import(name)",
    "import '@/clientes/x'",
    "import '../../../fora.js'",
    "const x = require('src/clientes/comum')",
    'import (',
  ].map((line, index) => {
    const file = 'tests/aberto/' + index + '.spec.ts'
    save('suite/' + file, line + '\n')
    return file
  })
  save('suite/tests/aberto/dados.json', '{}')
  save('suite/tests/aberto/ok.spec.ts', "import x = require('./dados.json')\nimport 'pacote'\n")
  const graph = buildGraph(root + '/suite', [...specs, 'tests/aberto/ok.spec.ts'])
  assert.deepEqual([...graph.incomplete].sort(), specs)
  assert.equal(graph.reach('tests/aberto/dados.json').size, 1)
  assert.equal(graph.reach('nada.ts').size, 0)
})

test('widens to the domain of a shared client when an import is unresolved', async (t) => {
  const work = suite(t)
  work.save('suite/' + HOTEL_SPEC, specText(HOTEL, "import './nada.js'"))
  const report = await work.plan({ changedFiles: [CLIENT] })
  assert.equal(report.scope, 'widened')
  const [item] = report.queue
  assert.equal(item?.certainty, 'ambiguous')
  assert.deepEqual(ids(item?.cases ?? []), [CASE])
  assert.match(item?.questions.join(' ') ?? '', /não resolve em tests\/hoteis/u)
})

test('widens unknown and unreached files to every case', async (t) => {
  const work = suite(t)
  work.save('suite/src/solto.ts', 'export const solto = 1\n')
  const report = await work.plan({ changedFiles: ['src/solto.ts', 'src/sumiu.ts'] })
  assert.equal(report.scope, 'widened')
  assert.deepEqual(report.retest.affected, ALL)
  for (const item of report.queue) {
    assert.equal(item.cases.length, 3)
    assert.deepEqual(item.context, item.files)
  }
  const questions = JSON.stringify(report.queue)
  assert.match(questions, /src\/sumiu\.ts não foi encontrado/u)
  assert.match(questions, /Nenhum spec alcança src\/solto\.ts/u)
})

test('widens an unreached rule source only within its domain', async (t) => {
  const work = suite(t)
  const report = await work.plan({ changedFiles: ['docs/pagamento.md'] })
  assert.deepEqual(report.retest.affected, [PAY])
  assert.equal(report.queue[0]?.rules[0]?.source, 'docs/pagamento.md')
})

test('reaches a renamed path parameter and merges changes of one operation', async (t) => {
  const work = suite(t)
  const changed = contract(
    work,
    { '/reservas/{id}/cancelar': { post: body({ motivo: text }) } },
    { '/reservas/{reservaId}/cancelar': { post: body({ motivo: text, nota: text }, ['nota']) } },
  )
  const report = await work.plan({ contract: changed, changedFiles: [CLIENT] })
  const [item, ...others] = report.queue
  assert.deepEqual(others, [])
  assert.deepEqual(
    [item?.id, item?.risk, item?.certainty, item?.operation],
    ['operation:cancelar', 'high', 'confirmed', 'cancelar'],
  )
  assert.ok((item?.changes.length ?? 0) >= 2)
  assert.deepEqual(item?.context, [CLIENT, SPEC])
  assert.deepEqual(item?.requirements, ['RES-01-A'])
  assert.equal(report.status, 'review')
})

test('asks about an addition without cases and widens an undeclared endpoint', async (t) => {
  const work = suite(t)
  work.save('suite/docs/requisitos.json', requirementSet([requirement()]))
  const paid = { '/reservas/{id}/pagar': { post: body({}) } }
  const more = { '/reservas/{id}/pagar': { post: body({ cupom: text }) } }
  const added = await work.plan({ contract: contract(work, paid, more) })
  assert.deepEqual([added.queue[0]?.risk, added.queue[0]?.cases], ['low', []])
  assert.match(added.queue[0]?.questions.join(' ') ?? '', /precisa de uma regra/u)
  const unknown = await work.plan({
    contract: contract(work, {}, { '/novo': { post: body({}) } }),
  })
  assert.equal(unknown.scope, 'widened')
  assert.equal(unknown.queue[0]?.id, 'endpoint:POST /novo')
  assert.deepEqual(unknown.retest.affected, ALL)
})

test('widens a removed operation and an ambiguous change within the domain', async (t) => {
  const work = suite(t)
  const path = '/reservas/{id}/cancelar'
  const removed = await work.plan({
    contract: contract(work, { [path]: { post: body({}) } }, {}),
  })
  assert.equal(removed.queue[0]?.certainty, 'ambiguous')
  assert.equal(removed.queue[0]?.risk, 'high')
  assert.deepEqual(removed.retest.affected, [CASE])
  const moved = await work.plan({
    contract: contract(work, { [path]: { post: body({}) } }, { [path]: { put: body({}) } }),
  })
  assert.equal(moved.scope, 'widened')
})

test('follows operations that depend on the changed one and keeps risk notes', async (t) => {
  const work = suite(t)
  const declared = operations([
    { id: 'cancelar', risk: 'high', exceptions: ['Sem estorno'], uncertainties: ['Há prazo?'] },
    { id: 'pagar', dependsOn: ['cancelar'] },
    { id: 'listar', dependsOn: ['pagar'], covered: [{ family: 'contract', cases: [HOTEL] }] },
  ])
  const report = await work.plan({
    operations: work.save('qa/operacoes.json', declared),
    changedFiles: [CLIENT],
  })
  const [item] = report.queue
  assert.deepEqual(
    item?.cases.map((entry) => [entry.id, entry.reach]),
    [
      [HOTEL, 'transitive'],
      [CASE, 'direct'],
      [PAY, 'transitive'],
    ],
  )
  assert.deepEqual([item?.risk, item?.exceptions], ['high', ['Sem estorno']])
  assert.ok(item?.questions.includes('Há prazo?'))
})

test('queues a shared client under both operations and orders ties by ID', async (t) => {
  const work = suite(t)
  const shared = links.map((link) => ({ ...link, clients: [SHARED] }))
  work.save(
    'suite/docs/requisitos.json',
    requirements([requirement(), payRequirement], { operations: shared }),
  )
  const report = await work.plan({ changedFiles: [SHARED] })
  assert.deepEqual(
    report.queue.map((item) => [item.position, item.id]),
    [
      [1, 'operation:cancelar'],
      [2, 'operation:pagar'],
    ],
  )
  const risky = await work.plan({
    changedFiles: [SHARED],
    operations: work.save('qa/o.json', operations([{ id: 'pagar', risk: 'high' }])),
  })
  assert.deepEqual(ids(risky.queue), ['operation:pagar', 'operation:cancelar'])
})

function withBaseline(work: Suite, rules: object[], items: object[] = [requirement()]) {
  return {
    evidence: [
      work.saveRun('atual', capture([{ readings: [match()] }])),
      work.saveRun('antes', capture([{ readings: [match()] }])),
    ],
    baseline: {
      evidence: 'antes',
      requirements: work.save('qa/base-requisitos.json', requirementSet(items)),
      rules: work.save('qa/base-regras.json', manifest(rules)),
    },
  }
}

test('reports rule revision, description, expectation and case changes without values', async (t) => {
  const work = suite(t)
  const expected = (value: string) => [{ key: 'estado', value }]
  work.save(
    'suite/docs/regras.json',
    manifest([rule({ expected: expected('segredo-novo') }), PAY_RULE, HOTEL_RULE]),
  )
  const before = rule({
    description: 'Outra descrição',
    source: { title: 'Contrato de reservas', revision: '2' },
    expected: expected('segredo-antigo'),
    cases: [
      { id: CASE, spec: SPEC },
      { id: PAY, spec: PAY_SPEC },
    ],
  })
  const report = await work.plan(withBaseline(work, [before, PAY_RULE, HOTEL_RULE]))
  const [item] = report.queue
  assert.equal(item?.id, 'operation:cancelar')
  assert.equal(item?.changes.length, 4)
  assert.match(item?.changes.join(' ') ?? '', /da revisão 2 para 3/u)
  assert.deepEqual(report.retest.affected, [CASE, PAY].sort())
  assert.doesNotMatch(JSON.stringify(report), /segredo|cancelada/u)
})

test('queues added and removed rules, widening when a removed rule is still cited', async (t) => {
  const work = suite(t)
  const extra = { ...HOTEL_RULE, code: 'HOT-02', name: 'outraLista', cases: [] }
  const added = await work.plan(withBaseline(work, [rule(), PAY_RULE]))
  assert.equal(added.queue[0]?.id, 'rule:HOT-01')
  assert.equal(added.queue[0]?.certainty, 'confirmed')
  const gone = await work.plan(withBaseline(work, [rule(), PAY_RULE, HOTEL_RULE, extra]))
  assert.deepEqual([gone.queue[0]?.id, gone.queue[0]?.risk], ['rule:HOT-02', 'high'])
  work.save('suite/docs/requisitos.json', requirementSet([requirement()]))
  const work2 = withBaseline(work, [rule(), PAY_RULE, HOTEL_RULE])
  const context = await loadMaintenance(work.root, work.request(work2))
  context.catalog.rules = context.catalog.rules.filter(({ code }) => code !== 'RES-01')
  const cited = await planImpact(context)
  assert.equal(cited.scope, 'widened')
  assert.match(cited.queue[0]?.questions.join(' ') ?? '', /ainda é citada/u)
})

test('raises the history alerts of protected regressions', async (t) => {
  const work = suite(t)
  const guarded = requirement({ protects: 'BUG-1' })
  work.save('suite/docs/requisitos.json', requirementSet([guarded]))
  const runs = {
    good: capture([{ readings: [match()] }]),
    bad: capture([{ readings: [mismatch()] }]),
    none: capture([
      { readings: [match({ subject: { stage: 'api', target: 'reserva', field: 'total' } })] },
    ]),
  }
  const evidence = Object.entries(runs).map(([id, run]) => work.saveRun(id, run))
  const alertOf = async (history: string[]) => {
    const report = await work.plan({ evidence, history, current: undefined })
    return [report.history[0]?.alert, report.status, report.findings.map(({ code }) => code)]
  }
  assert.deepEqual(await alertOf(['good', 'none']), [
    'lost-proof',
    'blocked',
    ['protected-regression-lost'],
  ])
  assert.deepEqual(await alertOf(['good', 'bad']), [
    'in-doubt',
    'review',
    ['protected-regression-in-doubt'],
  ])
  assert.deepEqual(await alertOf(['bad']), [
    'never-proven',
    'review',
    ['protected-regression-never-proven'],
  ])
  assert.deepEqual(await alertOf(['bad', 'good']), [null, 'no-impact', []])
  assert.deepEqual(await alertOf([]), [null, 'no-impact', []])
  const current = await work.plan({ evidence, current: 'good' })
  assert.deepEqual(current.history[0]?.entries.length, 1)
})

test('blocks a removed protection unless an independent reviewer approved it', async (t) => {
  const work = suite(t)
  const base = withBaseline(
    work,
    [rule(), PAY_RULE, HOTEL_RULE],
    [requirement({ id: 'VELHO', protects: 'BUG-9' })],
  )
  const plan = (reviewer: string, revision = '3') =>
    work.plan({
      ...base,
      approvals: work.save('qa/aprovacoes.json', {
        schema: 1,
        approvals: [{ requirement: 'VELHO', kind: 'removed', reviewer, reason: 'x', revision }],
      }),
    })
  const missing = await work.plan(base)
  assert.equal(missing.status, 'blocked')
  assert.deepEqual(missing.changes, [
    {
      origin: 'proof',
      id: 'VELHO',
      detail: missing.findings[0]?.message,
    },
  ])
  assert.equal((await plan('Ana')).status, 'blocked')
  assert.equal((await plan(' ANÁ ')).status, 'blocked')
  assert.equal((await plan('Bia', '2')).status, 'blocked')
  assert.equal((await plan('Bia')).status, 'no-impact')
})

test('is deterministic under permuted inputs', async (t) => {
  const work = suite(t)
  const first = await work.plan({ changedFiles: [SHARED, CLIENT, PAY_SPEC] })
  work.save('suite/docs/requisitos.json', requirementSet([payRequirement, requirement()]))
  work.save('suite/docs/regras.json', manifest([HOTEL_RULE, PAY_RULE, rule()]))
  const second = await work.plan({ changedFiles: [PAY_SPEC, CLIENT, SHARED] })
  assert.deepEqual(second, first)
})
