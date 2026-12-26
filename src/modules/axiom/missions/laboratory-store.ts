import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

import type { BaseName, Installation, LabReceipt } from './model.js'

/** Versions that the synthetic laboratory can install. */
export const labVersions: readonly string[] = ['4.18.2', '4.18.3']

/** First number of each identifier. Numbers only grow, even after a base is installed again. */
const firstNumbers = { V: 104, P: 77, E: 41, M: 1, C: 1 }
export type Prefix = keyof typeof firstNumbers

const schema = `
CREATE TABLE IF NOT EXISTS installations(base TEXT PRIMARY KEY, version TEXT, generation INTEGER);
CREATE TABLE IF NOT EXISTS sequences(prefix TEXT PRIMARY KEY, next INTEGER);
CREATE TABLE IF NOT EXISTS sales(base TEXT, id TEXT, payment TEXT, cents INTEGER,
 installments INTEGER, date TEXT, note TEXT, state TEXT, PRIMARY KEY(base,id));
CREATE TABLE IF NOT EXISTS refunds(base TEXT, id TEXT, payment TEXT, cents INTEGER, time TEXT);
CREATE TABLE IF NOT EXISTS movements(base TEXT, id TEXT, sale TEXT, payment TEXT,
 cents INTEGER, time TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS one_credit ON movements(base,payment) WHERE cents<0;
CREATE TABLE IF NOT EXISTS history(base TEXT, sale TEXT, time TEXT, text TEXT);
CREATE TABLE IF NOT EXISTS receipts(base TEXT, id TEXT, sale TEXT, time TEXT);
CREATE TABLE IF NOT EXISTS operations(base TEXT, key TEXT, sale TEXT, time TEXT, text TEXT,
 PRIMARY KEY(base,key));`

/** Run writes as one transaction: all of them are kept, or none. */
export function transaction<T>(db: DatabaseSync, work: () => T): T {
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = work()
    db.exec('COMMIT')
    return result
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

/** Open a SQLite file of the fictional environment, creating its private folder. */
export function openDatabase(folder: string, file: string): DatabaseSync {
  mkdirSync(folder, { recursive: true, mode: 0o700 })
  const db = new DatabaseSync(join(folder, file))
  db.exec('PRAGMA busy_timeout=3000')
  return db
}

/** Open the laboratory database. The first opening installs the first version in both bases. */
export function openStore(folder: string): DatabaseSync {
  const db = openDatabase(folder, 'market-lab.db')
  db.exec(schema)
  for (const base of ['A', 'B'])
    db.prepare('INSERT OR IGNORE INTO installations VALUES(?,?,1)').run(base, '4.18.2')
  for (const [prefix, next] of Object.entries(firstNumbers))
    db.prepare('INSERT OR IGNORE INTO sequences VALUES(?,?)').run(prefix, next)
  return db
}

/** Take the next identifier, such as `V-104`. Call it inside a transaction. */
export function nextId(db: DatabaseSync, prefix: Prefix): string {
  const row = db.prepare('SELECT next FROM sequences WHERE prefix=?').get(prefix)
  db.prepare('UPDATE sequences SET next=next+1 WHERE prefix=?').run(prefix)
  return `${prefix}-${Number(row?.next)}`
}

/** What is installed in a base. */
export function readInstallation(db: DatabaseSync, base: BaseName): Installation {
  const row = db.prepare('SELECT * FROM installations WHERE base=?').get(base)
  if (!row) throw new Error(`Unknown base: ${base}`)
  return { base, version: String(row.version), generation: Number(row.generation) }
}

/** Restore a base and record the new version with a new generation. */
export function reinstall(db: DatabaseSync, base: BaseName, version: string): void {
  const tables = ['sales', 'refunds', 'movements', 'history', 'receipts', 'operations']
  transaction(db, () => {
    for (const table of tables) db.prepare(`DELETE FROM ${table} WHERE base=?`).run(base)
    db.prepare('UPDATE installations SET version=?, generation=generation+1 WHERE base=?').run(
      version,
      base,
    )
  })
}

/** Stored effect of an operation key. */
export function findReceipt(db: DatabaseSync, base: BaseName, key: string): LabReceipt | undefined {
  const row = db.prepare('SELECT * FROM operations WHERE base=? AND key=?').get(base, key)
  if (!row) return undefined
  return { key, sale: String(row.sale), time: String(row.time), text: String(row.text) }
}
