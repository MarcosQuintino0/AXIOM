import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'

import { automationCommand } from '../../src/modules/automation/index.js'
import { loadMaintenance } from '../../src/modules/automation/maintenance/request.js'
import { reportRisks } from '../../src/modules/automation/maintenance/risks/index.js'
import type { RiskReport, RiskRow } from '../../src/modules/automation/maintenance/risks/model.js'
import { OPERATION, requirement, requirements, workspace } from '../support/maintenance-fixtures.js'

type Space = ReturnType<typeof workspace>

const delivery = {
  organization: 'lab',
  product: 'reservas',
  version: '1',
  environment: 'local',
  profile: 'api',
  components: { api: 'v1' },
}

const entry = (id: string, extra: object = {}) => ({
  id,
  method: 'POST',
  risk: 'low',
  traits: [],
  rules: [],
  ...extra,
})

const links = (pairs: [string, string][]) =>
  pairs.map(([id, endpoint]) => ({ id, endpoint, clients: [] }))

function inventory(save: Space['save'], paths: object) {
  save('qa/openapi.json', { openapi: '3.0.0', paths })
  return save('qa/fontes.json', {
    schema: 1,
    delivery,
    sources: [{ id: 'contrato', kind: 'openapi', path: 'qa/openapi.json' }],
  })
}

async function reportOf(t: TestContext, prepare: (space: Space) => object = () => ({})) {
  const space = workspace(t)
  const extra = prepare(space)
  const context = await loadMaintenance(space.root, space.request(extra))
  return { space, report: await reportRisks(context, []) }
}

const rowOf = (report: RiskReport, id: string): RiskRow => {
  const found = report.rows.find((row) => row.ids.includes(id) || row.endpoint === id)
  assert.ok(found, id)
  return found
}

const codes = (row: RiskRow) => row.signals.map(({ code }) => code)

/** Operations declared only as links, without requirements or risk entries. */
const bare =
  (pairs: [string, string][], extra: object = {}) =>
  ({ save }: Space) => {
    save('suite/docs/requisitos.json', requirements([], { operations: links(pairs) }))
    return extra
  }

test('keeps an unclassifiable operation pending with a question and never low', async (t) => {
  const { report } = await reportOf(t, bare([['opcoes', 'OPTIONS /reservas']]))
  const row = rowOf(report, 'opcoes')
  assert.deepEqual([row.proposed, row.declared, row.status], [null, null, 'pending'])
  assert.match(row.questions[0] ?? '', /Qual é o risco/u)
  assert.equal(row.approval, 'not-granted')
})

test('proposes a plain read as low and says that only the method was used', async (t) => {
  const { report } = await reportOf(t, bare([['listar', 'GET /reservas']]))
  const row = rowOf(report, 'listar')
  assert.deepEqual([row.proposed, row.status], ['low', 'proposal'])
  assert.match(row.signals[0]?.justification ?? '', /somente pelo método GET/u)
  assert.equal(row.questions.length, 0)
})

test('treats a path word as a weak signal that only raises a question', async (t) => {
  const { report } = await reportOf(
    t,
    bare([
      ['consultar', 'GET /reservas/{id}/cancelamentos'],
      ['estornar', 'POST /pagamentos/{id}/estornar'],
    ]),
  )
  const read = rowOf(report, 'consultar')
  assert.deepEqual([read.proposed, read.status], [null, 'pending'])
  const write = rowOf(report, 'estornar')
  assert.equal(write.proposed, 'medium')
  assert.ok(codes(write).includes('path-item-action'))
  assert.ok(write.signals.some((item) => item.code === 'path-word' && item.level === null))
  assert.ok(write.questions.some((question) => question.includes('estorn')))
})

test('flags a proposal above the declared risk without overwriting the risk file', async (t) => {
  let file = ''
  const { space, report } = await reportOf(t, ({ save }) => {
    const operations = [entry('cancelar', { traits: ['concurrent', 'writes'] })]
    file = save('qa/operacoes.json', { schema: 1, operations })
    return { operations: file }
  })
  const before = readFileSync(join(space.root, file), 'utf8')
  const row = rowOf(report, 'cancelar')
  assert.deepEqual([row.declared, row.proposed, row.status], ['low', 'high', 'divergent'])
  assert.match(row.questions[0] ?? '', /proposta é alto e o declarado é baixo/u)
  assert.equal(readFileSync(join(space.root, file), 'utf8'), before)
  assert.equal(report.status, 'review')
})

test('keeps a declaration above the proposal as declared', async (t) => {
  const { report } = await reportOf(t, ({ save }) => {
    save('suite/docs/requisitos.json', requirements([], { operations: [] }))
    const operations = [
      entry('job', { method: undefined, kind: 'job', risk: 'high' }),
      entry('solto', { method: 'get', risk: 'medium' }),
    ]
    return { operations: save('qa/operacoes.json', { schema: 1, operations }) }
  })
  const job = rowOf(report, 'job')
  assert.deepEqual([job.proposed, job.status, job.endpoint], [null, 'declared', null])
  assert.deepEqual(rowOf(report, 'solto').status, 'declared')
})

test('raises the level for protected, critical and much depended operations', async (t) => {
  const { report } = await reportOf(t, ({ save }) => {
    const items = [
      requirement({ operation: 'protegida', protects: 'Vaga presa' }),
      requirement({ id: 'B', operation: 'critica', target: 'outra', critical: true }),
    ]
    const operations = links([
      ['protegida', 'GET /a'],
      ['critica', 'GET /b'],
      ['base', 'GET /c'],
      ['pouca', 'GET /d'],
    ])
    save('suite/docs/requisitos.json', requirements(items, { operations }))
    const uses = (id: string, dependsOn: string[]) => entry(id, { method: 'GET', dependsOn })
    const risk = [uses('x', ['base', 'pouca']), uses('y', ['base']), uses('z', ['base'])]
    return { operations: save('qa/operacoes.json', { schema: 1, operations: risk }) }
  })
  assert.ok(codes(rowOf(report, 'protegida')).includes('protected-requirement'))
  assert.equal(rowOf(report, 'critica').proposed, 'high')
  assert.ok(codes(rowOf(report, 'base')).includes('many-dependents'))
  assert.equal(rowOf(report, 'base').proposed, 'high')
  assert.equal(rowOf(report, 'pouca').proposed, 'medium')
})

test('reads contract answers, numeric input, traits and effects', async (t) => {
  const { report } = await reportOf(t, (space) => {
    const body = {
      content: {
        'application/json': { schema: { type: 'object', properties: { q: { type: 'integer' } } } },
      },
    }
    const answers = { '202': {}, '403': {}, '409': {} }
    bare([])(space)
    const traits = ['calculation', 'stateful']
    const effects = [{ id: 'saldo', required: true }]
    return {
      inventory: inventory(space.save, {
        '/reservas': { post: { requestBody: body, responses: answers } },
        '/reservas/{id}': { delete: {} },
      }),
      operations: space.save('qa/operacoes.json', {
        schema: 1,
        operations: [entry('motor', { traits, effects, risk: 'high' })],
      }),
    }
  })
  const post = rowOf(report, 'POST /reservas')
  for (const code of ['response-accepted', 'response-denied', 'response-conflict', 'numeric-input'])
    assert.ok(codes(post).includes(code), code)
  assert.equal(post.proposed, 'medium')
  assert.equal(rowOf(report, 'DELETE /reservas/{id}').proposed, 'high')
  const engine = rowOf(report, 'motor')
  for (const code of ['trait-high', 'trait-medium', 'required-effect'])
    assert.ok(codes(engine).includes(code), code)
  assert.ok(!report.limitations.some((item) => item.startsWith('Sem inventário')))
})

test('orders high, pending, medium and low and then by endpoint', async (t) => {
  const { report } = await reportOf(
    t,
    bare([
      ['b', 'GET /b'],
      ['a', 'GET /a'],
      ['medio', 'POST /m'],
      ['alto', 'DELETE /z'],
      ['talvez', 'OPTIONS /o'],
    ]),
  )
  assert.deepEqual(
    report.rows.map(({ ids }) => ids[0]),
    ['alto', 'talvez', 'medio', 'a', 'b'],
  )
  assert.deepEqual(report.counts.levels, { high: 1, pending: 1, medium: 1, low: 2 })
  assert.deepEqual(report.counts.statuses, {
    declared: 0,
    proposal: 4,
    divergent: 0,
    pending: 1,
  })
})

test('is complete only with inventory and every risk declared', async (t) => {
  const declared = (space: Space, extra: object = {}) => ({
    operations: space.save('qa/operacoes.json', {
      schema: 1,
      operations: [entry('cancelar', { risk: 'high' })],
    }),
    ...extra,
  })
  const path = OPERATION.slice('POST '.length)
  const full = await reportOf(t, (space) =>
    declared(space, { inventory: inventory(space.save, { [path]: { post: {} } }) }),
  )
  assert.equal(full.report.status, 'complete')
  const partial = await reportOf(t, (space) => declared(space))
  assert.equal(partial.report.status, 'review')
  assert.ok(partial.report.limitations.some((item) => item.startsWith('Sem inventário')))
})

test('reports requirements of undeclared operations and redacts every label', async (t) => {
  const secret = 'ghp_' + 'a'.repeat(24)
  const { report } = await reportOf(t, ({ save }) => {
    const items = [requirement({ operation: 'desconhecida' })]
    const operations = links([[secret, 'GET /x/' + secret]])
    save('suite/docs/requisitos.json', requirements(items, { operations }))
    return {}
  })
  assert.doesNotMatch(JSON.stringify(report), /ghp_a/u)
  assert.ok(report.limitations.some((item) => item.startsWith('1 requisito(s)')))
  assert.ok(report.limitations.some((item) => item.startsWith('Sem arquivo de risco')))
  assert.equal(report.status, 'review')
})

test('runs deterministically through the command without expected values', async (t) => {
  const space = workspace(t)
  const path = space.request({})
  const run = () => automationCommand(space.root, ['maintenance', 'risks', path])
  const first = await run()
  assert.deepEqual(first, await run())
  assert.match(JSON.stringify(first), /"kind":"automation-risks"/u)
  assert.doesNotMatch(JSON.stringify(first), /cancelada|r-1/u)
})
