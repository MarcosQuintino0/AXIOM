import type { LabOperation, LabReader, Sale } from '../missions/model.js'
import { money } from '../missions/money.js'
import { outsideGap } from './capture/records.js'
import type { SaleState } from './model.js'
import { protect } from './protect.js'

const amountOf = ({ id, cents, time }: { id: string; cents: number; time: string }) => ({
  id,
  cents,
  time,
})

/** Copy the allowed fields of a sale and of its records. Anything else stays in the laboratory. */
function stateOf(lab: LabReader, sale: Sale): SaleState {
  const { id, payment, cents, date, state } = sale
  return {
    id,
    payment,
    cents,
    date,
    state,
    note: protect(sale.note),
    installments: sale.installments.map((item) => item.cents),
    refunds: lab.refunds(payment).map(amountOf),
    movements: lab.movements(id).map(amountOf),
    history: lab.history(id).map(({ time, text }) => ({ time, text: protect(text) })),
    receipts: lab.receipts(id).map((receipt) => ({ id: receipt.id, time: receipt.time })),
  }
}

/** Read sales now. A sale that does not exist is left out. */
export const readSales = (lab: LabReader, ids: readonly string[]): SaleState[] =>
  [...new Set(ids)].flatMap((id) => {
    const sale = lab.sale(id)
    return sale ? [stateOf(lab, sale)] : []
  })

const localDate = (date: string) => date.split('-').reverse().join('/')

/** Sentence that tells one recorded step. Simultaneous operations are always of the same kind. */
export function describe(operations: readonly LabOperation[]): string {
  const [first] = operations
  if (!first) return 'Nenhuma ação'
  const together =
    operations.length > 1 ? `, ${operations.length} pedidos enviados ao mesmo tempo` : ''
  if (first.kind === 'create-sale') {
    const { cents, installments, date } = first
    const parts = installments === 1 ? '1 parcela' : `${installments} parcelas`
    return `Criar venda de ${money(cents)} em ${parts}, com data ${localDate(date)}${together}`
  }
  const verbs = {
    'cancel-sale': 'Cancelar a venda',
    'edit-note': 'Salvar a observação da venda',
    'send-receipt': 'Enviar o comprovante da venda',
  }
  return `${verbs[first.kind]} ${first.sale}${together}`
}

/** A search made by the scenario. Sales of other tests are counted and never described. */
export interface Query {
  kind: 'search' | 'period'
  label: string
  time: string
  /** Only sales of this execution. */
  sales: SaleState[]
  /** How many of the results belong to other tests. */
  outside: number
}

/** Tells that some results are only counted. Empty when all belong to the execution. */
export const outsideGaps = (queries: readonly Query[]): string[] =>
  queries.some((query) => query.outside > 0) ? [outsideGap] : []

/** The same reader, which remembers each different search and its last answer. */
export function observeReader(
  lab: LabReader,
  clock: () => number,
  owns: (sale: string) => boolean,
) {
  const queries = new Map<string, Query>()
  const remember = (kind: Query['kind'], question: string, found: Sale[]) => {
    const amount = found.length === 1 ? '1 venda encontrada' : `${found.length} vendas encontradas`
    const ids = found.map((sale) => sale.id).filter(owns)
    const outside = found.length - ids.length
    const others = outside > 0 ? `, ${outside} de fora deste teste` : ''
    queries.set(question, {
      kind,
      label: `${protect(question)}: ${amount}${others}`,
      time: new Date(clock()).toISOString(),
      sales: readSales(lab, ids),
      outside,
    })
  }
  const reader: LabReader = {
    ...lab,
    search(text) {
      const found = lab.search(text)
      remember('search', `Buscar por "${text}"`, found)
      return found
    },
    salesBetween(from, to) {
      const found = lab.salesBetween(from, to)
      remember('period', `Listar vendas de ${localDate(from)} a ${localDate(to)}`, found)
      return found
    },
  }
  return { reader, queries: () => [...queries.values()] }
}
