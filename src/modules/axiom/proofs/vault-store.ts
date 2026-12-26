/* Database of the vault: proofs, state of each media file, notes and preferences. */
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

import { oneOf } from '../missions/store-decode.js'
import { readProof, type StoredProof } from './decode.js'
import type { MediaState, ProofNote, ProofRun } from './model.js'
import { digestOf } from './vault-files.js'

const schema = `
CREATE TABLE IF NOT EXISTS vault(id INTEGER PRIMARY KEY CHECK(id=1), product TEXT, settings TEXT);
CREATE TABLE IF NOT EXISTS proofs(seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT UNIQUE,
 attempt TEXT, caseId TEXT, role TEXT, round INTEGER, state TEXT, created INTEGER, body TEXT,
 digest TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS one_complete ON proofs(attempt,caseId,role,round)
 WHERE state='complete';
CREATE TABLE IF NOT EXISTS media(id TEXT PRIMARY KEY, proof TEXT, attempt TEXT, bytes INTEGER,
 state TEXT, kind TEXT DEFAULT '');
CREATE TABLE IF NOT EXISTS notes(seq INTEGER PRIMARY KEY AUTOINCREMENT, proof TEXT, time TEXT,
 text TEXT);`

/** A stored proof with what may change after it was written. */
export interface ProofRow {
  /** Undefined when the record no longer matches its digest. */
  proof: StoredProof | undefined
  id: string
  caseId: string
  created: number
}

/** One media file that still occupies space. */
interface StoredFile {
  id: string
  bytes: number
}

const runOf = (run: ProofRun) => [run.attempt, run.caseId, run.role, run.round] as const

function decode(body: string, digest: string): StoredProof | undefined {
  if (digestOf(body) !== digest) return undefined
  try {
    return readProof(body)
  } catch {
    return undefined
  }
}

/** Records of one product. Another product is refused. */
export class VaultStore {
  private readonly db: DatabaseSync

  constructor(folder: string, product: string) {
    mkdirSync(folder, { recursive: true, mode: 0o700 })
    this.db = new DatabaseSync(join(folder, 'proofs.db'))
    try {
      this.db.exec('PRAGMA busy_timeout=3000')
      this.db.exec(schema)
      this.upgrade()
      this.db.prepare("INSERT OR IGNORE INTO vault VALUES(1,?,'')").run(product)
      const owner = this.db.prepare('SELECT product FROM vault').get()?.product
      if (owner !== product) throw new Error('The vault belongs to another product')
    } catch (error) {
      this.db.close()
      throw error
    }
  }

  settings(): string | undefined {
    return String(this.db.prepare('SELECT settings FROM vault').get()?.settings) || undefined
  }

  saveSettings(body: string): void {
    this.db.prepare('UPDATE vault SET settings=?').run(body)
  }

  /** Keep a proof and its files together, or none of them. */
  add(proof: StoredProof, created: number): void {
    const body = JSON.stringify(proof)
    this.db.exec('BEGIN IMMEDIATE')
    try {
      this.db
        .prepare(
          'INSERT INTO proofs(id,attempt,caseId,role,round,state,created,body,digest) VALUES(?,?,?,?,?,?,?,?,?)',
        )
        .run(proof.id, ...runOf(proof), proof.state, created, body, digestOf(body))
      const insert = this.db.prepare("INSERT INTO media VALUES(?,?,?,?,'available',?)")
      for (const media of proof.media)
        insert.run(media.id, proof.id, proof.attempt, media.bytes, media.kind)
      this.db.exec('COMMIT')
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  /** Proofs of an attempt, oldest first. */
  of(attempt: string): ProofRow[] {
    return this.db
      .prepare('SELECT * FROM proofs WHERE attempt=? ORDER BY seq')
      .all(attempt)
      .map((row) => ({
        proof: decode(String(row.body), String(row.digest)),
        id: String(row.id),
        caseId: String(row.caseId),
        created: Number(row.created),
      }))
  }

  /** ID of the complete proof already kept for an execution. */
  completeOf(run: ProofRun): string | undefined {
    const row = this.db
      .prepare(
        "SELECT id FROM proofs WHERE attempt=? AND caseId=? AND role=? AND round=? AND state='complete'",
      )
      .get(...runOf(run))
    return row && String(row.id)
  }

  /** Forget a proof that never supported a result. Its files have to be deleted before. */
  drop(id: string): void {
    this.db.prepare('DELETE FROM media WHERE proof=?').run(id)
    this.db.prepare('DELETE FROM proofs WHERE id=?').run(id)
  }

  /** Attempt that owns a media file, with its state. */
  media(id: string): { attempt: string; proof: string; state: MediaState } | undefined {
    const row = this.db.prepare('SELECT * FROM media WHERE id=?').get(id)
    return (
      row && {
        attempt: String(row.attempt),
        proof: String(row.proof),
        state: oneOf(row.state, ['available', 'expired', 'removed', 'damaged']),
      }
    )
  }

  mark(id: string, state: MediaState): void {
    this.db.prepare('UPDATE media SET state=? WHERE id=?').run(state, id)
  }

  /** Every file that occupies space. */
  files(): StoredFile[] {
    return this.select('1=?', 1)
  }

  filesOf(proof: string): StoredFile[] {
    return this.select('proof=?', proof)
  }

  /** Video and images of an attempt, or of the proofs created until a moment. */
  pictures(of: { attempt: string } | { until: number }): StoredFile[] {
    const kind = "kind<>'trace' AND "
    return 'attempt' in of
      ? this.select(kind + 'attempt=?', of.attempt)
      : this.select(kind + 'proof IN (SELECT id FROM proofs WHERE created<=?)', of.until)
  }

  notes(proof: string): ProofNote[] {
    return this.db
      .prepare('SELECT time,text FROM notes WHERE proof=? ORDER BY seq')
      .all(proof)
      .map((row) => ({ time: String(row.time), text: String(row.text) }))
  }

  addNote(proof: string, { time, text }: ProofNote): void {
    this.db.prepare('INSERT INTO notes(proof,time,text) VALUES(?,?,?)').run(proof, time, text)
  }

  close(): void {
    this.db.close()
  }

  /** A vault made before the kind was a column learns it from its own proofs. */
  private upgrade(): void {
    const columns = this.db.prepare('PRAGMA table_info(media)').all()
    if (columns.some((column) => column.name === 'kind')) return
    this.db.exec('BEGIN IMMEDIATE')
    try {
      this.db.exec("ALTER TABLE media ADD COLUMN kind TEXT DEFAULT ''")
      const update = this.db.prepare('UPDATE media SET kind=? WHERE id=?')
      for (const row of this.db.prepare('SELECT body,digest FROM proofs').all())
        for (const media of decode(String(row.body), String(row.digest))?.media ?? [])
          update.run(media.kind, media.id)
      this.db.exec('COMMIT')
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  private select(where: string, value: string | number): StoredFile[] {
    return this.db
      .prepare(`SELECT id,bytes FROM media WHERE state='available' AND ${where}`)
      .all(value)
      .map((row) => ({ id: String(row.id), bytes: Number(row.bytes) }))
  }
}
