/* Texts derived from the proofs, such as a source analysis or a draft of the delivery. */
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

import { Refusal } from '../missions/model.js'
import type { ProofArea } from './model.js'
import { digestOf } from './vault-files.js'

const MAX_BYTES = 2 * 1024 * 1024
const keyShape = /^[A-Za-z0-9][\w.-]{0,119}$/

function checkKey(key: string): void {
  if (!keyShape.test(key)) throw new Error('Invalid document key')
}

/** Small documents by area and key, each one with its digest. */
export class VaultDocuments {
  private readonly db: DatabaseSync

  constructor(folder: string) {
    this.db = new DatabaseSync(join(folder, 'documents.db'))
    try {
      this.db.exec('PRAGMA busy_timeout=3000')
      this.db.exec(
        'CREATE TABLE IF NOT EXISTS documents(area TEXT, key TEXT, body TEXT, digest TEXT, PRIMARY KEY(area,key))',
      )
    } catch (error) {
      this.db.close()
      throw error
    }
  }

  /** Write a document, replacing the one with the same key. */
  keep(area: ProofArea, key: string, body: string): void {
    checkKey(key)
    if (Buffer.byteLength(body) > MAX_BYTES)
      throw new Refusal('O conteúdo passou do limite de 2 MB.')
    this.db
      .prepare('INSERT OR REPLACE INTO documents VALUES(?,?,?,?)')
      .run(area, key, body, digestOf(body))
  }

  /** Read a document. One that was changed outside of the vault is refused. */
  recall(area: ProofArea, key: string): string | undefined {
    checkKey(key)
    const row = this.db
      .prepare('SELECT body,digest FROM documents WHERE area=? AND key=?')
      .get(area, key)
    if (!row) return undefined
    const body = String(row.body)
    if (digestOf(body) !== row.digest)
      throw new Refusal('Este registro mudou fora do cofre e não será usado.')
    return body
  }

  /** Keys of an area, in alphabetical order. */
  keys(area: ProofArea): string[] {
    return this.db
      .prepare('SELECT key FROM documents WHERE area=? ORDER BY key')
      .all(area)
      .map((row) => String(row.key))
  }

  close(): void {
    this.db.close()
  }
}
