import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'

import { readCodeHints } from '../../src/modules/automation/api/hints/index.js'
import { reportProofs } from '../../src/modules/automation/maintenance/compare/index.js'
import { assessEfficacy } from '../../src/modules/automation/maintenance/efficacy/index.js'
import { planImpact } from '../../src/modules/automation/maintenance/impact/index.js'
import { buildApiMap, serializeApiMap } from '../../src/modules/automation/maintenance/map/build.js'
import { label, symbol } from '../../src/modules/automation/maintenance/map/labels.js'
import type { Discovery, MapParts } from '../../src/modules/automation/maintenance/map/model.js'
import { indexParts, requirementNode } from '../../src/modules/automation/maintenance/map/nodes.js'
import { renderApiMap } from '../../src/modules/automation/maintenance/map/render.js'
import { renderNow } from '../../src/modules/automation/maintenance/map/render-now.js'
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
  workspace,
} from '../support/maintenance-fixtures.js'

async function partsOf(
  context: Awaited<ReturnType<typeof loadMaintenance>>,
  discovery: Discovery | null = null,
): Promise<MapParts> {
  return {
    discovery,
    proofs: reportProofs(context),
    efficacy: assessEfficacy(context),
    impact: await planImpact(context),
  }
}

async function mapOf(
  t: TestContext,
  prepare: (space: ReturnType<typeof workspace>) => object = () => ({}),
  discovery: Discovery | null = null,
) {
  const space = workspace(t)
  const extra = prepare(space)
  const context = await loadMaintenance(space.root, space.request(extra))
  const parts = await partsOf(context, discovery)
  return { context, parts, map: buildApiMap(context, parts) }
}

function riskOperation(extra: object = {}) {
  return {
    id: 'cancelar',
    method: 'POST',
    risk: 'high',
    traits: ['writes', 'numeric-input', 'concurrent', 'multi-tenant', 'roles', 'asynchronous'],
    rules: [{ code: 'RES-01', revision: '3' }],
    ...extra,
  }
}

function withRisk(operations: object[], items: object[] = [requirement()]) {
  return ({ save }: ReturnType<typeof workspace>) => {
    save('suite/docs/requisitos.json', requirements(items))
    return { operations: save('qa/operacoes.json', { schema: 1, operations }) }
  }
}

const cellsOf = (map: ReturnType<typeof buildApiMap>) =>
  Object.fromEntries(
    map.operations.flatMap((item) => item.families.map((cell) => [cell.family, cell])),
  )

test('keeps a declaration, an exemption and a gap apart from a proof', async (t) => {
  const operation = riskOperation({
    covered: [{ family: 'concurrency', cases: [CASE] }],
    notApplicable: [
      { family: 'isolation', reason: 'Um único dono' },
      { family: 'properties', reason: 'Sem invariante' },
    ],
    traits: ['writes', 'concurrent', 'multi-tenant', 'numeric-input', 'asynchronous'],
    risk: 'medium',
    uncertainties: ['Qual o limite?'],
  })
  const { map } = await mapOf(t, withRisk([operation]))
  const cells = cellsOf(map)
  assert.equal(cells.persistence?.status, 'proven')
  assert.equal(cells.concurrency?.status, 'declared')
  assert.equal(cells.isolation?.status, 'gap')
  assert.equal(cells.isolation?.contested, true)
  assert.equal(cells.isolation?.reason, 'Um único dono')
  assert.equal(cells.properties?.status, 'not-applicable')
  assert.equal(cells.async?.status, 'gap')
  assert.equal(map.summary.familyGaps, map.operations[0]?.families.filter(isGap).length)
  const actions = renderNow(map)
  assert.match(actions, /Lacunas na matriz de testes/)
  assert.ok(actions.includes('href="#matriz"'))
  assert.ok(actions.includes('#' + map.operations[0]?.anchor))
  assert.ok(map.operations[0]?.pendencies.some(({ code }) => code === 'question'))
})

const isGap = ({ status }: { status: string }) => status === 'gap'

test('lets the worst mandatory proof speak for a family', async (t) => {
  const table: [string, object[], string][] = [
    ['failed wins', [requirement({ id: 'A' }), requirement({ id: 'B' })], 'failed'],
    ['unrun case', [requirement({ case: 'OUTRO' })], 'gap'],
    ['doubt', [requirement({ expected: 'paga' })], 'doubtful'],
    ['optional only', [requirement({ mandatory: false })], 'proven'],
  ]
  for (const [name, items, expected] of table) {
    const { map } = await mapOf(t, (space) => ({
      ...withRisk([riskOperation()], items)(space),
      evidence: [
        space.saveRun(
          'propria',
          capture([{ readings: [name === 'failed wins' ? mismatch() : match()] }]),
        ),
      ],
      current: 'propria',
    }))
    assert.equal(cellsOf(map).persistence?.status, expected, name)
  }
})

test('marks families of an operation without risk entry as not assessed', async (t) => {
  const items = [requirement(), requirement({ id: 'B', operation: 'outra', target: 'outra' })]
  const { map } = await mapOf(t, ({ save }) => {
    save('suite/docs/requisitos.json', requirements(items))
    const other = riskOperation({ id: 'isolada', traits: ['multi-tenant'], rules: [] })
    return { operations: save('qa/operacoes.json', { schema: 1, operations: [other] }) }
  })
  const linked = map.operations.find((item) => item.endpoint === OPERATION)
  assert.ok(linked?.families.some((cell) => cell.status === 'not-assessed'))
  const alone = map.operations.find((item) => item.endpoint === null)
  assert.deepEqual(alone?.ids, ['isolada'])
  assert.ok(alone?.pendencies.some(({ code }) => code === 'no-endpoint'))
  assert.equal(map.semOperacao.requirements[0]?.requirement.id, 'B')
  assert.equal(map.summary.requirements, 2)
  assert.equal(map.summary.requirementsWithoutOperation, 1)
  assert.equal(
    Object.values(map.summary.proofs).reduce((total, count) => total + count, 0),
    2,
  )
})

test('shows the highest risk declared for one endpoint', async (t) => {
  const { map } = await mapOf(t, ({ save }) => {
    const operations = [
      { id: 'cancelar', endpoint: OPERATION, clients: [] },
      { id: 'cancelar-lote', endpoint: OPERATION, clients: [] },
    ]
    save('suite/docs/requisitos.json', requirements([requirement()], { operations }))
    const risks = [
      riskOperation({ risk: 'low' }),
      riskOperation({ id: 'cancelar-lote', risk: 'medium' }),
    ]
    return { operations: save('qa/operacoes.json', { schema: 1, operations: risks }) }
  })
  assert.equal(map.operations.length, 1)
  assert.equal(map.operations[0]?.risk, 'medium')
})

function discovery(): Discovery {
  const criterion = (authority: 'approved' | 'stale', revision: string) => ({
    criterion: 'RES-01',
    revision,
    expected: 'SENTINELA-CRITERIO',
    source: 'Manual',
    authority,
    module: 'Reservas',
    risk: 'high' as const,
    execution: 'passed' as const,
    covered: true,
    action: 'check-equivalence' as const,
    bindings: ['B-1'],
  })
  const source = {
    kind: 'api-operation' as const,
    sourceId: 'contrato',
    method: 'POST',
    path: '/reservas/{reservaId}/cancelar',
    pointer: '#/paths/x',
    constraints: null,
  }
  return {
    schemaVersion: 1,
    delivery: {
      organization: 'lab',
      product: 'reservas',
      version: '1',
      environment: 'local',
      profile: 'api',
      components: { api: '1' },
    },
    sources: [
      {
        id: 'contrato',
        kind: 'openapi',
        path: 'qa/openapi.json',
        contentSha256: 'x',
        status: 'enumerated',
        itemCount: 1,
        notes: [],
      },
    ],
    unavailable: ['fonte-b'],
    limitations: ['Inventário estático'],
    inventoryScope: { partial: 0, unavailable: 1 },
    catalogReview: null,
    operations: [
      {
        operation: 'GET /reservas',
        sources: [{ ...source, method: 'GET', path: '/reservas' }],
        criteria: [],
        possibleAliases: [],
        needsRuleDiscovery: true,
        missingFromInventory: false,
      },
      {
        operation: 'POST /reservas/{reservaId}/cancelar',
        sources: [source],
        criteria: [criterion('approved', '3')],
        possibleAliases: ['POST /reservas/:id/cancelar'],
        needsRuleDiscovery: false,
        missingFromInventory: false,
      },
    ],
    unassigned: [],
    codeHints: readCodeHints([]),
    context: [],
  }
}

test('joins the inventory by endpoint and copies the official data as received', async (t) => {
  const { map } = await mapOf(t, undefined, discovery())
  assert.equal(map.operations.length, 2)
  const [list, cancel] = map.operations
  assert.equal(list?.endpoint, 'GET /reservas')
  assert.equal(list?.rules.length, 0)
  assert.equal(map.summary.operationsWithoutRule, 1)
  assert.equal(map.summary.operationsInInventory, 2)
  assert.deepEqual(cancel?.sources, [
    { id: 'contrato', path: 'qa/openapi.json', pointer: '#/paths/x', line: null },
  ])
  assert.deepEqual(cancel?.official, [
    {
      criterion: 'RES-01',
      revision: '3',
      authority: 'approved',
      covered: true,
      execution: 'passed',
    },
  ])
  const node = cancel?.rules[0]?.cases[0]?.steps[0]?.requirements[0]
  assert.equal(node?.approval, 'approved')
  assert.equal(node?.testReview, 'reviewed-in-map')
  assert.equal(node?.attempts[0]?.phases.length, 4)
  assert.doesNotMatch(JSON.stringify(map), /SENTINELA/u)
})

test('never shows a green test as approved and lists rules without operation', async (t) => {
  const { map } = await mapOf(t, ({ save }) => {
    save('suite/docs/regras.json', catalog([rule(), rule({ code: 'RES-02', name: 'semUso' })]))
    return {}
  })
  const node = map.operations[0]?.rules[0]?.cases[0]?.steps[0]?.requirements[0]
  assert.equal(node?.proof.state, 'proven')
  assert.equal(node?.approval, null)
  assert.equal(node?.testReview, null)
  assert.deepEqual(
    map.semOperacao.rules.map(({ code }) => code),
    ['RES-02'],
  )
  assert.equal(map.summary.rulesWithoutOperation, 1)
  const html = renderApiMap(map)
  assert.match(html, /Aprovação da regra<\/dt><dd>não informada/u)
  assert.match(html, /Regras sem operação \(1\)/u)
})

test('never writes values and neutralizes hostile labels', async (t) => {
  const hostile = '<script>alert("x")</script>'
  const entity = { alias: 'reserva', field: 'id', actual: 'SENT-ENT', expected: 'SENT-ENT' }
  const reading = {
    ...match({ expected: 'SENT-ESP', entity }),
    actual: 'SENT-ESP',
  }
  const { context, parts } = await mapOf(t, ({ save, saveRun }) => {
    const rules = [
      rule({
        description: hostile + ' password=hunter2',
        name: 'nome',
        source: { title: hostile, revision: '3' },
        expected: [{ key: 'status', value: 'SENT-CAT' }],
        pending: hostile,
      }),
    ]
    save('suite/docs/regras.json', catalog(rules))
    const item = requirement({ expected: 'SENT-ESP', condition: hostile, protects: hostile })
    save('suite/docs/requisitos.json', requirements([item]))
    return {
      evidence: [saveRun('propria', capture([{ readings: [reading] }]))],
      current: 'propria',
    }
  })
  const [first] = context.catalog.rules
  assert.ok(first)
  first.gap = 'bidi \u202e fim'
  const map = buildApiMap(context, parts)
  assert.equal(map.summary.proofs.proven, 1)
  const html = renderApiMap(map)
  const json = serializeApiMap(map)
  assert.doesNotMatch(html + json, /SENT-|hunter2|\u202e/u)
  assert.doesNotMatch(html, /<script|\u202e/u)
  assert.match(html, /&lt;script&gt;alert\(&quot;x&quot;\)/u)
})

test('shows comparison, history, queue, efficacy and transitions of a richer request', async (t) => {
  const transition = {
    id: 'T-1',
    rule: 'RES-01',
    revision: '3',
    case: CASE,
    target: 'reserva',
    field: 'status',
    entity: 'reserva',
    sequence: ['paga', 'cancelada'],
  }
  const { map } = await mapOf(t, ({ save, saveRun }) => {
    const items = [requirement({ protects: 'Vaga não volta' })]
    save('suite/docs/requisitos.json', requirements(items, { transitions: [transition] }))
    const good = capture([{ readings: [match()] }])
    const bad = capture([{ readings: [mismatch()] }], { delivery: 'v0' })
    return {
      evidence: [saveRun('atual', good), saveRun('antes', bad)],
      history: ['antes', 'atual'],
      trials: [{ requirement: 'RES-01-A', correct: 'atual', defective: 'antes' }],
      baseline: {
        evidence: 'antes',
        requirements: save('qa/antes-requisitos.json', requirements()),
      },
      changedFiles: ['src/clientes/reservas/cancelar.ts'],
    }
  })
  assert.ok(map.comparison)
  assert.ok(map.queue.length)
  assert.deepEqual(map.operations[0]?.queue, [1])
  const html = renderApiMap(map)
  for (const text of [
    'Mudanças de prova',
    'Vaga não volta',
    'Ordem de estados T-1',
    'controle não informado',
    'Retestar já',
  ])
    assert.ok(html.includes(text), text)
})

test('explains empty states and stays deterministic', async (t) => {
  const { context, parts, map } = await mapOf(t, ({ save }) => {
    save('suite/docs/requisitos.json', requirements([], { operations: [] }))
    return { current: undefined, evidence: [] }
  })
  assert.deepEqual(map, buildApiMap(context, parts))
  assert.equal(renderApiMap(map), renderApiMap(buildApiMap(context, parts)))
  assert.equal(map.delivery.evidence, null)
  const html = renderApiMap(map)
  assert.match(html, /Nenhuma operação encontrada/u)
  assert.match(html, /Regras sem operação \(1\)/u)
  assert.match(html, /não há famílias para cruzar/u)
  assert.match(html, /Nenhuma execução atual informada/u)
  assert.match(html, /default-src 'none'/u)
  assert.doesNotMatch(html, /https?:\/\/|<script|@import|url\(/u)
})

test('falls back to the code when a label is unknown', () => {
  assert.equal(label('proof', 'proven'), 'Provado')
  assert.equal(label('reason', 'novo-codigo'), 'novo-codigo')
  assert.equal(label('reason', 'toString'), 'toString')
  assert.equal(symbol('status', 'blocked'), '✖')
  assert.equal(symbol('status', 'novo'), '•')
})

test('contradictory trials prevent an optimistic requirement card regardless of trial order', async (t) => {
  const { context, parts } = await mapOf(t)
  const item = context.requirements.requirements[0]!
  const base = {
    requirement: item.id,
    rule: item.rule,
    evidence: { correct: 'a', defective: 'b', control: 'c' },
    falsePositiveControl: 'passed' as const,
    reason: 'confirmed',
    state: 'demonstrated' as const,
  }
  const contradiction = { ...base, state: 'false-positive' as const, reason: 'control-failed' }
  for (const trials of [
    [base, contradiction],
    [contradiction, base],
  ]) {
    const index = indexParts(context, { ...parts, efficacy: { ...parts.efficacy, trials } })
    assert.equal(requirementNode(index, item).efficacy?.state, 'false-positive')
  }
})

test('lists the declared gap only for the rule that has one', async (t) => {
  const gapsOf = async (extra: object) => {
    const { map } = await mapOf(t, ({ save }) => {
      save('suite/docs/regras.json', catalog([rule(extra)]))
      return {}
    })
    const notes = map.operations[0]?.pendencies.filter(({ code }) => code === 'rule-gap')
    return notes?.map(({ detail }) => detail)
  }
  assert.deepEqual(await gapsOf({ gap: 'Falta o caso de limite' }), [
    'RES-01: Falta o caso de limite',
  ])
  assert.deepEqual(await gapsOf({}), [])
})
