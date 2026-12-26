import { createHash } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'

import { isRecord } from '../../../contracts/record.js'
import { openDatabase } from '../missions/laboratory-store.js'
import { sha256 } from '../missions/store.js'
import type { InvestigationView, PipelineRecord } from './model.js'

/** Most records that one page shows. */
const pageSize = 100

const schema = `
CREATE TABLE IF NOT EXISTS records(kind TEXT, id INTEGER, body TEXT, digest TEXT,
 PRIMARY KEY(kind, id));
CREATE TABLE IF NOT EXISTS evidence(id TEXT PRIMARY KEY, mime TEXT, body BLOB);`

interface Kinds {
  pipeline: PipelineRecord
  investigation: InvestigationView
}

const isPipeline = (value: unknown): value is PipelineRecord =>
  isRecord(value) &&
  typeof value.id === 'number' &&
  typeof value.status === 'string' &&
  Array.isArray(value.tests)

const isInvestigation = (value: unknown): value is InvestigationView =>
  isRecord(value) &&
  typeof value.id === 'string' &&
  typeof value.status === 'string' &&
  isRecord(value.failure) &&
  [value.answers, value.checks, value.events].every(Array.isArray)

/** Fields that every record of a kind has. The digest answers for the rest of the content. */
const shapes: { [K in keyof Kinds]: (value: unknown) => value is Kinds[K] } = {
  pipeline: isPipeline,
  investigation: isInvestigation,
}

/** Reserve the folder without waiting. SQLite releases the lock when the process dies. */
function reserve(folder: string): DatabaseSync {
  const lock = openDatabase(folder, 'failures-owner.db')
  try {
    lock.exec('PRAGMA busy_timeout=0; BEGIN EXCLUSIVE')
    return lock
  } catch (cause) {
    lock.close()
    throw new Error(
      'Não foi possível reservar o laboratório de falhas. Confira se outro painel já usa esta pasta.',
      { cause },
    )
  }
}

/**
 * Pipelines, investigations and screenshots, in one SQLite file of the laboratory. Only one store
 * can own the folder, so whoever has it knows that nothing recorded there is still running.
 */
export class FailureStore {
  private readonly lock: DatabaseSync
  private readonly db: DatabaseSync
  constructor(folder: string) {
    this.lock = reserve(folder)
    try {
      this.db = openDatabase(folder, 'failures.db')
      this.db.exec(schema)
    } catch (error) {
      this.lock.close()
      throw error
    }
  }
  next(kind: keyof Kinds) {
    const row = this.db.prepare('SELECT MAX(id) AS last FROM records WHERE kind=?').get(kind)
    return Number(row?.last ?? 0) + 1
  }
  save<K extends keyof Kinds>(kind: K, id: number, value: Kinds[K]) {
    const body = JSON.stringify(value)
    this.db
      .prepare('INSERT OR REPLACE INTO records VALUES(?,?,?,?)')
      .run(kind, id, body, sha256(body))
  }
  read<K extends keyof Kinds>(kind: K, id: number): Kinds[K] | undefined {
    const row = this.db.prepare('SELECT * FROM records WHERE kind=? AND id=?').get(kind, id)
    return row && this.decode(kind, row)
  }
  /**
   * One page, newest first, of the records before `before`. It leaves older records out, so what is
   * running or already paid is decided with `every` or `investigationOf`.
   */
  list<K extends keyof Kinds>(kind: K, before = Number.MAX_SAFE_INTEGER): Kinds[K][] {
    return this.db
      .prepare('SELECT * FROM records WHERE kind=? AND id<? ORDER BY id DESC LIMIT ?')
      .all(kind, before, pageSize)
      .map((row) => this.decode(kind, row))
  }
  /** All the records of a kind, newest first, read one at a time. */
  *every<K extends keyof Kinds>(kind: K): Generator<Kinds[K], void> {
    // The numbers come first, so the caller may save a record while it goes through them.
    const rows = this.db.prepare('SELECT id FROM records WHERE kind=? ORDER BY id DESC').all(kind)
    for (const { id } of rows) {
      const value = this.read(kind, Number(id))
      if (value) yield value
    }
  }
  /** Newest investigation of one failure, however old it is. */
  investigationOf(failure: string): InvestigationView | undefined {
    const row = this.db
      .prepare(
        `SELECT * FROM records WHERE kind='investigation'
         AND json_extract(body,'$.failure.id')=? ORDER BY id DESC LIMIT 1`,
      )
      .get(failure)
    return row && this.decode('investigation', row)
  }
  /** Only this class writes these rows. The digest shows whether anything changed them later. */
  private decode<K extends keyof Kinds>(kind: K, row: Record<string, unknown>): Kinds[K] {
    const body = String(row.body)
    const value: unknown = JSON.parse(body)
    const hasShape = shapes[kind]
    if (sha256(body) !== row.digest || !hasShape(value))
      throw new Error('Um registro do laboratório de falhas foi alterado fora do painel.')
    return value
  }
  /** Keep a file under the digest of its content. */
  keep(mime: string, body: Buffer) {
    const id = digestOfFile(body)
    this.db.prepare('INSERT OR IGNORE INTO evidence VALUES(?,?,?)').run(id, mime, body)
    return id
  }
  /** A file that no longer matches its digest is not evidence. */
  evidence(id: string) {
    const row = this.db.prepare('SELECT * FROM evidence WHERE id=?').get(id)
    if (!(row?.body instanceof Uint8Array)) return undefined
    const body = Buffer.from(row.body)
    return digestOfFile(body) === id ? { mime: String(row.mime), body } : undefined
  }
  /** Close the records first, so that the next owner never finds them in use. */
  close() {
    this.db.close()
    this.lock.close()
  }
}

const digestOfFile = (body: Buffer) => createHash('sha256').update(body).digest('hex')
