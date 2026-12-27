import { createHash } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync, type SQLInputValue, type SQLOutputValue } from 'node:sqlite'

export type Row = Record<string, SQLOutputValue>

/** Control flow that ends or restarts a step. It is never a failure of the laboratory. */
export class Interruption extends Error {}
/** The session that tried to write no longer owns the attempt. */
export class StaleSession extends Interruption {}

/** SHA-256 in hexadecimal. */
export const sha256 = (text: string) => createHash('sha256').update(text).digest('hex')

/*
 * `turns.budgetUsd` is only filled in older records. Their files may also have a `ceilings` table.
 * Both are kept as history and never limit a call.
 */
const schema = `
CREATE TABLE IF NOT EXISTS tickets(id TEXT PRIMARY KEY, number TEXT, sequence INTEGER,
 received TEXT, UNIQUE(number, sequence));
CREATE TABLE IF NOT EXISTS attempts(seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT UNIQUE,
 ticket TEXT, number INTEGER, kind TEXT, origin TEXT, ticketNumber TEXT, version TEXT, base TEXT,
 generation INTEGER, team TEXT, status TEXT, wish TEXT, phase TEXT, outcome TEXT, reason TEXT,
 waiting TEXT, usedMs INTEGER, created TEXT, ended TEXT, review TEXT, session INTEGER,
 lost INTEGER, impact TEXT, done TEXT, UNIQUE(ticket, number));
CREATE TABLE IF NOT EXISTS events(seq INTEGER PRIMARY KEY AUTOINCREMENT, attempt TEXT, time TEXT,
 phase TEXT, source TEXT, text TEXT);
CREATE TABLE IF NOT EXISTS plans(attempt TEXT, version INTEGER, body TEXT,
 PRIMARY KEY(attempt, version));
CREATE TABLE IF NOT EXISTS cases(attempt TEXT, caseId TEXT, position INTEGER, status TEXT,
 note TEXT, salt INTEGER, target INTEGER, review INTEGER, PRIMARY KEY(attempt, caseId));
CREATE TABLE IF NOT EXISTS results(attempt TEXT, caseId TEXT, role TEXT, round INTEGER,
 agent TEXT, status TEXT, evidence TEXT, digest TEXT, time TEXT,
 PRIMARY KEY(attempt, caseId, role, round));
CREATE TABLE IF NOT EXISTS actions(key TEXT PRIMARY KEY, attempt TEXT, intention TEXT,
 state TEXT, receipt TEXT);
CREATE TABLE IF NOT EXISTS reservations(resource TEXT PRIMARY KEY, attempt TEXT);
CREATE TABLE IF NOT EXISTS guidance(seq INTEGER PRIMARY KEY AUTOINCREMENT, attempt TEXT,
 text TEXT, sent TEXT, received TEXT, phase TEXT);
CREATE TABLE IF NOT EXISTS questions(attempt TEXT PRIMARY KEY, state TEXT, answered TEXT);
CREATE TABLE IF NOT EXISTS advice(seq INTEGER PRIMARY KEY AUTOINCREMENT, attempt TEXT,
 kind TEXT, number INTEGER, client TEXT, phase TEXT, state TEXT, text TEXT, time TEXT);
CREATE TABLE IF NOT EXISTS publications(id TEXT PRIMARY KEY, kind TEXT, attempt TEXT,
 ticketNumber TEXT, version TEXT, target TEXT, text TEXT, attachments TEXT, digest TEXT,
 state TEXT, approved TEXT, receipt TEXT, UNIQUE(attempt, kind));
CREATE TABLE IF NOT EXISTS turns(seq INTEGER PRIMARY KEY AUTOINCREMENT, attempt TEXT, kind TEXT,
 number INTEGER, client TEXT, task TEXT, round INTEGER, phase TEXT, state TEXT, text TEXT,
 remark TEXT, failure TEXT, digest TEXT, model TEXT, session TEXT, durationMs INTEGER,
 costUsd REAL, budgetUsd REAL, started TEXT, ended TEXT,
 UNIQUE(attempt, task, kind, number, round));
CREATE TABLE IF NOT EXISTS readings(attempt TEXT PRIMARY KEY, time TEXT);`

/** The durable state of the missions, one SQLite file in the folder of the panel. */
export class Store {
  private readonly db: DatabaseSync
  private readonly lock: DatabaseSync
  private inside = false

  constructor(folder: string) {
    mkdirSync(folder, { recursive: true, mode: 0o700 })
    // Only one queue can own this folder. SQLite releases the lock on process death.
    this.lock = new DatabaseSync(join(folder, 'missions-owner.db'))
    try {
      this.lock.exec('BEGIN EXCLUSIVE')
    } catch (cause) {
      this.lock.close()
      throw new Error(
        'Não foi possível reservar a fila. Confira se outro painel já usa esta pasta.',
        { cause },
      )
    }
    try {
      this.db = new DatabaseSync(join(folder, 'missions.db'))
      this.db.exec('PRAGMA busy_timeout=3000')
      this.db.exec(schema)
    } catch (error) {
      this.lock.close()
      throw error
    }
  }

  run(sql: string, ...values: SQLInputValue[]): number {
    return Number(this.db.prepare(sql).run(...values).changes)
  }

  get(sql: string, ...values: SQLInputValue[]): Row | undefined {
    return this.db.prepare(sql).get(...values)
  }

  all(sql: string, ...values: SQLInputValue[]): Row[] {
    return this.db.prepare(sql).all(...values)
  }

  /** Run `work` atomically. A nested call joins the outer transaction. */
  transaction<T>(work: () => T): T {
    if (this.inside) return work()
    this.db.exec('BEGIN IMMEDIATE')
    this.inside = true
    try {
      const result = work()
      this.db.exec('COMMIT')
      return result
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    } finally {
      this.inside = false
    }
  }

  /** A transaction of a worker. It throws `StaleSession` when another session took over. */
  owned<T>(attempt: string, session: number, work: () => T): T {
    return this.transaction(() => {
      const row = this.get('SELECT session FROM attempts WHERE id=?', attempt)
      if (Number(row?.session) !== session) throw new StaleSession()
      return work()
    })
  }

  close(): void {
    this.db.close()
    this.lock.close()
  }
}
