import assert from 'node:assert/strict'
import { test } from 'node:test'

import type { CaseTools, Movement, Refund, Sale } from '../../src/modules/axiom/missions/model.js'
import { refundCases } from '../../src/modules/axiom/missions/scenarios-refund.js'

const asked = '2026-12-20T10:00:00.000Z'
const sale: Sale = {
  id: 'V-1',
  payment: 'P-1',
  cents: 15_000,
  date: '2026-12-20',
  note: '',
  state: 'cancelled',
  installments: [{ number: 1, cents: 15_000 }],
}

/** What the laboratory answers after the cancellation of a sale of R$ 150. */
interface Records {
  /** Value of each refund request. */
  requests?: number[]
  /** Value of each credit, as a positive number. */
  credits?: number[]
  askedAt?: string
  creditedAt?: string
}

function toolsFor(records: Records): CaseTools {
  const { requests = [15_000], credits = [15_000], askedAt = asked, creditedAt = asked } = records
  const refunds = requests.map((cents, index): Refund => ({
    id: `E-${index + 1}`,
    payment: sale.payment,
    cents,
    time: askedAt,
  }))
  const movement = (cents: number, index: number, time: string): Movement => ({
    id: `M-${index}`,
    sale: sale.id,
    payment: sale.payment,
    cents,
    time,
  })
  const movements = [
    movement(sale.cents, 0, asked),
    ...credits.map((cents, index) => movement(-cents, index + 1, creditedAt)),
  ]
  return {
    lab: {
      sale: () => sale,
      refunds: () => refunds,
      movements: () => movements,
      history: () => [],
      salesBetween: () => [],
      search: () => [],
      receipts: () => [],
    },
    act: (step, writes) =>
      Promise.resolve(
        writes.map((write, index) => ({
          key: `${step}-${index}`,
          sale: sale.id,
          time: asked,
          text: write.kind,
        })),
      ),
  }
}

function run(id: string, records: Records = {}) {
  const found = refundCases.find((item) => item.spec.id === id) ?? assert.fail(id)
  return found.run(toolsFor(records))
}

test('the concurrent scenario passes with one full request and one full credit', async () => {
  const evidence = await run('CT-06')

  assert.equal(evidence.matches, true)
  assert.equal(evidence.observed, '1 solicitação de R$ 150')
  assert.equal(evidence.timeline[2]?.text, 'Um crédito de R$ 150.')
})

const concurrentFailures: [string, Records, string, string][] = [
  [
    'a partial request and credit',
    { requests: [10_000], credits: [10_000] },
    '1 solicitação de R$ 100, com 1 crédito de R$ 100',
    'Um crédito de R$ 100.',
  ],
  [
    'a partial request with a full credit',
    { requests: [10_000] },
    '1 solicitação de R$ 100',
    'Um crédito de R$ 150.',
  ],
  [
    'a full request with a partial credit',
    { credits: [10_000] },
    '1 solicitação de R$ 150, com 1 crédito de R$ 100',
    'Um crédito de R$ 100.',
  ],
  [
    'a full request without a credit',
    { credits: [] },
    '1 solicitação de R$ 150, sem crédito',
    'Nenhum crédito.',
  ],
  [
    'a full request with two credits',
    { credits: [15_000, 15_000] },
    '1 solicitação de R$ 150, com 2 créditos de R$ 150',
    '2 créditos de R$ 150.',
  ],
  [
    'two requests of different values',
    { requests: [15_000, 10_000] },
    '2 solicitações de R$ 150 e R$ 100',
    'Um crédito de R$ 150. Não há prova de dois créditos.',
  ],
  [
    'a negative request',
    { requests: [-15_000] },
    '1 solicitação de -R$ 150',
    'Um crédito de R$ 150.',
  ],
  ['no request', { requests: [] }, 'Nenhuma solicitação', 'Um crédito de R$ 150.'],
]
for (const [title, records, observed, credit] of concurrentFailures) {
  test(`the concurrent scenario fails and shows the values read with ${title}`, async () => {
    const evidence = await run('CT-06', records)

    assert.equal(evidence.matches, false)
    assert.equal(evidence.expected, '1 solicitação de R$ 150')
    assert.equal(evidence.observed, observed)
    assert.equal(evidence.timeline[2]?.text, credit)
  })
}

test('the refund and balance scenarios show every value read', async () => {
  const refund = await run('CT-01', { requests: [15_000, 10_000] })
  const balance = await run('CT-02', { credits: [15_000, 10_000] })
  const missing = await run('CT-02', { credits: [] })

  assert.equal(refund.matches, false)
  assert.equal(refund.observed, '2 solicitações de R$ 150 e R$ 100')
  assert.equal(balance.matches, false)
  assert.equal(balance.observed, 'Saldo -R$ 100, com 2 créditos de R$ 150 e R$ 100')
  assert.equal(missing.matches, false)
  assert.equal(missing.observed, 'Saldo R$ 150, sem crédito')
})

for (const creditedAt of [asked, '2026-12-21T10:00:00.000Z']) {
  test(`the deadline scenario passes with a credit at ${creditedAt}`, async () => {
    const evidence = await run('CT-05', { creditedAt })

    assert.equal(evidence.matches, true)
    assert.equal(evidence.observed, 'Crédito registrado dentro de 24 horas')
    assert.equal(evidence.inconclusive, undefined)
  })
}

const late = '2026-12-21T10:00:00.001Z'
const early = '2026-12-20T09:59:59.999Z'
const deadlineFailures: [string, Records, string][] = [
  [
    'a credit after 24 hours',
    { creditedAt: late },
    `Crédito registrado depois de 24 horas: solicitação em ${asked} e crédito em ${late}`,
  ],
  [
    'a credit before the request',
    { creditedAt: early },
    `Crédito registrado antes da solicitação: solicitação em ${asked} e crédito em ${early}`,
  ],
  ['no credit', { credits: [] }, 'Nenhum crédito registrado'],
  ['no request', { requests: [] }, 'Crédito registrado sem solicitação de estorno'],
]
for (const [title, records, observed] of deadlineFailures) {
  test(`the deadline scenario fails and says why with ${title}`, async () => {
    const evidence = await run('CT-05', records)

    assert.equal(evidence.matches, false)
    assert.equal(evidence.observed, observed)
    assert.equal(evidence.inconclusive, undefined)
  })
}

for (const records of [{ creditedAt: '' }, { askedAt: 'invalid' }]) {
  test(`the deadline scenario concludes nothing from ${JSON.stringify(records)}`, async () => {
    const evidence = await run('CT-05', records)

    assert.equal(evidence.matches, false)
    assert.equal(evidence.observed, 'Horário da solicitação ou do crédito ilegível')
    assert.match(evidence.inconclusive ?? '', /horários válidos/)
  })
}
