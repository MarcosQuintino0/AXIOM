import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'

import { readAnswer, schemaOf } from '../../src/modules/axiom/missions/agent-answers.js'
import type { CaseProgram } from '../../src/modules/axiom/missions/agent-model.js'
import { programScenario, readProgram } from '../../src/modules/axiom/missions/agent-program.js'
import { InvalidAnswer } from '../../src/modules/axiom/missions/agent-reader.js'
import { openLaboratory } from '../../src/modules/axiom/missions/laboratory.js'
import type { CaseSpec, CaseTools } from '../../src/modules/axiom/missions/model.js'
import { double, single } from '../support/agents.js'

const spec: CaseSpec = { id: 'CT-01', title: 'T', origin: 'O', priority: 'high', rule: 'R' }

function toolsOf(context: TestContext): CaseTools {
  const folder = mkdtempSync(join(tmpdir(), 'axiom-program-'))
  const lab = openLaboratory(folder, { latency: 1 })
  context.after(() => {
    lab.close()
    rmSync(folder, { recursive: true, force: true, maxRetries: 5 })
  })
  return {
    lab: lab.reader('A'),
    act: (step, requests) =>
      Promise.all(
        requests.map((request, index) => lab.execute('A', { ...request, key: `${step}:${index}` })),
      ),
  }
}

const create = {
  action: 'create-sale',
  sale: 'v1',
  cents: 10_000,
  installments: 3,
  date: '2026-12-01',
} as const

test('every action and check reads its value back from the laboratory', async (context) => {
  const program: CaseProgram = {
    steps: [
      create,
      { action: 'edit-note', sale: 'v1', note: 'Loja Norte' },
      { action: 'send-receipt', sale: 'v1' },
      { action: 'cancel-sale', sale: 'v1', simultaneous: 1 },
    ],
    checks: [
      { check: 'refund-count', sale: 'v1', expected: 1 },
      { check: 'refund-total', sale: 'v1', expected: 10_000 },
      { check: 'credit-count', sale: 'v1', expected: 1 },
      { check: 'balance', sale: 'v1', expected: 0 },
      { check: 'receipt-count', sale: 'v1', expected: 1 },
      { check: 'sale-state', sale: 'v1', expected: 'cancelled' },
      { check: 'note', sale: 'v1', expected: 'Loja Norte' },
      { check: 'installments', sale: 'v1', expected: [3334, 3333, 3333] },
    ],
  }
  const evidence = await programScenario(spec, readProgram(program, 'case')).run(toolsOf(context))
  assert.equal(evidence.observed, evidence.expected)
  assert.equal(evidence.matches, true)
  assert.match(evidence.observed, /saldo: R\$ 0;.*parcelas em ordem: R\$ 33,34, R\$ 33,33/)
  assert.deepEqual(
    new Set(evidence.timeline.map((line) => line.source)),
    new Set(['Histórico', 'Gateway local', 'Saldo']),
  )
})

test('a wrong expectation fails and shows what was read', async (context) => {
  const program: CaseProgram = {
    steps: [create, { action: 'edit-note', sale: 'v1', note: 'Loja Sul' }],
    checks: [
      { check: 'found-by-search', sale: 'v1', text: 'loja sul', expected: true },
      { check: 'in-period', sale: 'v1', from: '2026-12-01', to: '2026-12-02', expected: true },
      { check: 'history-contains', sale: 'v1', text: 'OBSERVAÇÃO', expected: true },
    ],
  }
  const evidence = await programScenario(spec, program).run(toolsOf(context))
  assert.equal(evidence.matches, false)
  assert.match(evidence.observed, /busca "loja sul": não; .*período.*: sim; .*histórico.*: sim$/)
})

const refused: [string, unknown, RegExp][] = [
  ['an unknown action', { steps: [{ action: 'shell', sale: 'v1' }] }, /steps\[0\]\.action/],
  ['an extra field', { steps: [{ ...create, url: 'http://x' }] }, /fora do contrato/],
  ['a field of another action', { steps: [{ ...create, note: 'x' }] }, /fora do contrato/],
  ['a date that does not exist', { steps: [{ ...create, date: '2026-02-30' }] }, /data real/],
  ['a fractional value', { steps: [{ ...create, cents: 1.5 }] }, /inteiro/],
  ['a sale created twice', { steps: [create, create] }, /cria de novo/],
  ['a sale that was not created', { steps: [{ action: 'send-receipt', sale: 'v2' }] }, /ainda não/],
  ['a check of a missing sale', { checks: [{ ...single.checks[0], sale: 'v9' }] }, /não existe/],
  ['a case without checks', { checks: [] }, /1 a 8/],
  [
    'too many simultaneous requests',
    { steps: [create, { action: 'cancel-sale', sale: 'v1', simultaneous: 50 }] },
    /de 1 a 3/,
  ],
]
for (const [name, change, message] of refused)
  test(`a program with ${name} is refused`, () => {
    const valid = {
      steps: [create],
      checks: [{ check: 'balance', sale: 'v1', expected: 10_000 }],
    }
    assert.ok(readProgram(valid, 'case'))
    assert.throws(
      () => readProgram({ ...valid, ...(change as object) }, 'case'),
      (error) => error instanceof InvalidAnswer && message.test(error.message),
    )
  })

const named = (created: unknown, checked = created) => ({
  steps: [{ ...create, sale: created }],
  checks: [{ check: 'balance', sale: checked, expected: 10_000 }],
})

test('the name of a sale has 1 to 16 letters or digits and starts with a letter', () => {
  for (const name of ['v', 'venda1', 'ultimoDia', 'fimAno', 'V1', 'a'.repeat(16)])
    assert.equal(readProgram(named(name), 'case').steps[0]?.sale, name)
  for (const name of ['1venda', 'último', 'fim ano', 'fim-ano', 'fim_ano', 'v1;', '../v', 'v\n'])
    assert.throws(() => readProgram(named(name), 'case'), /1 a 16 letras sem acento ou números/)
  for (const name of ['', 'a'.repeat(17), 7])
    assert.throws(() => readProgram(named(name), 'case'), InvalidAnswer)
})

test('names that differ only by letter case are different sales', async (context) => {
  assert.throws(() => readProgram(named('fimAno', 'fimano'), 'case'), /não existe/)
  const program = readProgram(
    {
      steps: [
        { ...create, sale: 'fimAno' },
        { ...create, sale: 'fimano', cents: 5000 },
      ],
      checks: [
        { check: 'balance', sale: 'fimAno', expected: 10_000 },
        { check: 'balance', sale: 'fimano', expected: 5000 },
      ],
    },
    'case',
  )
  assert.equal((await programScenario(spec, program).run(toolsOf(context))).matches, true)
})

test('an answer covers each case once and cites only an allowed basis', () => {
  const scope = { bases: ['FIN-018'], caseIds: ['CT-01', 'CT-02'], executors: 2 }
  const reading = { caseId: 'CT-01', verdict: 'passed', explanation: 'E' }
  const readings = (...items: unknown[]) => ({ summary: 'S', readings: items })
  assert.throws(() => readAnswer('assess', readings(reading, reading), scope), /CT-01, CT-02/)
  assert.throws(() => readAnswer('assess', readings(reading), scope), /CT-01, CT-02/)
  assert.ok(readAnswer('assess', readings(reading, { ...reading, caseId: 'CT-02' }), scope))
  assert.ok(readAnswer('plan', { summary: 'S', cases: [double] }, scope))
  assert.throws(() => readAnswer('plan', { summary: 'S', cases: [single] }, scope), /basis/)
  assert.throws(() => readAnswer('judge', 'texto', scope), InvalidAnswer)
  assert.match(JSON.stringify(schemaOf('plan', scope)), /"enum":\["FIN-018"\]/)
})
