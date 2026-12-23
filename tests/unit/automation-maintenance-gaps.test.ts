import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'

import { reportProofs } from '../../src/modules/automation/maintenance/compare/index.js'
import { assessEfficacy } from '../../src/modules/automation/maintenance/efficacy/index.js'
import { planImpact } from '../../src/modules/automation/maintenance/impact/index.js'
import { buildApiMap, serializeApiMap } from '../../src/modules/automation/maintenance/map/build.js'
import { label } from '../../src/modules/automation/maintenance/map/labels.js'
import type {
  ApiMap,
  GapKind,
  MapParts,
} from '../../src/modules/automation/maintenance/map/model.js'
import { renderApiMap } from '../../src/modules/automation/maintenance/map/render.js'
import { loadMaintenance } from '../../src/modules/automation/maintenance/request.js'
import {
  capture,
  CASE,
  catalog,
  match,
  mismatch,
  OPERATION,
  requirement,
  requirements,
  rule,
  SPEC,
  workspace,
} from '../support/maintenance-fixtures.js'

type Space = ReturnType<typeof workspace>

async function mapOf(
  t: TestContext,
  prepare: (space: Space) => object = () => ({}),
  more: Partial<MapParts> = {},
) {
  const space = workspace(t)
  const extra = prepare(space)
  const context = await loadMaintenance(space.root, space.request(extra))
  const parts: MapParts = {
    discovery: null,
    proofs: reportProofs(context),
    efficacy: assessEfficacy(context),
    impact: await planImpact(context),
    ...more,
  }
  return buildApiMap(context, parts)
}

const riskFile = (save: Space['save'], operations: object[]) => ({
  operations: save('qa/operacoes.json', { schema: 1, operations }),
})

const entry = (extra: object = {}) => ({
  id: 'cancelar',
  method: 'POST',
  risk: 'high',
  traits: ['writes', 'concurrent'],
  rules: [{ code: 'RES-01', revision: '3' }],
  ...extra,
})

const kinds = (map: ApiMap) => map.gaps.map(({ kind }) => kind)

function section(html: string, id: string) {
  const start = html.indexOf(`<section id="${id}"`)
  assert.ok(start >= 0, id)
  return html.slice(start, html.indexOf('</section>', start))
}

test('queues failing, doubtful and absent proofs with the next step', async (t) => {
  const table: [object, ReturnType<typeof match>, GapKind][] = [
    [requirement(), mismatch(), 'failing'],
    [requirement({ expected: 'paga' }), match(), 'doubtful'],
    [requirement({ case: 'OUTRO' }), match(), 'missing-proof'],
  ]
  for (const [item, reading, expected] of table) {
    const map = await mapOf(t, ({ save, saveRun }) => {
      save('suite/docs/requisitos.json', requirements([item]))
      const run = capture([{ readings: [reading] }])
      return { evidence: [saveRun('r', run)], current: 'r' }
    })
    assert.ok(kinds(map).includes(expected), expected)
    assert.ok(map.gaps.every(({ next, detail }) => next && detail))
  }
})

test('reports a requirement whose case the inventory does not have', async (t) => {
  const map = await mapOf(t, ({ save }) => {
    save('suite/docs/requisitos.json', requirements([requirement({ case: 'OUTRO' })]))
    return {}
  })
  assert.ok(kinds(map).includes('missing-case'))
  assert.equal(map.summary.requirementsWithoutCase, 1)
  assert.deepEqual(map.operations[0]?.links.missingFromInventory, ['RES-01-A'])
  assert.match(renderApiMap(map), /caso ausente no inventário: RES-01-A/u)
})

test('counts linked cases and cases that no requirement here names', async (t) => {
  const map = await mapOf(t, ({ save }) => {
    const cases = [CASE, 'RES-01-CRIACAO'].map((id) => ({ id, spec: SPEC }))
    save('suite/docs/regras.json', catalog([rule({ cases })]))
    return {}
  })
  const links = map.operations[0]?.links
  assert.equal(links?.linked, 1)
  assert.deepEqual(links?.withoutRequirement, ['RES-01-CRIACAO'])
  assert.match(renderApiMap(map), /1 caso ligado · 1 sem requisito/u)
})

test('marks operations without a plan and not assessed cells', async (t) => {
  const map = await mapOf(t, ({ save }) => riskFile(save, [entry({ id: 'isolada', rules: [] })]))
  assert.equal(map.summary.operationsWithoutPlan, 1)
  assert.ok(map.summary.notAssessedCells > 0)
  const found = map.gaps.find(({ kind }) => kind === 'no-plan')
  assert.match(found?.detail ?? '', /família\(s\) não avaliada\(s\)/u)
  assert.equal(found?.basis, 'proposed')
  assert.equal(found?.level, 'medium')
})

test('orders by declared risk, else proposed, with pending after high', async (t) => {
  const map = await mapOf(t, ({ save }) => {
    const operations = [
      { id: 'cancelar', endpoint: OPERATION, clients: [] },
      { id: 'ler', endpoint: 'GET /leituras', clients: [] },
      { id: 'opcoes', endpoint: 'OPTIONS /opcoes', clients: [] },
      { id: 'apagar', endpoint: 'DELETE /coisas', clients: [] },
    ]
    save('suite/docs/requisitos.json', requirements([requirement()], { operations }))
    return riskFile(save, [entry({ risk: 'low' })])
  })
  const order = [...new Set(map.gaps.map(({ operation }) => operation))]
  assert.deepEqual(order, ['DELETE /coisas', 'OPTIONS /opcoes', 'GET /leituras', OPERATION])
  const first = map.gaps.find(({ operation }) => operation === 'DELETE /coisas')
  assert.deepEqual([first?.level, first?.basis], ['high', 'proposed'])
  const pending = map.gaps.find(({ operation }) => operation === 'OPTIONS /opcoes')
  assert.deepEqual([pending?.level, pending?.basis], [null, 'pending'])
})

test('lists a mandatory family without proof and says which', async (t) => {
  const map = await mapOf(t, ({ save }) => riskFile(save, [entry()]))
  const found = map.gaps.find(({ kind }) => kind === 'family-gap')
  assert.match(found?.detail ?? '', /Concorrência/u)
  assert.deepEqual([found?.level, found?.basis], ['high', 'declared'])
})

test('says "proposto" in words and keeps the declared risk apart', async (t) => {
  const divergent = await mapOf(t, ({ save }) => riskFile(save, [entry({ risk: 'low' })]))
  assert.equal(divergent.operations[0]?.risk, 'low')
  assert.equal(divergent.operations[0]?.classification.status, 'divergent')
  assert.match(renderApiMap(divergent), /risco baixo declarado; alto proposto/u)
  const proposed = await mapOf(t)
  assert.equal(proposed.operations[0]?.risk, null)
  const html = renderApiMap(proposed)
  assert.match(section(html, 'operacoes'), /risco médio \(proposto\)/u)
  assert.match(section(html, 'matriz'), /risco médio \(proposto\)/u)
})

test('shows "não informado" when a round summary is absent, never zero', async (t) => {
  const html = renderApiMap(await mapOf(t))
  const rounds = section(html, 'rodadas')
  assert.equal(rounds.match(/não informado/gu)?.length, 2)
  assert.doesNotMatch(rounds, /0 comparações|0 itens/u)
})

test('shows supplied summaries and says when there is no reference', async (t) => {
  const comparisons = {
    comparisons: 7,
    withoutRequirement: 2,
    reduced: null,
    coverage: 'partial' as const,
  }
  const tasks = {
    items: 1,
    bytes: { smallest: 10, largest: 20 },
    itemsWithOmissions: 0,
    redundancyCandidates: 3,
  }
  const map = await mapOf(t, undefined, { comparisons, tasks })
  const rounds = section(renderApiMap(map), 'rodadas')
  assert.match(
    rounds,
    /7 comparações no inventário · 2 sem requisito · sem referência · cobertura parcial/u,
  )
  assert.match(rounds, /1 item · fichas de 10 a 20 bytes/u)
  assert.deepEqual(map.rounds.comparisons, comparisons)
  const empty = await mapOf(t, undefined, {
    comparisons: { ...comparisons, reduced: 0, coverage: 'not-executed' },
    tasks: { ...tasks, items: 0, bytes: null },
  })
  const other = section(renderApiMap(empty), 'rodadas')
  assert.match(other, /0 com menos confirmações/u)
  assert.match(other, /nenhuma ficha na fila/u)
})

test('counts broken critical proofs in the round status', async (t) => {
  const against = (before: object) =>
    mapOf(t, ({ save }) => {
      save('suite/docs/requisitos.json', requirements([requirement(before)]))
      const items = [requirement({ ...before, expected: 'ativa' })]
      const old = save('qa/requisitos-antes.json', requirements(items))
      return { baseline: { evidence: 'atual', requirements: old } }
    })
  const status = async (map: Promise<ApiMap>) => section(renderApiMap(await map), 'rodadas')
  assert.match(await status(against({ critical: true })), /1 de 1 com mudança sem aprovação/u)
  assert.match(await status(against({})), /nenhuma marcada na referência/u)
})

test('shows criticality and labels the new codes', async (t) => {
  const map = await mapOf(t, ({ save }) => {
    save('suite/docs/requisitos.json', requirements([requirement({ critical: true })]))
    return {}
  })
  const html = renderApiMap(map)
  assert.match(html, /crítica/u)
  assert.match(html, /Criticidade/u)
  assert.equal(label('type', 'entity'), 'identidade da entidade')
  assert.match(label('reason', 'entity-inconsistent'), /inconsistente/u)
})

test('folds the operations beyond the first ten and stays deterministic', async (t) => {
  const prepare = ({ save }: Space) => {
    const operations = Array.from({ length: 12 }, (_, index) => ({
      id: 'op' + index,
      endpoint: 'DELETE /r' + index,
      clients: [],
    }))
    save('suite/docs/requisitos.json', requirements([], { operations }))
    return {}
  }
  const map = await mapOf(t, prepare)
  assert.match(renderApiMap(map), /Mais operações \(2\)/u)
  assert.equal(serializeApiMap(map), serializeApiMap(await mapOf(t, prepare)))
})

test('says that the queue is empty when nothing is open', async (t) => {
  const map = await mapOf(t)
  map.gaps = []
  assert.match(renderApiMap(map), /Nenhuma lacuna na fila/u)
})

test('escapes and redacts the gap queue and writes no expected value', async (t) => {
  const hostile = '<img src=x>'
  const map = await mapOf(t, ({ save }) => {
    const operations = [{ id: hostile, endpoint: 'GET /a<b>', clients: [] }]
    const condition = 'password=hunter2'
    const items = [requirement({ operation: hostile, expected: 'SENT-ESP', condition })]
    save('suite/docs/requisitos.json', requirements(items, { operations }))
    return {}
  })
  const html = renderApiMap(map)
  assert.doesNotMatch(html + serializeApiMap(map), /SENT-ESP|hunter2/u)
  assert.doesNotMatch(html, /<img|<b>\//u)
})
