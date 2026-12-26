import type { DatabaseSync } from 'node:sqlite'

import { readerOf } from './laboratory-reader.js'
import { nextId, transaction } from './laboratory-store.js'
import type { BaseName, LabOperation, LabReceipt, Sale } from './model.js'
import { money } from './money.js'

/** Where and when one write happens. */
export interface Write {
  db: DatabaseSync
  base: BaseName
  key: string
  time: string
}
type Of<K extends LabOperation['kind']> = Extract<LabOperation, { kind: K }>

/** Find a sale or refuse the operation. */
export function needSale(db: DatabaseSync, base: BaseName, id: string): Sale {
  const sale = readerOf(db, base).sale(id)
  if (!sale) throw new Error(`Unknown sale: ${id}`)
  return sale
}

/** Store the receipt under the operation key. Call it inside the transaction of the effect. */
function record(write: Write, sale: string, text: string): LabReceipt {
  const { db, base, key, time } = write
  db.prepare('INSERT INTO operations VALUES(?,?,?,?,?)').run(base, key, sale, time, text)
  return { key, sale, time, text }
}

function note(write: Write, sale: string, text: string): void {
  write.db.prepare('INSERT INTO history VALUES(?,?,?,?)').run(write.base, sale, write.time, text)
}

function movement(write: Write, sale: Pick<Sale, 'id' | 'payment'>, cents: number): void {
  const { db, base, time } = write
  db.prepare('INSERT OR IGNORE INTO movements VALUES(?,?,?,?,?,?)').run(
    base,
    nextId(db, 'M'),
    sale.id,
    sale.payment,
    cents,
    time,
  )
}

/** Record a receipt for a request that changes nothing. */
export function acknowledge(write: Write, sale: string, text: string): LabReceipt {
  return transaction(write.db, () => record(write, sale, text))
}

/** Create a paid sale with its payment movement. */
export function createSale(write: Write, operation: Of<'create-sale'>): LabReceipt {
  const { cents, installments, date } = operation
  if (!Number.isInteger(cents) || cents <= 0) throw new Error('Invalid value')
  if (!Number.isInteger(installments) || installments < 1) throw new Error('Invalid installments')
  const { db, base } = write
  return transaction(db, () => {
    const sale = { id: nextId(db, 'V'), payment: nextId(db, 'P') }
    db.prepare("INSERT INTO sales VALUES(?,?,?,?,?,?,'','paid')").run(
      base,
      sale.id,
      sale.payment,
      cents,
      installments,
      date,
    )
    movement(write, sale, cents)
    note(write, sale.id, `Venda de ${money(cents)} registrada.`)
    return record(write, sale.id, `Venda ${sale.id} registrada.`)
  })
}

/** Accept a refund request in the local gateway. The balance takes one credit per payment. */
export function applyCancel(write: Write, id: string): LabReceipt {
  const { db, base, time } = write
  return transaction(db, () => {
    const sale = needSale(db, base, id)
    const refund = nextId(db, 'E')
    db.prepare('INSERT INTO refunds VALUES(?,?,?,?,?)').run(
      base,
      refund,
      sale.payment,
      sale.cents,
      time,
    )
    movement(write, sale, -sale.cents)
    if (sale.state === 'paid') note(write, sale.id, 'Cancelamento da venda registrado.')
    db.prepare("UPDATE sales SET state='cancelled' WHERE base=? AND id=?").run(base, sale.id)
    note(write, sale.id, `Solicitação de estorno ${refund} de ${money(sale.cents)} registrada.`)
    return record(write, sale.id, `Cancelamento registrado. Solicitação de estorno ${refund}.`)
  })
}

/** Change the note of a sale. */
export function editNote(write: Write, operation: Of<'edit-note'>): LabReceipt {
  const { db, base } = write
  return transaction(db, () => {
    const sale = needSale(db, base, operation.sale)
    db.prepare('UPDATE sales SET note=? WHERE base=? AND id=?').run(operation.note, base, sale.id)
    note(write, sale.id, 'Observação alterada.')
    return record(write, sale.id, 'Observação salva.')
  })
}

/** Send the receipt of a sale. */
export function sendReceipt(write: Write, operation: Of<'send-receipt'>): LabReceipt {
  const { db, base, time } = write
  return transaction(db, () => {
    const sale = needSale(db, base, operation.sale)
    db.prepare('INSERT INTO receipts VALUES(?,?,?,?)').run(base, nextId(db, 'C'), sale.id, time)
    note(write, sale.id, 'Comprovante enviado.')
    return record(write, sale.id, 'Comprovante enviado.')
  })
}
