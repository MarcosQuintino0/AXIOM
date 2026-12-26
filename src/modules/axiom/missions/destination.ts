import { openDatabase, transaction } from './laboratory-store.js'
import type { Destination, Publication, PublicationKind } from './model.js'

export interface DestinationOptions {
  clock?: () => Date
}

/** Receipt numbers of each kind of text. */
const numbering: Record<PublicationKind, { prefix: string; first: number }> = {
  report: { prefix: 'Z', first: 38 },
  note: { prefix: 'RN', first: 7 },
}

/** Open the fictional destination, which stands for Zoho and the version portal. */
export function openDestination(folder: string, options: DestinationOptions = {}): Destination {
  const db = openDatabase(folder, 'market-destination.db')
  db.exec(`CREATE TABLE IF NOT EXISTS posts(operation TEXT PRIMARY KEY, kind TEXT, ticket TEXT,
 version TEXT, text TEXT, digest TEXT, receipt TEXT, time TEXT)`)
  const clock = options.clock ?? (() => new Date())
  const find = (operation: string) => {
    const row = db.prepare('SELECT receipt,digest FROM posts WHERE operation=?').get(operation)
    return row ? { receipt: String(row.receipt), digest: String(row.digest) } : undefined
  }
  const post = (operation: string, publication: Publication) => {
    const { kind, ticketNumber, version, text, digest } = publication
    const { prefix, first } = numbering[kind]
    const count = db.prepare('SELECT COUNT(*) AS total FROM posts WHERE kind=?').get(kind)
    const receipt = `${prefix}-${String(first + Number(count?.total)).padStart(4, '0')}`
    db.prepare('INSERT INTO posts VALUES(?,?,?,?,?,?,?,?)').run(
      operation,
      kind,
      ticketNumber,
      version,
      text,
      digest,
      receipt,
      clock().toISOString(),
    )
    return { receipt, digest }
  }
  return {
    deliver: (operation, publication) =>
      transaction(db, () => find(operation) ?? post(operation, publication)),
    find,
    close: () => db.close(),
  }
}
