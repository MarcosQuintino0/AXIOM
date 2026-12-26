import assert from 'node:assert/strict'
import { test } from 'node:test'

import type {
  CaseProgram,
  ProgramCheck,
  ProgramStep,
} from '../../src/modules/axiom/missions/agent-model.js'
import {
  type CheckReading,
  type CheckValue,
  missingFor,
  referenceOf,
  supportOf,
} from '../../src/modules/axiom/missions/agent-reference.js'
import { catalog } from '../../src/modules/axiom/missions/catalog.js'

const sale = 'v1'
const create: ProgramStep = {
  action: 'create-sale',
  sale,
  cents: 10_000,
  installments: 3,
  date: '2026-12-05',
}
const cancel: ProgramStep = { action: 'cancel-sale', sale, simultaneous: 3 }
const send: ProgramStep = { action: 'send-receipt', sale }
const edit: ProgramStep = { action: 'edit-note', sale, note: 'Loja Sul' }
const other: ProgramStep = { ...cancel, sale: 'v2' }

const history = (text: string): ProgramCheck => ({
  check: 'history-contains',
  sale,
  text,
  expected: true,
})
const parcels: ProgramCheck = { check: 'installments', sale, expected: [] }
const count = (check: 'refund-count' | 'refund-total' | 'credit-count' | 'receipt-count') =>
  ({ check, sale, expected: 0 }) as const
const balance = (expected: number) => ({ check: 'balance', sale, expected }) as const
const period = (from: string, to: string): ProgramCheck => ({
  check: 'in-period',
  sale,
  from,
  to,
  expected: true,
})
const search = (text: string): ProgramCheck => ({
  check: 'found-by-search',
  sale,
  text,
  expected: true,
})

const cases: [string, ProgramStep[], ProgramCheck, CheckValue, boolean | undefined][] = [
  ['one refund for any number of cancellations', [cancel, cancel], count('refund-count'), 1, true],
  ['a second refund', [cancel], count('refund-count'), 2, false],
  ['no refund for another sale', [other], count('refund-count'), 0, true],
  ['the whole value in the refund', [cancel], count('refund-total'), 10_000, true],
  ['one credit', [cancel], count('credit-count'), 1, true],
  ['a zero balance after the refund', [cancel], balance(0), 0, true],
  ['the same balance after an edit', [edit], balance(0), 10_000, true],
  ['one receipt for each request', [send, send], count('receipt-count'), 2, true],
  [
    'the last note',
    [edit, { ...edit, note: 'B' }],
    { check: 'note', sale, expected: '' },
    'B',
    true,
  ],
  ['the first day of a period', [], period('2026-12-05', '2026-12-09'), true, true],
  ['the last day of a period', [], period('2026-12-01', '2026-12-05'), true, true],
  ['a day outside of a period', [], period('2026-12-06', '2026-12-09'), true, false],
  ['a search with another letter case', [edit], search('loja sul'), true, true],
  ['a search by the number of the sale', [], search('v-10'), true, true],
  ['a search for a missing text', [edit], search('Norte'), true, false],
  ['a cancellation in the history', [cancel], history('CANCELAMENTO'), true, true],
  ['a refund in the history without a cancellation', [], history('estorno'), true, false],
  ['the value in the history', [cancel], history('R$ 100'), true, true],
  ['other words in the history', [cancel], history('devolvido'), true, undefined],
  ['installments with the remainder first', [], parcels, [3334, 3333, 3333], true],
  ['installments with the remainder last', [], parcels, [3333, 3333, 3334], true],
  ['installments with a wrong sum', [], parcels, [3333, 3333, 3333], false],
  ['a missing installment', [], parcels, [5000, 5000], false],
]
for (const [name, steps, check, value, allowed] of cases)
  test(`the rules judge ${name}`, () => {
    assert.equal(referenceOf([create, ...steps], check, 'V-104')(value), allowed)
  })

const reading = (change: Partial<CheckReading>): CheckReading => ({
  label: 'V-104, saldo',
  expected: 'R$ 0',
  observed: 'R$ 0',
  expectedAllowed: true,
  observedAllowed: true,
  ...change,
})

test('a difference between two values that the rules accept proves nothing', () => {
  const both = supportOf([reading({ observed: 'R$ 1' })])
  assert.equal(both.unsupported, true)
  assert.match(both.caution ?? '', /também aceitam o valor obtido/)
  assert.deepEqual(supportOf([reading({ observed: 'R$ 1', observedAllowed: false })]), {})
  assert.deepEqual(supportOf([reading({})]), {})
})

const verifies = (program: CaseProgram, sentence: string) =>
  missingFor([program], sentence).length === 0

/** Steps and checks that show what every ticket of the catalog asks. */
const phone = 'Loja Sul (11) 4000-1234 ramal 27'
const every = {
  steps: [create, { ...edit, note: phone }, send, cancel],
  checks: [
    { ...count('refund-count'), expected: 1 },
    balance(0),
    history('estorno'),
    history('cancelamento'),
    period('2026-12-05', '2026-12-05'),
    search('loja sul'),
    search('LOJA SUL'),
    { ...count('receipt-count'), expected: 1 },
    { check: 'installments' as const, sale, expected: [3334, 3333, 3333] },
    { check: 'note' as const, sale, expected: phone },
  ],
}

/** The value is also in the line of the sale, and no check reads the line of the refund alone. */
const undemonstrable = /histórico informa/

test('every approved rule and criterion of the catalog can be verified by some check', () => {
  for (const { number, criteria } of catalog.tickets) {
    const approved = catalog.rules(number).filter((rule) => rule.state === 'approved')
    for (const sentence of [...criteria, ...approved.map((rule) => rule.text)]) {
      assert.equal(verifies(every, sentence), !undemonstrable.test(sentence), sentence)
      const state = { check: 'sale-state', sale, expected: 'cancelled' } as const
      assert.equal(verifies({ ...every, checks: [state] }, sentence), false, sentence)
    }
  }
  assert.equal(verifies(every, 'Uma frase sobre outro assunto.'), false)
})

test('an event that the rule mentions has to happen in the case', () => {
  const kept = 'Editar a observação não muda o saldo da venda.'
  const check = balance(10_000)
  assert.equal(verifies({ steps: [create], checks: [check] }, kept), false)
  assert.equal(verifies({ steps: [create, edit], checks: [check] }, kept), true)
  const refund = 'O saldo da venda volta a zero depois do estorno.'
  assert.equal(verifies({ steps: [create, edit], checks: [check] }, refund), false)
})
