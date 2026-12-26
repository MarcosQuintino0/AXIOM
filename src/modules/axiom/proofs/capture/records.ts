import type { LabReader, Sale } from '../../missions/model.js'
import { protect } from '../protect.js'
import type { Query, SaleRecords } from './model.js'

/** Shown instead of a text that looks private. */
export const hiddenText = '[texto ocultado]'
/** Declares results that belong to other tests, which only their number may describe. */
export const outsideGap =
  'Uma busca do teste também encontrou vendas que não são dele. A prova guarda só a quantidade delas.'

/** What the central mask leaves readable, but a picture must not show. */
const privateText = [
  /[a-z][\w+.-]*:\/\//i,
  /[^\s@]+@[^\s@]+\.[^\s@]+/,
  /\b(?:senha|chave|credencial|segredo|token)\b\s*[:=]/i,
  // Long numbers, with any common separator.
  /(?:\d[ .-]?){12,}\d/,
  // A long run that mixes letters and digits is more likely a key than a word.
  /(?=[\w+/=-]*\d)(?=[\w+/=-]*[a-z])[\w+/=-]{24,}/i,
]

/** Text of a test, or a mask when any part of it looks like a credential or personal data. */
export function publicText(text: string): string {
  const risky = protect(text) !== text || privateText.some((pattern) => pattern.test(text))
  return risky ? hiddenText : text.slice(0, 1000)
}

const entry = ({ id, cents, time }: { id: string; cents: number; time: string }) => ({
  id,
  cents,
  time,
})

/** Copy the records of a sale, field by field. */
export function recordsOf(reader: LabReader, sale: Sale): SaleRecords {
  const movements = reader.movements(sale.id)
  return {
    sale: sale.id,
    payment: sale.payment,
    state: sale.state,
    cents: sale.cents,
    balance: movements.reduce((total, movement) => total + movement.cents, 0),
    date: sale.date,
    installments: sale.installments.map((item) => item.cents),
    note: publicText(sale.note),
    refunds: reader.refunds(sale.payment).map(entry),
    movements: movements.map(entry),
    history: reader.history(sale.id).map(({ time, text }) => ({ time, text: publicText(text) })),
    receipts: reader.receipts(sale.id).map(({ id, time }) => ({ id, time })),
  }
}

/** Answer of a search. Sales of other tests are counted and never identified. */
export function listedOf(found: readonly Sale[], owned: ReadonlySet<string>) {
  const own = found.filter((sale) => owned.has(sale.id))
  return {
    own,
    fields: {
      encontradas: found.length,
      vendas: own.map((sale) => sale.id).join(', '),
      deOutrosTestes: found.length - own.length,
    },
  }
}

/** A search of the scenario and the last answer that it received. */
export interface Reading {
  query: Query
  answer: ReturnType<typeof listedOf>['fields']
}

/** The same reader, which also remembers each different search and period. */
export function watchReader(reader: LabReader, owned: ReadonlySet<string>) {
  const readings = new Map<string, Reading>()
  const remember = (query: Query, found: Sale[]) => {
    readings.set(JSON.stringify(query), { query, answer: listedOf(found, owned).fields })
    return found
  }
  const watched: LabReader = {
    sale: (id) => reader.sale(id),
    refunds: (payment) => reader.refunds(payment),
    movements: (sale) => reader.movements(sale),
    history: (sale) => reader.history(sale),
    receipts: (sale) => reader.receipts(sale),
    search(text) {
      return remember({ kind: 'search', text }, reader.search(text))
    },
    salesBetween(from, to) {
      return remember({ kind: 'period', from, to }, reader.salesBetween(from, to))
    },
  }
  return { reader: watched, readings }
}
