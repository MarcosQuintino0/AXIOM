import type { DatabaseSync, SQLOutputValue } from 'node:sqlite'

import type { BaseName, LabReader, Sale } from './model.js'

type Row = Record<string, SQLOutputValue>

/** Split a value in cents. The remainder goes to the first installments. */
function split(cents: number, count: number): Sale['installments'] {
  const share = Math.floor(cents / count)
  const rest = cents - share * count
  return Array.from({ length: count }, (_, index) => ({
    number: index + 1,
    cents: share + (index < rest ? 1 : 0),
  }))
}

const saleOf = (row: Row): Sale => ({
  id: String(row.id),
  payment: String(row.payment),
  cents: Number(row.cents),
  date: String(row.date),
  note: String(row.note),
  state: row.state === 'cancelled' ? 'cancelled' : 'paid',
  installments: split(Number(row.cents), Number(row.installments)),
})

/** Read only the records stored in one base, in the order in which they were written. */
export function readerOf(db: DatabaseSync, base: BaseName): LabReader {
  const all = (sql: string, ...values: string[]) => db.prepare(sql).all(base, ...values)
  const sales = (where: string, ...values: string[]) =>
    all(`SELECT * FROM sales WHERE base=? AND ${where} ORDER BY rowid`, ...values).map(saleOf)
  return {
    sale: (id) => sales('id=?', id)[0],
    refunds: (payment) =>
      all('SELECT * FROM refunds WHERE base=? AND payment=? ORDER BY rowid', payment).map(
        (row) => ({
          id: String(row.id),
          payment: String(row.payment),
          cents: Number(row.cents),
          time: String(row.time),
        }),
      ),
    movements: (sale) =>
      all('SELECT * FROM movements WHERE base=? AND sale=? ORDER BY rowid', sale).map((row) => ({
        id: String(row.id),
        sale: String(row.sale),
        payment: String(row.payment),
        cents: Number(row.cents),
        time: String(row.time),
      })),
    history: (sale) =>
      all('SELECT * FROM history WHERE base=? AND sale=? ORDER BY rowid', sale).map((row) => ({
        time: String(row.time),
        text: String(row.text),
      })),
    salesBetween: (from, to) => sales('date>=? AND date<=?', from, to),
    // The synthetic product compares the exact letters: the defect of ticket 4527.
    search: (text) => sales('(instr(note,?)>0 OR instr(id,?)>0)', text, text),
    receipts: (sale) =>
      all('SELECT * FROM receipts WHERE base=? AND sale=? ORDER BY rowid', sale).map((row) => ({
        id: String(row.id),
        time: String(row.time),
      })),
  }
}
