import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'

import { parseAccessMatrix, planAccess } from '../../src/modules/automation/access/index.js'
import { reportProofs } from '../../src/modules/automation/maintenance/compare/index.js'
import { parseCoverage } from '../../src/modules/automation/maintenance/coverage/input.js'
import { assessEfficacy } from '../../src/modules/automation/maintenance/efficacy/index.js'
import { planImpact } from '../../src/modules/automation/maintenance/impact/index.js'
import { buildApiMap, serializeApiMap } from '../../src/modules/automation/maintenance/map/build.js'
import { renderApiMap } from '../../src/modules/automation/maintenance/map/render.js'
import { loadMaintenance } from '../../src/modules/automation/maintenance/request.js'
import {
  parseFieldPlan,
  planCandidates,
} from '../../src/modules/automation/risk/candidates/index.js'
import {
  capture,
  match,
  mismatch,
  OPERATION,
  requirement,
  requirements,
  workspace,
} from '../support/maintenance-fixtures.js'

const HASH = 'a'.repeat(64)

const fieldPlan = (extra: object = {}) => ({
  schema: 1,
  operations: [
    {
      id: 'cancelar',
      endpoint: OPERATION,
      persistence: { persists: true, proof: 'GET /reservas/{id}' },
      fields: [
        {
          location: 'body',
          name: 'motivo',
          type: 'string',
          required: true,
          nullable: false,
          constraints: { enum: ['SENTINELA-A', 'SENTINELA-B'] },
          sources: [{ origin: 'contract', source: 'openapi.json' }],
        },
      ],
      ...extra,
    },
  ],
})

const accessDecision = (extra: object = {}) => ({
  operation: 'cancelar',
  profile: 'cliente',
  ownership: 'other',
  session: 'valid',
  decision: 'deny',
  rule: 'RES-01',
  revision: '3',
  source: 'Contrato de reservas',
  approval: { status: 'approved', approvedBy: 'DEC-1' },
  expected: { status: 409, observable: 'A reserva não muda.' },
  ...extra,
})

const matrix = (decisions: object[] = [accessDecision()]) => ({
  schema: 1,
  revision: '1',
  operations: [
    {
      id: 'cancelar',
      endpoint: OPERATION,
      effect: 'write',
      credentials: 'header',
      csrf: 'no',
      ownerships: ['other'],
    },
  ],
  profiles: [{ id: 'cliente' }],
  sessions: ['valid'],
  decisions,
})

type Item = { id: string; definition: string }

function candidate(suffix: string): Item {
  const found = planCandidates(parseFieldPlan(fieldPlan())).candidates.find(({ id }) =>
    id.endsWith(suffix),
  )
  assert.ok(found, suffix)
  return found
}

const fieldLink = ({ id, definition }: Item, name = 'RES-01-A', extra: object = {}) => ({
  kind: 'field',
  id,
  definition,
  requirement: name,
  ...extra,
})

interface Setup {
  links?: object[]
  fields?: object | null
  access?: object | null
  items?: object[]
  readings?: Parameters<typeof capture>[0][number]['readings']
}

async function mapOf(t: TestContext, setup: Setup) {
  const { links = [], fields = fieldPlan(), access = null, items, readings = [match()] } = setup
  const space = workspace(t)
  if (items) space.save('suite/docs/requisitos.json', requirements(items))
  const coverage = space.save('qa/cobertura.json', {
    schema: 1,
    ...(fields && { fields: space.save('qa/campos.json', fields) }),
    ...(access && { access: space.save('qa/acesso.json', access) }),
    links,
  })
  const evidence = [space.saveRun('propria', capture([{ readings }]))]
  const path = space.request({ coverage, evidence, current: 'propria' })
  const context = await loadMaintenance(space.root, path)
  return buildApiMap(context, {
    discovery: null,
    proofs: reportProofs(context),
    efficacy: assessEfficacy(context),
    impact: await planImpact(context),
  })
}

type ApiMap = Awaited<ReturnType<typeof mapOf>>

function itemOf(map: ApiMap, id: string) {
  const found = map.coverage?.items.find((item) => item.id === id)
  assert.ok(found, id)
  return found
}

test('credits a field only through a current link to a proven requirement', async (t) => {
  const omission = candidate('omission.absent')
  const map = await mapOf(t, { links: [fieldLink(omission)] })
  const item = itemOf(map, omission.id)
  assert.equal(item.state, 'proven')
  assert.deepEqual(item.proofs[0]?.attempts, [
    { run: 'run-1', repeat: 0, retry: 0, state: 'proven' },
  ])
  assert.equal(item.proofs[0]?.comparison, 'persistence · reserva.status')
  assert.equal(map.coverage?.counts.fields?.proven, 1)
  assert.equal(map.coverage?.counts.access, null)
  assert.ok((map.coverage?.counts.fields?.unlinked ?? 0) > 0)
  assert.equal(map.status, 'review')
})

test('keeps failing, unexecuted and doubtful proofs apart from a proven one', async (t) => {
  const omission = candidate('omission.absent')
  const links = [fieldLink(omission)]
  const table: [Setup, string][] = [
    [{ links, readings: [mismatch()] }, 'failed'],
    [{ links, items: [requirement({ case: 'OUTRO' })] }, 'unproven'],
    [{ links, items: [requirement({ expected: 'paga' })] }, 'doubtful'],
  ]
  for (const [setup, expected] of table)
    assert.equal(itemOf(await mapOf(t, setup), omission.id).state, expected)
})

test('refuses credit for stale, foreign, unknown and shared links', async (t) => {
  const omission = candidate('omission.absent')
  const other = candidate('null.explicit')
  const table: [string, object[], string][] = [
    ['old definition', [fieldLink({ ...omission, definition: HASH })], 'stale'],
    ['unknown requirement', [fieldLink(omission, 'NAO-EXISTE')], 'mismatch'],
    ['shared requirement', [fieldLink(omission), fieldLink(other)], 'ambiguous'],
  ]
  for (const [name, links, expected] of table)
    assert.equal(itemOf(await mapOf(t, { links }), omission.id).state, expected, name)
  const foreign = fieldPlan({ endpoint: 'POST /outra' })
  const item = planCandidates(parseFieldPlan(foreign)).candidates.find(
    ({ id }) => id === omission.id,
  )
  assert.ok(item)
  const map = await mapOf(t, { fields: foreign, links: [fieldLink(item)] })
  assert.equal(itemOf(map, omission.id).state, 'mismatch')
})

test('reports a link whose item left the plan instead of dropping it', async (t) => {
  const map = await mapOf(t, { links: [fieldLink({ id: 'sumiu', definition: HASH })] })
  assert.deepEqual(map.coverage?.unknownLinks, [
    { kind: 'field', id: 'sumiu', requirement: 'RES-01-A' },
  ])
  assert.match(renderApiMap(map), /Ligações com item inexistente/u)
})

test('does not let a link prove an item that the plan leaves open', async (t) => {
  const open = fieldPlan({ persistence: { persists: 'unknown' } })
  const gap = planCandidates(parseFieldPlan(open)).candidates.find(({ status }) => status === 'gap')
  assert.ok(gap)
  const map = await mapOf(t, { fields: open, links: [fieldLink(gap)] })
  assert.equal(itemOf(map, gap.id).state, 'undecided')
})

const accessItem = (value: object = matrix()) => {
  const [item] = planAccess(parseAccessMatrix(value)).cases
  assert.ok(item)
  return item
}

const accessLink = (name: string, proves: string) => ({
  kind: 'access',
  id: accessItem().id,
  definition: accessItem().definition,
  requirement: name,
  proves,
})

/** One requirement and one confirmed comparison per part of a refused write. */
const parts = [
  { id: 'R-RESPOSTA', step: 'action', stage: 'api', target: 'recusa', proves: 'decision' },
  { id: 'R-ANTES', step: 'preparation', stage: 'api', target: 'antes', proves: 'before' },
  { id: 'R-DEPOIS', step: 'readback', stage: 'persistence', target: 'depois', proves: 'after' },
  {
    id: 'R-CONTEUDO',
    step: 'action',
    stage: 'api',
    target: 'conteudo',
    proves: 'no-protected-content',
  },
] as const

const accessSetup = (skip?: string, change: object = {}, status = 409): Setup => ({
  fields: null,
  access: matrix(),
  links: parts
    .filter(({ proves }) => proves !== skip)
    .map(({ id, proves }) => accessLink(id, proves)),
  items: parts.map(({ id, step, stage, target }) =>
    requirement({
      id,
      step,
      stage,
      target,
      ...(id === 'R-RESPOSTA' && { expected: status }),
      ...(id === 'R-DEPOIS' && change),
    }),
  ),
  readings: parts.map(({ stage, target }) =>
    match({
      subject: { stage, target, field: 'status' },
      ...(target === 'recusa' && { expected: status }),
    }),
  ),
})

test('requires the state before and after a refused write', async (t) => {
  const { id } = accessItem()
  const complete = itemOf(await mapOf(t, accessSetup()), id)
  assert.equal(complete.state, 'proven')
  assert.deepEqual(complete.missing, [])
  const partial = await mapOf(t, accessSetup('after'))
  assert.equal(itemOf(partial, id).state, 'partial')
  assert.deepEqual(itemOf(partial, id).missing, ['after'])
  assert.match(renderApiMap(partial), /Falta provar: estado depois/u)
})

test('refuses a before and after pair of different entities or in the wrong step', async (t) => {
  const { id } = accessItem()
  for (const change of [{ entity: 'outra' }, { step: 'action' }])
    assert.equal(itemOf(await mapOf(t, accessSetup(undefined, change)), id).state, 'mismatch')
})

test('refuses a part that the access case does not ask for', async (t) => {
  const map = await mapOf(t, {
    ...accessSetup(),
    links: [accessLink('R-RESPOSTA', 'controlled-clock')],
  })
  assert.equal(itemOf(map, accessItem().id).state, 'mismatch')
})

test('separates a missing decision from a conflict, which blocks the map', async (t) => {
  const missing = await mapOf(t, { fields: null, access: matrix([]) })
  assert.equal(missing.coverage?.items[0]?.state, 'undecided')
  assert.notEqual(missing.status, 'blocked')
  const both = matrix([accessDecision(), accessDecision({ decision: 'allow' })])
  const conflict = await mapOf(t, { fields: null, access: both })
  assert.equal(conflict.coverage?.items[0]?.state, 'conflict')
  assert.equal(conflict.status, 'blocked')
  assert.match(renderApiMap(conflict), /Bloqueios nos planos/u)
})

test('shows planned combinations as declared and never as proven', async (t) => {
  const combinations = {
    parameters: [
      { name: 'perfil', values: ['SENTINELA-C', 'x'] },
      { name: 'origem', values: [1, 2] },
    ],
  }
  const map = await mapOf(t, { fields: fieldPlan({ combinations }) })
  assert.equal(map.coverage?.combinations[0]?.cases, 4)
  assert.equal(map.status, 'review')
  assert.match(renderApiMap(map), /cancelar: 4 casos planejados, 0 pares sem cobertura/u)
})

test('never writes test values, expected results or decision text', async (t) => {
  const map = await mapOf(t, { ...accessSetup(), fields: fieldPlan() })
  const text = renderApiMap(map) + serializeApiMap(map)
  assert.doesNotMatch(text, /SENTINELA|A reserva não muda|DEC-1/u)
})

test('says that coverage was not informed instead of showing zero', async (t) => {
  const space = workspace(t)
  const context = await loadMaintenance(space.root, space.request())
  const map = buildApiMap(context, {
    discovery: null,
    proofs: reportProofs(context),
    efficacy: assessEfficacy(context),
    impact: await planImpact(context),
  })
  assert.equal(map.coverage, null)
  assert.deepEqual(map.summary.presence, { confirmed: 0, candidate: 0, unknown: 1 })
  assert.match(renderApiMap(map), /não informada\. Isso não significa zero/u)
})

test('limits long groups on the page and points to the complete file', async (t) => {
  const field = fieldPlan().operations[0]?.fields[0]
  const fields = Array.from({ length: 80 }, (_, index) => ({ ...field, name: 'campo' + index }))
  const map = await mapOf(t, { fields: fieldPlan({ fields }) })
  assert.ok((map.coverage?.items.length ?? 0) > 200)
  assert.match(renderApiMap(map), /outros itens estão em mapa-api\.json/u)
})

test('validates the links file', () => {
  const good = { kind: 'field', id: 'a', definition: HASH, requirement: 'R' }
  const file = (links: object[], extra: object = { fields: 'qa/campos.json' }) => ({
    schema: 1,
    links,
    ...extra,
  })
  assert.equal(parseCoverage(file([good])).links.length, 1)
  const refused: [object, RegExp][] = [
    [file([good], {}), /requires fields or access/u],
    [{ ...file([good]), schema: 2 }, /schema must be 1/u],
    [file([good, good]), /repeat a requirement/u],
    [file([{ ...good, definition: 'curto' }]), /lowercase SHA-256/u],
    [file([{ ...good, proves: 'before' }]), /refused for field/u],
    [file([{ ...good, kind: 'access' }]), /required for access/u],
    [file([{ ...good, kind: 'access', proves: 'inventado' }]), /must be one of/u],
    [file([good], { fields: '../fora.json' }), /relative path/u],
  ]
  for (const [value, message] of refused) assert.throws(() => parseCoverage(value), message)
})

test('never credits a different status, property, expectation or case as a refused write', async (t) => {
  const { id } = accessItem()
  for (const setup of [
    accessSetup(undefined, {}, 200),
    accessSetup(undefined, { case: 'OUTRO' }),
    accessSetup(undefined, { field: 'another' }),
    accessSetup(undefined, { expected: 'alterada' }),
  ]) {
    assert.equal(itemOf(await mapOf(t, setup), id).state, 'mismatch')
  }
})

test('distinct requirement ids cannot reuse one comparison across field cases', async (t) => {
  const omission = candidate('omission.absent')
  const other = candidate('null.explicit')
  const map = await mapOf(t, {
    items: [requirement(), requirement({ id: 'SEGUNDO' })],
    links: [fieldLink(omission), fieldLink(other, 'SEGUNDO')],
  })
  assert.equal(itemOf(map, omission.id).state, 'ambiguous')
})
test('surfaces a pending CSRF decision in a cookie operation', async (t) => {
  const access = matrix()
  const operations = access.operations.map((op) => ({
    ...op,
    credentials: 'cookie',
    csrf: 'unknown',
  }))
  const map = await mapOf(t, { fields: null, access: { ...access, operations } })
  assert.equal(map.coverage?.accessQuestions, 1)
  assert.match(renderApiMap(map), /Dúvidas sobre proteção CSRF/u)
})

test('never credits the HTTP status of an action as proof of persistence', async (t) => {
  const entry = candidate('persistence.readback')
  const links = [fieldLink(entry)]
  const items = [requirement({ step: 'action', stage: 'api', expected: 200 })]
  const readings = [
    match({
      expected: 200,
      subject: { stage: 'api' as const, target: 'reserva', field: 'status' },
    }),
  ]
  const wrong = await mapOf(t, { links, items, readings })
  assert.equal(
    wrong.coverage?.items.find((item) => item.id === entry.id)?.proofs[0]?.state,
    'proven',
  )
  assert.equal(itemOf(wrong, entry.id).state, 'mismatch')
  assert.equal(itemOf(await mapOf(t, { links }), entry.id).state, 'proven')
})
