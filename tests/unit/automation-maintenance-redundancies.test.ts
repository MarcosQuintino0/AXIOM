import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'

import { loadMaintenance } from '../../src/modules/automation/maintenance/request.js'
import { caseFacts } from '../../src/modules/automation/maintenance/tasks/case-facts.js'
import { containments } from '../../src/modules/automation/maintenance/tasks/overlaps.js'
import { reportRedundancies } from '../../src/modules/automation/maintenance/tasks/redundancies.js'
import {
  capture,
  CASE,
  catalog,
  match,
  requirement,
  requirements,
  rule,
  SPEC,
  workspace,
} from '../support/maintenance-fixtures.js'

const OTHER = 'RES-01-OUTRO'
const UNKNOWN = 'RES-01-SEMPROVA'
const OTHER_SPEC = 'tests/reservas/outro.spec.ts'

function specText(ids: string[]) {
  const tests = ids.map((id) => `test('Executar [${id}]', async () => { expect(1).toBe(1) })`)
  return `// Escopo: reservas
// Limite: laboratório local
// Regra: RES-01
import { expect, test } from '@playwright/test'
test.describe('Fluxo', () => {
  ${tests.join('\n  ')}
})
`
}

function suite(t: TestContext, ids: string[] = [OTHER, UNKNOWN]) {
  const work = workspace(t)
  work.save('suite/' + OTHER_SPEC, specText(ids))
  const cases = [{ id: CASE, spec: SPEC }, ...ids.map((id) => ({ id, spec: OTHER_SPEC }))]
  work.save('suite/docs/regras.json', catalog([rule({ cases })]))
  const report = async (items: object[], extra: object = {}, request: object = {}) => {
    work.save('suite/docs/requisitos.json', requirements(items, extra))
    return reportRedundancies(await loadMaintenance(work.root, work.request(request)))
  }
  return { ...work, report }
}

const twin = (extra: object = {}) => requirement({ id: 'B', case: OTHER, ...extra })
const amount = (extra: object = {}) =>
  requirement({
    id: 'C',
    case: OTHER,
    field: 'total',
    expected: 'valor-secreto',
    criterion: 'RES-01-total',
    ...extra,
  })

test('lists equal cases as candidates without action or values', async (t) => {
  const report = await suite(t).report([requirement(), twin()])
  assert.deepEqual(
    [report.kind, report.action, report.acceptance],
    ['automation-redundancies', 'none', 'not-granted'],
  )
  assert.equal(report.requirementGroups[0] !== undefined, true)
  assert.deepEqual(report.summary, { candidates: 2 })
  assert.deepEqual(report.unknownCases.names, [UNKNOWN])
  assert.match(report.note, /não provam/u)
  const written = JSON.stringify(report)
  assert.doesNotMatch(written, /cancelada|[a-f0-9]{64}/u)
  assert.match(written, /no-current-proof/u)
  assert.match(written, /"spec"/u)
})

test('raises blockers for protected, transitions, undeclared and operations', async (t) => {
  const work = suite(t)
  const evidence = [
    work.saveRun(
      'duas',
      capture([
        {
          readings: [
            match(),
            match({ subject: { stage: 'api', target: 'reserva', field: 'extra' } }),
          ],
        },
        { caseId: OTHER, readings: [match()] },
      ]),
    ),
  ]
  const sequence = {
    id: 'SEQ',
    rule: 'RES-01',
    revision: '3',
    case: CASE,
    target: 'reserva',
    field: 'status',
    entity: 'reserva',
    sequence: ['a', 'b'],
  }
  const report = await work.report(
    [requirement({ protects: 'BUG-1' }), twin()],
    { transitions: [sequence] },
    { evidence, current: 'duas', under: { delivery: 'v1', testRevision: 'suite-1' } },
  )
  const written = JSON.stringify(report.equalCases)
  for (const code of ['protected-or-critical', 'transition-present', 'unrequired-comparisons'])
    assert.ok(written.includes(code), code)
  assert.ok(!written.includes('no-current-proof'))
  assert.ok(!written.includes('ambiguous-certainty'))
  assert.match(written, /undeclared-readings/u)
  const other = await work.report([requirement(), twin({ family: 'contract', times: 2 })])
  assert.match(JSON.stringify(other.requirementGroups), /"family","times"|"family"/u)
})

test('reports a contained case and keeps it apart from equal ones', async (t) => {
  const report = await suite(t).report([requirement(), twin(), amount()])
  assert.deepEqual(report.equalCases, [])
  const written = JSON.stringify(report.coveredCases)
  assert.match(written, /covered-case-proofs/u)
  assert.ok(written.includes('"cases":{"count":1,"names":["' + CASE + '"]}'))
  assert.ok(written.includes('"coveredBy":{"count":1,"names":["' + OTHER + '"]}'))
  assert.doesNotMatch(JSON.stringify(report), /valor-secreto/u)
})

test('does not call cases without requirement redundant', async (t) => {
  const report = await suite(t).report([requirement()])
  assert.deepEqual(report.summary, { candidates: 0 })
  assert.deepEqual(report.unknownCases.names, [OTHER, UNKNOWN])
})

test('flags the only case of a rule, also when only the catalog links it', async (t) => {
  const shared = await suite(t).report([requirement(), twin()])
  assert.ok(!JSON.stringify(shared.equalCases).includes('only-case-of-rule'))
  const work = suite(t)
  work.save('suite/docs/regras.json', catalog([rule(), rule({ code: 'RES-09', name: 'outra' })]))
  const lonely = await work.report([requirement(), twin()])
  assert.ok(JSON.stringify(lonely.equalCases).includes('only-case-of-rule'))
})

test('is deterministic and reports what it left out of large inputs', async (t) => {
  const ids = Array.from({ length: 230 }, (_, index) => 'EXT-' + String(index).padStart(3, '0'))
  const work = suite(t, ids)
  const items = ids.flatMap((id, index) => [
    requirement({ id: 'A-' + index, case: id, field: 'f' + index }),
    requirement({ id: 'B-' + index, case: CASE, field: 'f' + index }),
  ])
  const first = await work.report(items)
  assert.equal(first.requirementGroups.length, 200)
  assert.equal(first.coveredCases.length, 200)
  assert.deepEqual(first.omitted, [
    { kind: 'requirement-groups', count: 30, reason: 'list-budget' },
    { kind: 'covered-cases', count: 30, reason: 'list-budget' },
  ])
  assert.deepEqual(await work.report([...items].reverse()), first)
})

test('counts the subset comparisons that the cap did not allow', async (t) => {
  const work = suite(t)
  work.save('suite/docs/requisitos.json', requirements([requirement(), twin(), amount()]))
  const facts = caseFacts(await loadMaintenance(work.root, work.request()))
  assert.equal(containments(facts, 0).skipped, 2)
  assert.equal(containments(facts, 100).skipped, 0)
})
