import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'

import type {
  AgentCase,
  CaseProgram,
  ProgramCheck,
  ProgramStep,
} from '../../src/modules/axiom/missions/agent-model.js'
import { programScenario } from '../../src/modules/axiom/missions/agent-program.js'
import { missingFor } from '../../src/modules/axiom/missions/agent-reference.js'
import { catalog } from '../../src/modules/axiom/missions/catalog.js'
import { openLaboratory } from '../../src/modules/axiom/missions/laboratory.js'
import { agentTeam } from '../../src/modules/axiom/missions/team.js'
import { agentBench } from '../support/agents.js'
import { view } from '../support/missions.js'

const sale = 'v1'
const create = { action: 'create-sale', sale, cents: 10_000, installments: 3 } as const
const sold: ProgramStep = { ...create, date: '2026-12-05' }
const noted = (note: string): ProgramStep => ({ action: 'edit-note', sale, note })
const cancel: ProgramStep = { action: 'cancel-sale', sale, simultaneous: 1 }
const send: ProgramStep = { action: 'send-receipt', sale }

const search = (text: string, expected = true): ProgramCheck => ({
  check: 'found-by-search',
  sale,
  text,
  expected,
})
const period = (from: string, to: string, expected = true): ProgramCheck => ({
  check: 'in-period',
  sale,
  from: `2026-12-${from}`,
  to: `2026-12-${to}`,
  expected,
})
const history = (text: string): ProgramCheck => ({
  check: 'history-contains',
  sale,
  text,
  expected: true,
})
const balance = (expected: number): ProgramCheck => ({ check: 'balance', sale, expected })
const refunds: ProgramCheck = { check: 'refund-count', sale, expected: 1 }
const program = (steps: ProgramStep[], ...checks: ProgramCheck[]): CaseProgram => ({
  steps: [sold, ...steps],
  checks,
})

async function investigate(t: TestContext, number: string, cases: [string, CaseProgram][]) {
  const plan = cases.map(([basis, item], index): AgentCase => ({
    ...item,
    basis,
    title: `Caso ${index + 1}`,
    reason: 'Exploração.',
    priority: 'high',
  }))
  const { missions } = await agentBench(t, { plan: () => ({ summary: 'Casos.', cases: plan }) })
  const arrival = missions.receive('batch').find((item) => item.spec.number === number)
  assert.ok(arrival)
  const id = missions.start(arrival.id, 1, agentTeam('light'))
  await missions.idle()
  return view(missions, id)
}

const identical = program([noted('Loja Sul')], search('Loja Sul'))
const interior = program([], period('01', '09'))

/** Cases that touch the subject of a rule without showing what it says. */
const shallow: [string, string, string, CaseProgram, RegExp][] = [
  ['a search with the same letters', '4527', 'BUS-002', identical, /busca em minúsculas.*maiúsc/],
  [
    'a literal match after a case variant',
    '4527',
    'BUS-002',
    program([noted('Loja loja LOJA')], search('loja'), search('LOJA')),
    /busca em minúsculas.*maiúsc/,
  ],
  ['the same search for the criterion', '4527', 'aceite-1', identical, /aceite-1 pede/],
  ['a rule that leaves the criterion out', '4527', 'BUS-001', identical, /aceite-1 pede/],
  ['a date inside of the period', '4522', 'REL-010', interior, /data inicial.*data final/],
  [
    'only the first day of the period',
    '4522',
    'aceite-1',
    program([], period('05', '09')),
    /Falta: uma venda na data final do período\./,
  ],
  [
    'a balance without the edit',
    '4525',
    'FIN-025',
    program([], balance(10_000)),
    /venda que foi editada/,
  ],
  [
    'installments with equal values',
    '4529',
    'PAR-002',
    {
      steps: [{ ...create, cents: 9000, date: '2026-12-05' }],
      checks: [{ check: 'installments', sale, expected: [3000, 3000, 3000] }],
    },
    /valores diferentes/,
  ],
  [
    'a value that the line of the sale also has',
    '4524',
    'MSG-005',
    program([cancel], history('estorno'), history('R$ 100')),
    /própria linha do estorno/,
  ],
  [
    'a single cancellation for the limit of one refund',
    '4521',
    'FIN-018',
    program([cancel], refunds, balance(0)),
    /repetir o cancelamento/,
  ],
  [
    'only one of the two lines of the history',
    '4521',
    'FIN-031',
    program([cancel], history('cancelamento')),
    /Falta: a solicitação de estorno no histórico\./,
  ],
]
for (const [name, number, basis, item, missing] of shallow)
  test(`${name} passes, but does not approve ticket ${number} by ${basis}`, async (t) => {
    const attempt = await investigate(t, number, [[basis, item]])
    const [only] = attempt.cases
    assert.equal(only?.results[0]?.status, 'passed')
    assert.equal(only.status, 'unknown')
    assert.match(only.note, /^Passou, mas nenhum caso verificou/)
    assert.match(only.note, missing)
    assert.equal(attempt.outcome, 'unknown')
  })

test('different cases show the two limits of a period together, and one explores freely', async (t) => {
  const attempt = await investigate(t, '4522', [
    ['REL-010', program([], period('05', '09'))],
    ['aceite-1', program([], period('01', '05'))],
    ['REL-010', interior],
    ['REL-010', program([], period('06', '09', false))],
  ])
  assert.deepEqual(
    attempt.cases.map((item) => item.status),
    ['passed', 'passed', 'passed', 'passed'],
  )
  assert.equal(attempt.outcome, 'passed')
})

test('a real difference of letter case is still a proved defect', async (t) => {
  const attempt = await investigate(t, '4527', [
    ['BUS-001', identical],
    ['BUS-002', program([noted('Loja Sul')], search('loja sul'))],
  ])
  assert.deepEqual(
    attempt.cases.map((item) => item.status),
    ['passed', 'failed'],
  )
  assert.equal(attempt.outcome, 'failed')
})

test('the balance of an edited sale approves ticket 4525', async (t) => {
  for (const basis of ['FIN-025', 'aceite-1']) {
    const item = program([noted('Entregar no balcão')], balance(10_000))
    assert.equal((await investigate(t, '4525', [[basis, item]])).outcome, 'passed', basis)
  }
})

test('an approval tells which criteria no case showed', async (t) => {
  const attempt = await investigate(t, '4521', [
    ['aceite-1', program([cancel], refunds, balance(0))],
  ])
  assert.equal(attempt.outcome, 'passed')
  assert.ok(attempt.limits.some((text) => text.startsWith('Critério 3 sem demonstração')))
  const told = attempt.events.map((event) => event.text)
  assert.ok(told.some((text) => /^aceite-3 ficou sem demonstração\. Falta: o cancel/.test(text)))
  assert.ok(!told.some((text) => /^aceite-[12] ficou/.test(text)))
})

/** One complete demonstration by ticket. Ticket 4524 has none in the closed list of checks. */
const complete: Record<string, CaseProgram[]> = {
  '4521': [
    program([cancel, cancel], refunds, balance(0), history('cancelamento'), history('estorno')),
  ],
  '4522': [program([], period('05', '09'), period('01', '05'))],
  '4523': [program([cancel], balance(0))],
  '4525': [program([noted('Balcão')], balance(10_000))],
  '4526': [
    program([noted('(11) 4000-1234 ramal 27')], {
      check: 'note',
      sale,
      expected: '(11) 4000-1234 ramal 27',
    }),
  ],
  '4527': [program([noted('Loja Sul')], search('loja'), search('LOJA'))],
  '4528': [program([send], { check: 'receipt-count', sale, expected: 1 })],
  '4529': [program([], { check: 'installments', sale, expected: [3334, 3333, 3333] })],
  '4530': [program([noted('Atenção')], { check: 'note', sale, expected: 'Atenção' })],
}

function sentences(number: string) {
  const criteria = catalog.tickets.find((ticket) => ticket.number === number)?.criteria ?? []
  const approved = catalog.rules(number).filter((rule) => rule.state === 'approved')
  return [...criteria, ...approved.map((rule) => rule.text)]
}

for (const version of ['4.18.2', '4.18.3'])
  test(`complete demonstrations keep their meaning on version ${version}`, async (t) => {
    const folder = mkdtempSync(join(tmpdir(), 'axiom-coverage-'))
    const lab = openLaboratory(folder, { latency: 1 })
    t.after(() => {
      lab.close()
      rmSync(folder, { recursive: true, force: true, maxRetries: 5 })
    })
    lab.install('A', version)
    for (const [number, programs] of Object.entries(complete)) {
      for (const sentence of sentences(number))
        assert.deepEqual(missingFor(programs, sentence), [], sentence)
      for (const [index, item] of programs.entries()) {
        const spec = { id: 'CT-01', title: 'T', origin: 'O', priority: 'high', rule: 'R' } as const
        const evidence = await programScenario(spec, item).run({
          lab: lab.reader('A'),
          act: (step, requests) =>
            Promise.all(
              requests.map((request, order) =>
                lab.execute('A', { ...request, key: `${number}:${index}:${step}:${order}` }),
              ),
            ),
        })
        // The search is the only defect left in both versions, and the rules back it.
        assert.equal(evidence.matches, number !== '4527', number)
        assert.equal(evidence.unsupported, undefined, number)
      }
    }
  })
