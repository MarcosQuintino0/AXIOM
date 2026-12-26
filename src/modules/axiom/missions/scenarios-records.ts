/* Scenarios of tickets 4522 to 4530. */
import type { CaseTools, Evidence, Sale } from './model.js'
import { money } from './money.js'
import {
  cancelOnce,
  type CaseDefinition,
  compare,
  paidSale,
  readSale,
  saveNote,
  spec,
} from './scenarios.js'

const acceptance = 'Aceite do chamado'

/** `2026-12-01` as `01/12`. */
const shortDay = (date: string) => date.slice(5).split('-').reverse().join('/')

async function dateFilter(tools: CaseTools): Promise<Evidence> {
  const days = ['2026-11-30', '2026-12-01', '2026-12-05', '2026-12-06']
  const made: Sale[] = []
  for (const [index, date] of days.entries()) {
    const [receipt] = await tools.act(`criar-${index}`, [
      { kind: 'create-sale', cents: 1000, installments: 1, date },
    ])
    made.push(readSale(tools, receipt?.sale ?? ''))
  }
  const listed = tools.lab.salesBetween('2026-12-01', '2026-12-05')
  const ids = new Set(listed.map((sale) => sale.id))
  const found = made.filter((sale) => ids.has(sale.id)).map((sale) => shortDay(sale.date))
  const outside = listed.filter((sale) => sale.date < '2026-12-01' || sale.date > '2026-12-05')
  const observed = `Dias ${found.join(' e ')}, com ${outside.length} fora do período`
  const expected = `Dias ${days.slice(1, 3).map(shortDay).join(' e ')}, com 0 fora do período`
  const [, first] = made
  if (!first) throw new Error('Sale not created')
  return compare(tools, first, expected, observed)
}

const total = (tools: CaseTools, sale: Sale) =>
  tools.lab.movements(sale.id).reduce((sum, movement) => sum + movement.cents, 0)

async function statementTotal(tools: CaseTools): Promise<Evidence> {
  const sale = await paidSale(tools, { cents: 8000 })
  await cancelOnce(tools, sale)
  const observed = `Total do extrato ${money(total(tools, sale))}`
  return compare(tools, sale, 'Total do extrato R$ 0', observed)
}

async function refundMessage(tools: CaseTools): Promise<Evidence> {
  const sale = await paidSale(tools, { cents: 4590 })
  await cancelOnce(tools, sale)
  const refund = tools.lab.refunds(sale.payment)[0]?.id ?? 'sem número'
  const expected = `Solicitação de estorno ${refund} de ${money(sale.cents)} registrada.`
  const line = tools.lab.history(sale.id).find((entry) => entry.text.startsWith('Solicitação'))
  return compare(tools, sale, expected, line?.text ?? 'Nenhum aviso de estorno')
}

async function balanceAfterEdit(tools: CaseTools): Promise<Evidence> {
  const sale = await paidSale(tools, { cents: 12_000 })
  const before = total(tools, sale)
  await saveNote(tools, sale, 'Entregar no balcão')
  const text = (value: number) => `Saldo ${money(value)}`
  return compare(tools, sale, text(before), text(total(tools, sale)))
}

async function keptNote(tools: CaseTools, note: string): Promise<Evidence> {
  const sale = await paidSale(tools)
  await saveNote(tools, sale, note)
  return compare(tools, sale, note, readSale(tools, sale.id).note)
}

async function searchNote(tools: CaseTools, note: string, text: string): Promise<Evidence> {
  const sale = await paidSale(tools)
  await saveNote(tools, sale, note)
  const found = tools.lab.search(text).some((item) => item.id === sale.id)
  const answer = (hit: boolean) =>
    `Busca por "${text}" ${hit ? 'encontra' : 'não encontra'} a venda`
  return compare(tools, sale, answer(true), answer(found))
}

async function sentReceipt(tools: CaseTools): Promise<Evidence> {
  const sale = await paidSale(tools)
  await tools.act('enviar', [{ kind: 'send-receipt', sale: sale.id }])
  const text = (count: number) => `${count} comprovante registrado`
  return compare(tools, sale, text(1), text(tools.lab.receipts(sale.id).length))
}

async function installmentOrder(tools: CaseTools): Promise<Evidence> {
  const sale = await paidSale(tools, { cents: 10_000, installments: 3 })
  const list = (items: Sale['installments']) =>
    items.map((item) => `${item.number}ª ${money(item.cents)}`).join(', ')
  const expected = list([
    { number: 1, cents: 3334 },
    { number: 2, cents: 3333 },
    { number: 3, cents: 3333 },
  ])
  return compare(tools, sale, expected, list(sale.installments))
}

/** Scenarios of the other tickets, by ticket number. */
export const recordCases: ReadonlyMap<string, readonly CaseDefinition[]> = new Map([
  ['4522', [{ spec: spec('CT-01', 'Vendas no período', 'REL-010', acceptance), run: dateFilter }]],
  [
    '4523',
    [
      {
        spec: spec('CT-01', 'Total após cancelamento', 'EXT-003', acceptance),
        loseAnswerAt: 'cancelar',
        run: statementTotal,
      },
    ],
  ],
  [
    '4524',
    [{ spec: spec('CT-01', 'Aviso com o valor', 'MSG-005', acceptance), run: refundMessage }],
  ],
  [
    '4525',
    [
      {
        spec: spec('CT-01', 'Saldo depois da edição', 'FIN-025', acceptance),
        run: balanceAfterEdit,
      },
    ],
  ],
  [
    '4526',
    [
      {
        spec: {
          ...spec('CT-01', 'Telefone com ramal', 'CAD-012', 'Fontes divergentes'),
          question: 'ramal',
        },
        run: (tools: CaseTools) => keptNote(tools, 'Telefone (11) 4000-1234 ramal 27'),
      },
    ],
  ],
  [
    '4527',
    [
      {
        spec: {
          ...spec('CT-01', 'Busca pelo texto igual', 'BUS-001', acceptance),
          priority: 'normal',
        },
        run: (tools: CaseTools) => searchNote(tools, 'Pedido da Loja Norte', 'Loja Norte'),
      },
      {
        spec: spec('CT-02', 'Busca com letras minúsculas', 'BUS-002', acceptance),
        run: (tools: CaseTools) => searchNote(tools, 'Pedido da Loja Sul', 'loja sul'),
      },
    ],
  ],
  ['4528', [{ spec: spec('CT-01', 'Um comprovante', 'DOC-004', acceptance), run: sentReceipt }]],
  ['4529', [{ spec: spec('CT-01', 'Ordem e soma', 'PAR-002', acceptance), run: installmentOrder }]],
  [
    '4530',
    [
      {
        spec: spec('CT-01', 'Texto com acentos', 'OBS-001', acceptance),
        run: (tools: CaseTools) => keptNote(tools, 'Atenção: não dobrar a embalagem às 14h'),
      },
    ],
  ],
])
