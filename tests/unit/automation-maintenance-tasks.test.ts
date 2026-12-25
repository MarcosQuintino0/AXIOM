import assert from 'node:assert/strict'
import { statSync, symlinkSync } from 'node:fs'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'

import { planImpact } from '../../src/modules/automation/maintenance/impact/index.js'
import { loadMaintenance } from '../../src/modules/automation/maintenance/request.js'
import {
  BUDGETS,
  fitting,
  omission,
} from '../../src/modules/automation/maintenance/tasks/budgets.js'
import { fileMeter } from '../../src/modules/automation/maintenance/tasks/files.js'
import {
  reportTasks,
  summarizeTasks,
} from '../../src/modules/automation/maintenance/tasks/index.js'
import { buildSheet, openDesk } from '../../src/modules/automation/maintenance/tasks/sheet.js'
import {
  capture,
  CASE,
  catalog,
  CLIENT,
  match,
  requirement,
  requirements,
  rule,
  SPEC,
  workspace,
} from '../support/maintenance-fixtures.js'

const ITEM = 'operation:cancelar'
const HELPER = 'tests/suporte/fluxo.ts'

function specText(id: string, filler = '') {
  return `// Escopo: reservas
// Limite: laboratório local
// Regra: RES-01
import { expect, test } from '@playwright/test'
import '../suporte/fluxo.js'
${filler}
test.describe('Fluxo', () => {
  test('Executar o comportamento [${id}]', async () => {
    expect(1).toBe(1)
  })
})
`
}

/** The default suite plus `count` cases that reach the client only through a helper. */
function wide(t: TestContext, count: number, filler: (index: number) => string = () => '') {
  const work = workspace(t)
  work.save('suite/' + HELPER, "import '../../src/clientes/reservas/cancelar.js'\n")
  const extra = Array.from({ length: count }, (_, index) => {
    const id = 'EXT-' + String(index).padStart(3, '0')
    const spec = 'tests/extra/' + id.toLowerCase() + '.spec.ts'
    work.save('suite/' + spec, specText(id, filler(index)))
    return { id, spec }
  })
  work.save(
    'suite/docs/regras.json',
    catalog([rule({ cases: [{ id: CASE, spec: SPEC }, ...extra] })]),
  )
  return work
}

type Work = ReturnType<typeof workspace>

const load = (work: Work, extra: object = {}) =>
  loadMaintenance(work.root, work.request({ changedFiles: [CLIENT], ...extra }))

async function sheetOf(work: Work, extra: object = {}, id = ITEM) {
  const context = await load(work, extra)
  const impact = await planImpact(context)
  const item = impact.queue.find((entry) => entry.id === id)
  assert.ok(item)
  return buildSheet(openDesk(context, impact), item)
}

const bytesOfSheet = (sheet: object) => {
  const body = Object.fromEntries(Object.entries(sheet).filter(([key]) => key !== 'size'))
  return Buffer.byteLength(JSON.stringify(body), 'utf8')
}

test('cuts names by UTF-8 bytes and keeps the exact count', () => {
  assert.deepEqual(fitting(['ãã', 'b', 'c'], 5), ['ãã', 'b'])
  assert.deepEqual(fitting(['ããã'], 5), [])
  assert.deepEqual(omission('cases', [], 'list-budget'), [])
  const [entry] = omission(
    'files',
    Array.from({ length: 900 }, () => 'ç.ts'),
    'file-budget',
  )
  assert.equal(entry?.count, 900)
  assert.ok((entry?.names.length ?? 900) < 900)
})

test('builds a sheet with exact multibyte sizes and no expected value', async (t) => {
  const work = workspace(t)
  work.save('suite/' + CLIENT, '// ação çãõ 😀\nexport const cancelar = 1\n')
  const sheet = await sheetOf(work)
  assert.deepEqual(
    [sheet.kind, sheet.schema, sheet.acceptance, sheet.status],
    ['automation-task', 1, 'not-granted', 'ready'],
  )
  assert.deepEqual(
    sheet.files.map(({ order, path, role }) => [order, path, role]),
    [
      [1, CLIENT, 'changed-file'],
      [2, SPEC, 'direct-spec'],
    ],
  )
  for (const file of sheet.files)
    assert.equal(file.bytes, statSync(join(work.root, 'suite', file.path)).size)
  assert.equal(
    sheet.size.contextBytes,
    sheet.files.reduce((sum, { bytes }) => sum + bytes, 0),
  )
  assert.equal(sheet.size.sheetBytes, bytesOfSheet(sheet))
  assert.equal(sheet.requirements[0]?.expectedType, 'text')
  assert.deepEqual(sheet.sources[0], {
    rule: 'RES-01',
    revision: '3',
    title: 'devolveVagas',
    path: null,
  })
  assert.equal(sheet.scopes.acceptance.cases, 1)
  assert.match(sheet.scopes.acceptance.note, /não autoriza/u)
  assert.match(sheet.steps.map((item) => item.command).join(' '), /proofs PEDIDO\.json/u)
  const written = JSON.stringify(sheet)
  assert.doesNotMatch(written, /cancelada|export const/u)
  assert.ok(!written.includes(work.root.replaceAll('\\', '\\\\')))
})

test('puts open questions before editing and reports a missing changed file', async (t) => {
  const work = workspace(t)
  const sheet = await sheetOf(work, { changedFiles: ['src/sumiu.ts'] }, 'file:src/sumiu.ts')
  assert.match(sheet.warnings[0] ?? '', /ESCOPO AMPLIADO/u)
  assert.equal(sheet.status, 'partial')
  assert.deepEqual(sheet.unavailable, [{ path: 'src/sumiu.ts', reason: 'missing' }])
  assert.match(sheet.steps[0]?.do ?? '', /perguntas/u)
})

test('never reads outside the project', (t) => {
  const work = workspace(t)
  work.save('fora/segredo-de-fora.ts', 'x')
  symlinkSync(join(work.root, 'fora'), join(work.root, 'suite', 'ligado'), 'junction')
  const measure = fileMeter(join(work.root, 'suite'))
  for (const path of ['../fora/segredo-de-fora.ts', 'ligado/segredo-de-fora.ts', '/etc/x'])
    assert.deepEqual(measure(path), { problem: 'outside-project-or-private' })
  work.save('suite/tests/password-reset.spec.ts', 'x')
  assert.deepEqual(measure('tests/password-reset.spec.ts'), {
    problem: 'outside-project-or-private',
  })
  assert.deepEqual(measure('src'), { problem: 'unreadable' })
  assert.deepEqual(measure('nada.ts'), { problem: 'missing' })
  assert.deepEqual(measure('nada.ts'), { problem: 'missing' })
})

test('cuts only transitive cases of a confirmed item and says which', async (t) => {
  const sheet = await sheetOf(wide(t, 40))
  assert.equal(sheet.item.certainty, 'confirmed')
  assert.equal(sheet.cases.length, BUDGETS.transitiveCases + 1)
  const cut = sheet.omitted.find(({ kind }) => kind === 'cases')
  assert.deepEqual([cut?.count, cut?.reason, cut?.names[0]], [10, 'list-budget', 'EXT-030'])
  const files = sheet.omitted.find(({ kind }) => kind === 'files')
  assert.equal(files?.reason, 'list-budget')
  assert.ok(sheet.files.some(({ path }) => path === SPEC))
  assert.equal(sheet.status, 'partial')
  assert.equal(sheet.scopes.iteration.itemCases, 41)
  assert.match(sheet.steps.map((item) => item.do).join(' '), /retest\.affected/u)
})

test('keeps every case of an ambiguous item', async (t) => {
  const work = wide(t, 40)
  work.save('suite/tests/extra/aberto.spec.ts', "import './nada.js'\n")
  const sheet = await sheetOf(work)
  assert.equal(sheet.item.certainty, 'ambiguous')
  assert.equal(sheet.cases.length, 41)
  assert.ok(!sheet.omitted.some(({ kind }) => kind === 'cases'))
  assert.ok(sheet.questions.length > 0)
})

test('cuts related files by file and context budgets', async (t) => {
  const size = (index: number) => '//' + 'x'.repeat(index === 0 ? 61_000 : 50_000)
  const sheet = await sheetOf(wide(t, 4, size))
  const reasons = sheet.omitted.map(({ reason, count }) => [reason, count])
  assert.deepEqual(reasons, [
    ['file-budget', 1],
    ['context-budget', 1],
  ])
  assert.ok(sheet.size.contextBytes <= BUDGETS.contextBytes)
  assert.ok(sheet.size.largestFileBytes <= BUDGETS.fileBytes)
})

test('asks to split when a mandatory file is over budget and keeps it listed', async (t) => {
  const work = workspace(t)
  work.save('suite/' + CLIENT, 'é'.repeat(40_000))
  const sheet = await sheetOf(work)
  assert.equal(sheet.status, 'needs-split')
  assert.equal(sheet.size.largestFileBytes, 80_000)
  assert.ok(sheet.files.some(({ path }) => path === CLIENT))
  assert.match(sheet.explanation[0] ?? '', /divida/u)
})

function manyRequirements(work: Work, count: number, extra: object) {
  const items = Array.from({ length: count }, (_, index) =>
    requirement({
      id: 'REQ-' + String(index).padStart(3, '0'),
      criterion: 'C-' + index,
      condition: 'c'.repeat(290),
      target: 'alvo-' + 'x'.repeat(480),
      ...extra,
    }),
  )
  work.save('suite/docs/requisitos.json', requirements(items))
}

test('removes optional content first when the sheet is too large', async (t) => {
  const work = workspace(t)
  manyRequirements(work, 80, {})
  const sheet = await sheetOf(work)
  assert.deepEqual([sheet.status, sheet.requirements.length], ['partial', 0])
  const [cut] = sheet.omitted
  assert.deepEqual([cut?.kind, cut?.count, cut?.reason], ['requirements', 80, 'sheet-budget'])
  assert.ok(sheet.size.sheetBytes <= BUDGETS.sheetBytes)
  assert.equal(sheet.size.sheetBytes, bytesOfSheet(sheet))
})

test('never drops protected requirements to fit', async (t) => {
  const work = workspace(t)
  manyRequirements(work, 80, { protects: 'BUG-1' })
  const sheet = await sheetOf(work)
  assert.deepEqual([sheet.status, sheet.requirements.length], ['needs-split', 80])
  assert.ok(sheet.size.sheetBytes > BUDGETS.sheetBytes)
  assert.equal(sheet.size.sheetBytes, bytesOfSheet(sheet))
  assert.match(sheet.explanation.join(' '), /Nada obrigatório foi cortado/u)
})

test('shows transitions by their number of states only', async (t) => {
  const work = workspace(t)
  const transition = {
    id: 'SEQ-1',
    rule: 'RES-01',
    revision: '3',
    case: CASE,
    target: 'reserva',
    field: 'status',
    entity: 'reserva',
    sequence: ['valor-um', 'valor-dois'],
  }
  work.save(
    'suite/docs/requisitos.json',
    requirements([requirement()], { transitions: [transition] }),
  )
  const sheet = await sheetOf(work)
  assert.equal(sheet.transitions[0]?.states, 2)
  assert.doesNotMatch(JSON.stringify(sheet), /valor-um|valor-dois/u)
})

function lostProtection(work: Work, extra: object = {}) {
  return {
    evidence: [
      work.saveRun('atual', capture([{ readings: [match()] }])),
      work.saveRun('antes', capture([{ readings: [match()] }])),
    ],
    baseline: {
      evidence: 'antes',
      requirements: work.save(
        'qa/base.json',
        requirements([requirement({ id: 'VELHO', protects: 'BUG-9' })]),
      ),
    },
    ...extra,
  }
}

test('shows blockers in the sheet of their item', async (t) => {
  const work = workspace(t)
  const sheet = await sheetOf(work, lostProtection(work))
  assert.equal(sheet.blockers[0]?.requirement, 'VELHO')
  assert.ok(sheet.warnings.includes('Há bloqueios neste item.'))
  assert.ok(sheet.steps.some((item) => item.do.includes('bloqueios')))
})

test('keeps blockers without a queue item in the index', async (t) => {
  const work = workspace(t)
  const context = await load(work, lostProtection(work, { changedFiles: [] }))
  const index = await reportTasks(context)
  assert.ok('unassignedBlockers' in index)
  assert.deepEqual([index.status, index.items], ['blocked', []])
  assert.equal(index.unassignedBlockers[0]?.requirement, 'VELHO')
})

test('states that an empty queue is not acceptance', async (t) => {
  const context = await load(workspace(t), { changedFiles: [] })
  const index = await reportTasks(context)
  assert.ok('items' in index)
  assert.deepEqual([index.status, index.acceptance], ['empty', 'not-granted'])
  assert.match(index.note, /não é aceitação/u)
  assert.deepEqual(summarizeTasks(context, await planImpact(context)), {
    items: 0,
    bytes: null,
    itemsWithOmissions: 0,
    redundancyCandidates: 0,
  })
})

test('refuses unknown, partial and positional item IDs', async (t) => {
  const context = await load(workspace(t))
  for (const id of ['1', 'cancelar', 'operation:', 'OPERATION:CANCELAR', ''])
    await assert.rejects(reportTasks(context, id), /Não há item com esse ID/u)
})

test('summarizes the same sheets and ignores input order', async (t) => {
  const work = wide(t, 3)
  work.save('suite/src/b.ts', 'export const b = 1\n')
  const first = await load(work, { changedFiles: [CLIENT, 'src/b.ts'] })
  const index = await reportTasks(first)
  const again = await load(work, { changedFiles: ['src/b.ts', CLIENT] })
  assert.deepEqual(await reportTasks(again), index)
  assert.ok('items' in index)
  const summary = summarizeTasks(first, await planImpact(first))
  const sizes = index.items.map(({ sheetBytes }) => sheetBytes)
  assert.equal(summary.items, 2)
  assert.deepEqual(summary.bytes, {
    smallest: Math.min(...sizes),
    largest: Math.max(...sizes),
  })
  assert.equal(summary.itemsWithOmissions, 0)
})

test('omits the rerun command when a spec path is not safe for a shell', async (t) => {
  const work = workspace(t)
  const context = await load(work)
  const impact = await planImpact(context)
  const [item] = impact.queue
  assert.ok(item)
  const cases = [{ id: CASE, spec: 'tests/$(x).spec.ts', reach: 'direct' as const }]
  const desk = openDesk(context, impact)
  const unsafe = buildSheet(desk, { ...item, cases })
  assert.ok(!unsafe.steps.some(({ command }) => command?.includes('$(')))
  const none = buildSheet(desk, { ...item, cases: [] })
  assert.match(none.steps.map((entry) => entry.do).join(' '), /Nenhum caso/u)
  context.inventory.selection.profile = 'cypress'
  const cypress = buildSheet(desk, item)
  assert.ok(
    cypress.steps.some(({ command }) => command === 'npx cypress run --spec "' + SPEC + '"'),
  )
})

test('shows in the sheet a blocker that only names a file of the item', async (t) => {
  const work = workspace(t)
  const broken = 'tests/reservas/quebrado.spec.ts'
  work.save('suite/' + broken, "test('quebrado', (\n")
  const sheet = await sheetOf(work, { changedFiles: [broken] }, 'file:' + broken)
  assert.deepEqual(
    sheet.blockers.map(({ file }) => file),
    [broken],
  )
  const index = await reportTasks(await load(work, { changedFiles: [broken] }))
  assert.ok('unassignedBlockers' in index)
  assert.deepEqual(index.unassignedBlockers, [])
})
