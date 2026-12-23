import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'

import type { Reading } from '../../src/modules/automation/api/capture/runner/api-capture-model.js'
import { reportProofs } from '../../src/modules/automation/maintenance/compare/index.js'
import { summarizeComparisons } from '../../src/modules/automation/maintenance/comparisons/index.js'
import { assessEfficacy } from '../../src/modules/automation/maintenance/efficacy/index.js'
import { planImpact } from '../../src/modules/automation/maintenance/impact/index.js'
import { buildApiMap } from '../../src/modules/automation/maintenance/map/build.js'
import type { ApiMap, MapParts } from '../../src/modules/automation/maintenance/map/model.js'
import { renderApiMap } from '../../src/modules/automation/maintenance/map/render.js'
import type { ComparisonSummary } from '../../src/modules/automation/maintenance/reports.js'
import { loadMaintenance } from '../../src/modules/automation/maintenance/request.js'
import { discoverFor } from '../../src/modules/automation/maintenance/risks/union.js'
import {
  capture,
  match,
  mismatch,
  OPERATION,
  requirement,
  requirements,
  workspace,
} from '../support/maintenance-fixtures.js'

/** One requirement per family that the risk plan makes mandatory, each with its own comparison. */
const PROOFS = [
  {
    id: 'RES-01-A',
    family: 'persistence',
    stage: 'persistence',
    field: 'status',
    step: 'readback',
  },
  { id: 'RES-01-B', family: 'contract', stage: 'api', field: 'status', step: 'action' },
  {
    id: 'RES-01-C',
    family: 'rejection-no-effect',
    stage: 'persistence',
    field: 'saldo',
    step: 'readback',
  },
] as const

type Proof = (typeof PROOFS)[number]

const subject = ({ stage, field }: Proof) => ({ stage, target: 'reserva', field })

const confirmed = (proof: Proof) => match({ subject: subject(proof) })

/** A run where every comparison matches, or where only the broken one differs, and comes last. */
function readings(broken?: Proof): Reading[] {
  const others = PROOFS.filter((proof) => proof !== broken).map(confirmed)
  return broken ? [...others, { ...mismatch(), subject: subject(broken) }] : others
}

interface Scenario {
  /** Operations that only the inventory knows: no rule, requirement or risk entry. */
  discovered?: boolean
  /** The discovered listing gets the risk entry shown in the documentation. */
  planned?: boolean
  /** A second correct comparison that no requirement declares. */
  undeclared?: boolean
  /** A baseline that expected another value of a critical requirement. */
  swapped?: boolean
}

type Space = ReturnType<typeof workspace>

function saveInventory({ save }: Space, scenario: Scenario) {
  const extra = scenario.discovered ? { '/reservas': { get: { operationId: 'listar' } } } : {}
  const cancel = { post: { operationId: 'cancelar' } }
  const paths = { '/reservas/{reservaId}/cancelar': cancel, ...extra }
  save('qa/openapi.json', { openapi: '3.0.0', paths })
  const delivery = {
    organization: 'lab',
    product: 'reservas',
    version: '1',
    environment: 'local',
    profile: 'api',
    components: { api: 'v1' },
  }
  const sources = [{ id: 'contrato', kind: 'openapi', path: 'qa/openapi.json' }]
  return save('qa/fontes.json', { schema: 1, delivery, sources })
}

function saveEvidence({ saveRun }: Space, scenario: Scenario) {
  const extra = match({ subject: { stage: 'api', target: 'reserva', field: 'total' } })
  const current = [...readings(), ...(scenario.undeclared ? [extra] : [])]
  const run = (id: string, values: Reading[], delivery: string) =>
    saveRun(id, capture([{ readings: values }], { delivery }))
  return [
    run('rodada', current, 'v1'),
    run('controle', readings(), 'v2'),
    ...PROOFS.map((proof) => run(proof.id, readings(proof), 'v0')),
  ]
}

function prepare(space: Space, scenario: Scenario) {
  const { save } = space
  const items = PROOFS.map((proof) => requirement({ ...proof, critical: scenario.swapped }))
  const listing = { id: 'listar', method: 'GET', risk: 'low', traits: [], rules: [] }
  const links = [
    { id: 'cancelar', endpoint: OPERATION, clients: [] },
    ...(scenario.planned ? [{ id: 'listar', endpoint: 'GET /reservas', clients: [] }] : []),
  ]
  save('suite/docs/requisitos.json', requirements(items, { operations: links }))
  const risk = {
    id: 'cancelar',
    method: 'POST',
    risk: 'high',
    traits: ['writes'],
    rules: [{ code: 'RES-01', revision: '3' }],
  }
  const before = items.map((item) => ({ ...item, expected: 'ativa' }))
  return {
    current: 'rodada',
    under: { delivery: 'v1', testRevision: 'suite-1' },
    inventory: saveInventory(space, scenario),
    operations: save('qa/operacoes.json', {
      schema: 1,
      operations: [risk, ...(scenario.planned ? [listing] : [])],
    }),
    evidence: saveEvidence(space, scenario),
    trials: PROOFS.map(({ id }) => ({
      requirement: id,
      correct: 'rodada',
      defective: id,
      control: 'controle',
    })),
    ...(scenario.swapped && {
      baseline: {
        evidence: 'rodada',
        requirements: save('qa/antes.json', requirements(before)),
      },
    }),
  }
}

async function mapOf(t: TestContext, scenario: Scenario = {}) {
  const space = workspace(t)
  const context = await loadMaintenance(space.root, space.request(prepare(space, scenario)))
  const parts: MapParts = {
    discovery: await discoverFor(context, []),
    proofs: reportProofs(context),
    efficacy: assessEfficacy(context),
    impact: await planImpact(context),
    comparisons: summarizeComparisons(context),
  }
  const build = (extra: Partial<MapParts> = {}) => buildApiMap(context, { ...parts, ...extra })
  return { context, parts, build, map: build() }
}

function actions(map: ApiMap) {
  const html = renderApiMap(map)
  const start = html.indexOf('<section id="agora"')
  return html.slice(start, html.indexOf('</section>', start))
}

function assertOpen(map: ApiMap, action: RegExp) {
  assert.equal(map.status, 'review')
  const hero = renderApiMap(map).split('class="hero-meta"')[1]?.split('</p>')[0]
  assert.match(hero ?? '', /Precisa de revisão/u)
  assert.match(actions(map), action)
  assert.doesNotMatch(actions(map), /class="empty"/u)
}

test('is complete only with proofs, plan, efficacy, impact and comparisons settled', async (t) => {
  const { parts, map } = await mapOf(t)
  assert.equal(parts.proofs.status, 'complete')
  assert.equal(parts.efficacy.status, 'complete')
  assert.equal(parts.impact.status, 'no-impact')
  assert.equal(parts.proofs.evidence?.freshness, 'current')
  assert.deepEqual(parts.comparisons, {
    comparisons: 3,
    withoutRequirement: 0,
    reduced: null,
    coverage: 'complete',
  })
  assert.deepEqual(map.findings, [])
  assert.deepEqual(map.gaps, [])
  assert.equal(map.status, 'complete')
  assert.match(actions(map), /class="empty"/u)
})

test('asks for review when a discovered operation has no rule or risk plan', async (t) => {
  const { map } = await mapOf(t, { discovered: true })
  assert.equal(map.status, 'review')
  const kinds = map.gaps.map(({ kind }) => kind)
  assert.ok(kinds.includes('no-rule'))
  assert.ok(kinds.includes('no-plan'))
  assertOpen(map, /Lacunas de regra, plano e caso/u)
  assert.match(actions(map), /Sem regra[^<]*Sem plano de risco/u)
})

test('closes only the plan gap with a risk entry, and contract stays mandatory', async (t) => {
  const { map } = await mapOf(t, { discovered: true, planned: true })
  const open = map.gaps.filter(({ operation }) => operation === 'GET /reservas')
  assert.deepEqual(
    open.map(({ kind }) => kind),
    ['no-rule', 'no-requirement', 'family-gap'],
  )
  assert.equal(map.status, 'review')
})

test('asks for review for a real comparison that no requirement declares', async (t) => {
  const { parts, map } = await mapOf(t, { undeclared: true })
  assert.equal(parts.comparisons?.withoutRequirement, 1)
  assert.deepEqual(map.gaps, [])
  assertOpen(map, /1 comparação sem requisito/u)
})

test('judges each condition of the comparison summary on its own', async (t) => {
  const { parts, build } = await mapOf(t)
  const summary = parts.comparisons
  assert.ok(summary)
  const table: [Partial<ComparisonSummary>, RegExp][] = [
    [{ coverage: 'partial' }, /Cobertura das comparações: parcial/u],
    [{ coverage: 'not-executed' }, /Cobertura das comparações: não executada/u],
    [{ reduced: 1 }, /1 comparação com menos confirmações/u],
    [{ withoutRequirement: 2 }, /2 comparações sem requisito/u],
  ]
  for (const [change, action] of table)
    assertOpen(build({ comparisons: { ...summary, ...change } }), action)
  for (const reduced of [null, 0])
    assert.equal(build({ comparisons: { ...summary, reduced } }).status, 'complete')
})

test('does not read an absent comparison summary as zero', async (t) => {
  const { context, parts } = await mapOf(t)
  const uninformed = { ...parts }
  delete uninformed.comparisons
  const map = buildApiMap(context, uninformed)
  assert.equal(map.rounds.comparisons, null)
  assertOpen(map, /Resumo das comparações não informado/u)
})

test('keeps a blocker above gaps and open comparisons', async (t) => {
  const { map } = await mapOf(t, { swapped: true, discovered: true, undeclared: true })
  assert.ok(map.gaps.length)
  assert.equal(map.status, 'blocked')
})
