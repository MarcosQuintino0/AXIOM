import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'

import { reportProofs } from '../../src/modules/automation/maintenance/compare/index.js'
import { assessEfficacy } from '../../src/modules/automation/maintenance/efficacy/index.js'
import { planImpact } from '../../src/modules/automation/maintenance/impact/index.js'
import { buildApiMap } from '../../src/modules/automation/maintenance/map/build.js'
import type { ApiMap, OperationNode } from '../../src/modules/automation/maintenance/map/model.js'
import { renderApiMap } from '../../src/modules/automation/maintenance/map/render.js'
import { loadMaintenance } from '../../src/modules/automation/maintenance/request.js'
import {
  capture,
  CASE,
  catalog,
  CLIENT,
  match,
  OPERATION,
  requirement,
  requirements,
  rule,
  SPEC,
  workspace,
} from '../support/maintenance-fixtures.js'

const OTHER_CASE = 'RES-01-CRIACAO'
const OTHER_OPERATION = 'GET /vagas'
type Space = ReturnType<typeof workspace>

async function mapOf(t: TestContext, prepare: (space: Space) => object = () => ({})) {
  const space = workspace(t)
  const extra = prepare(space)
  const context = await loadMaintenance(space.root, space.request(extra))
  return buildApiMap(context, {
    discovery: null,
    proofs: reportProofs(context),
    efficacy: assessEfficacy(context),
    impact: await planImpact(context),
  })
}

/** Two operations share one rule; each one proves its own case. A second rule has no operation. */
function shared({ save, saveRun }: Space) {
  const cases = [CASE, OTHER_CASE].map((id) => ({ id, spec: SPEC }))
  const unused = rule({ code: 'RES-02', name: 'semUso' })
  save('suite/docs/regras.json', catalog([rule({ cases }), unused]))
  const items = [
    requirement({ condition: 'condicao-cancelar' }),
    requirement({
      id: 'RES-01-B',
      operation: 'listar',
      case: OTHER_CASE,
      condition: 'condicao-listar',
    }),
  ]
  const operations = [
    { id: 'cancelar', endpoint: OPERATION, clients: [CLIENT] },
    { id: 'listar', endpoint: OTHER_OPERATION, clients: [CLIENT] },
  ]
  save('suite/docs/requisitos.json', requirements(items, { operations }))
  const run = capture([{ readings: [match()] }, { caseId: OTHER_CASE, readings: [match()] }])
  return { evidence: [saveRun('dois', run)], current: 'dois' }
}

function sectionOf(html: string, id: string) {
  const start = html.search(new RegExp(`<section[^>]*\\sid="${id}"`, 'u'))
  assert.ok(start >= 0, 'section ' + id)
  const rest = html.slice(start + 1)
  const end = rest.search(/<section[\s>]|<\/main>/u)
  return html.slice(start, end < 0 ? html.length : start + 1 + end)
}

const operationsOf = (html: string) =>
  sectionOf(html, 'operacoes')
    .split(/(?=<details class="operation[ "])/u)
    .slice(1)

function operationOf(html: string, path: string) {
  const found = operationsOf(html).find((block) => summaryOf(block).includes(path))
  assert.ok(found, 'operation ' + path)
  return found
}

const summaryOf = (block: string) => /<summary[^>]*>([\s\S]*?)<\/summary>/u.exec(block)?.[1] ?? ''
const techOf = /<details class="tech">[\s\S]*?<\/details>/gu
const classOf = (block: string) => /^<details class="([^"]*)"/u.exec(block)?.[1]?.split(' ') ?? []

test('shows the project by its folder and keeps identifiers in the technical block', async (t) => {
  const base = await mapOf(t)
  const delivery = 'build-9f3a7c1e5b2d4086-9f3a7c1e5b2d4086'
  const testRevision = 'suite-revision-4c8e1a7f3b9d2056'
  assert.ok(base.delivery.evidence)
  const paths = ['C:\\work\\labs\\loja-api', '/srv/work/labs/loja-api', '/srv/work/loja-api/']
  for (const project of paths) {
    const map = structuredClone(base)
    map.project = project
    Object.assign(map.delivery.evidence ?? {}, { delivery, testRevision })
    const html = renderApiMap(map)
    for (const tag of ['title', 'h1']) {
      const text = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, 'u').exec(html)?.[1] ?? ''
      assert.ok(text.includes('loja-api'), `${tag} of ${project}`)
      assert.doesNotMatch(text, /work|labs|[\\]/u, `${tag} of ${project}`)
    }
    const technical = (html.match(techOf) ?? []).join('')
    const hero = html.slice(html.indexOf('<body'), html.indexOf(sectionOf(html, 'operacoes')))
    for (const value of [project, delivery, testRevision]) {
      assert.ok(technical.includes(value), 'technical block has ' + value)
      assert.ok(!hero.replace(techOf, '').includes(value), 'hero hides ' + value)
    }
    assert.ok(!html.replace(techOf, '').includes(project), 'path only in technical block')
  }
})

test('moves a case without requirement here to a note that links the general rule', async (t) => {
  const map = await mapOf(t, shared)
  const html = renderApiMap(map)
  const operation = operationOf(html, '/cancelar')
  assert.ok(!operation.includes(OTHER_CASE))
  const note = /<p class="scope-note">([\s\S]*?)<\/p>/u.exec(operation)?.[1] ?? ''
  assert.match(note.replace(/<[^>]*>/gu, ''), /(?<![\w-])1(?![\w-])/u)
  const target = /href="#(regra-\d+)"/u.exec(note)?.[1]
  assert.ok(target, 'note links a rule')
  const general = sectionOf(html, 'regras')
  assert.ok(general.includes(`id="${target}"`))
  assert.equal(general.split(`<strong>${OTHER_CASE}</strong>`).length - 1, 1)
})

test('never counts a case without requirement in the operation tally', async (t) => {
  const map = await mapOf(t, shared)
  const node = map.operations.find(({ endpoint }) => endpoint === OPERATION)
  const empty = node?.rules[0]?.cases.find(({ id }) => id === OTHER_CASE)
  assert.deepEqual(empty?.steps, [])
  assert.deepEqual(node?.cases, [CASE])
  assert.ok(empty?.executions.some(({ terminal }) => terminal === 'passed'))
  const without = structuredClone(map)
  for (const item of without.operations.flatMap(({ rules }) => rules))
    item.cases = item.cases.filter(({ steps }) => steps.length)
  const tally = (value: ApiMap) => summaryOf(operationOf(renderApiMap(value), '/cancelar'))
  assert.equal(tally(map), tally(without))
})

test('keeps requirements per operation and names the operation in the general rule', async (t) => {
  const html = renderApiMap(await mapOf(t, shared))
  const cancel = operationOf(html, '/cancelar')
  const list = operationOf(html, '/vagas')
  assert.ok(cancel.includes('condicao-cancelar') && !cancel.includes('condicao-listar'))
  assert.ok(list.includes('condicao-listar') && !list.includes('condicao-cancelar'))
  const general = sectionOf(html, 'regras')
  const lines = general.split('<li>')
  for (const [id, own, other] of [
    [CASE, '/cancelar', '/vagas'],
    [OTHER_CASE, '/vagas', '/cancelar'],
  ] as const) {
    const line = lines.find((item) => item.startsWith(`<strong>${id}</strong>`)) ?? ''
    // The spec path also carries an operation name, so only the links are compared.
    const links = line.split('Requisito em ')[1] ?? ''
    assert.ok(links.includes(own), `${id} names ${own}`)
    assert.ok(!links.includes(other), `${id} does not name ${other}`)
  }
})

test('lists effects before fields inside a case', async (t) => {
  const map = await mapOf(t, ({ save }) => {
    const field = requirement({
      id: 'RES-01-A',
      kind: 'field',
      step: 'action',
      stage: 'api',
      condition: 'condicao-campo',
    })
    const effect = requirement({ id: 'RES-01-B', condition: 'condicao-efeito' })
    save('suite/docs/requisitos.json', requirements([field, effect]))
    return {}
  })
  const operation = operationOf(renderApiMap(map), '/cancelar')
  const effect = operation.indexOf('condicao-efeito')
  const field = operation.indexOf('condicao-campo')
  assert.ok(effect >= 0 && field >= 0, 'both requirements shown')
  assert.ok(effect < field, 'effect before field')
})

test('lists rules with requirements before rules without them', async (t) => {
  const map = await mapOf(t)
  const node = map.operations[0]
  const full = node?.rules[0]
  assert.ok(node && full)
  const bare = { ...structuredClone(full), code: 'RES-00', title: 'titulo-sem-requisito' }
  for (const entry of bare.cases) entry.steps = []
  full.title = 'titulo-com-requisito'
  node.rules = [bare, full]
  const operation = operationOf(renderApiMap(map), '/cancelar')
  const withRequirement = operation.indexOf('titulo-com-requisito')
  const without = operation.indexOf('titulo-sem-requisito')
  assert.ok(withRequirement >= 0, 'rule with requirement shown')
  assert.ok(without < 0 || withRequirement < without, 'rule with requirement first')
})

test('groups the gaps of an operation without losing any detail', async (t) => {
  const map = await mapOf(t)
  const node = map.operations[0]
  assert.ok(node)
  const details = ['pergunta-alfa', 'pergunta-beta', 'pergunta-gama']
  node.pendencies = details.map((detail) => ({ code: 'question', detail }))
  const operation = operationOf(renderApiMap(map), '/cancelar')
  const start = operation.indexOf('<details class="gaps')
  assert.ok(start >= 0, 'gaps block')
  const gaps = operation.slice(start)
  assert.match(summaryOf(gaps).replace(/<[^>]*>/gu, ''), /\b3\b/u)
  for (const detail of details) assert.ok(gaps.includes(detail), detail)
})

type ProofState = keyof ApiMap['summary']['proofs']

/** Copy of an operation at another path, with every requirement in the given proof state. */
function variant(base: OperationNode, name: string, state: ProofState): OperationNode {
  const node = structuredClone(base)
  Object.assign(node, { endpoint: 'GET /' + name, anchor: 'op-' + name, families: [] })
  const items = node.rules.flatMap((item) =>
    item.cases.flatMap((entry) => entry.steps.flatMap((group) => group.requirements)),
  )
  for (const item of items) item.proof.state = state
  return node
}

test('offers filters and marks each operation with what it lacks', async (t) => {
  const map = await mapOf(t)
  const base = map.operations[0]
  assert.ok(base)
  const bare = variant(base, 'sem-requisito', 'proven')
  for (const entry of bare.rules.flatMap(({ cases }) => cases)) entry.steps = []
  map.operations = [
    variant(base, 'falha', 'failed'),
    variant(base, 'duvida', 'doubtful'),
    variant(base, 'ausente', 'missing'),
    variant(base, 'parado', 'not-executed'),
    bare,
    { ...variant(base, 'sem-regra', 'proven'), rules: [], cases: [] },
    variant(base, 'provada', 'proven'),
  ]
  const html = renderApiMap(map)
  const inputs = html.match(/<input[^>]*>/gu) ?? []
  for (const id of ['f-all', 'f-attention', 'f-proof', 'f-rule']) {
    const input = inputs.find((tag) => tag.includes(`id="${id}"`)) ?? ''
    assert.match(input, /type="radio"/u, id)
    assert.equal(/\schecked[\s=/>]/u.test(input), id === 'f-all', id)
  }
  const expected = [
    ['falha', 'needs-attention'],
    ['duvida', 'needs-attention'],
    ['ausente', 'needs-proof'],
    ['parado', 'needs-proof'],
    ['sem-requisito', 'needs-proof'],
    ['sem-regra', 'no-rule'],
  ] as const
  for (const [name, wanted] of expected)
    assert.ok(classOf(operationOf(html, '/' + name)).includes(wanted), `${name}: ${wanted}`)
  const proven = classOf(operationOf(html, '/provada'))
  for (const name of ['needs-attention', 'needs-proof', 'no-rule'])
    assert.ok(!proven.includes(name), 'proven without ' + name)
})

test('resolves every internal link to one unique id and loads nothing', async (t) => {
  const html = renderApiMap(await mapOf(t, shared))
  const ids = [...html.matchAll(/\sid="([^"]*)"/gu)].map((item) => item[1])
  assert.deepEqual(
    ids.filter((id, position) => ids.indexOf(id) !== position),
    [],
  )
  const links = [...html.matchAll(/\shref="#([^"]*)"/gu)].map((item) => item[1])
  assert.ok(links.length)
  assert.deepEqual(
    links.filter((link) => !ids.includes(link)),
    [],
  )
  assert.doesNotMatch(html, /<(?:script|img|iframe)\b|https?:\/\//iu)
})

test('states the overall situation once, outside the operations', async (t) => {
  const html = renderApiMap(await mapOf(t, shared))
  const operations = sectionOf(html, 'operacoes')
  assert.ok(html.slice(0, html.indexOf(operations)).includes('Situação geral'))
  assert.ok(!operationsOf(html).join('').includes('Situação geral'))
})
