import { DatabaseSync } from 'node:sqlite'

import { isRecord, requireThat as check } from '../../core/shared/assertions.js'
import { digest } from '../../core/shared/hash.js'
import { storeLocation } from './paths.js'
import type { KnowledgeScope } from './types.js'
import { identifiers } from './validation.js'

export interface ProductStore {
  db: DatabaseSync
  owner: string
  revoked: Set<string>
}

function initialize(db: DatabaseSync, owner: string) {
  db.exec(
    'CREATE TABLE meta (id INTEGER PRIMARY KEY, policy TEXT NOT NULL, seal TEXT NOT NULL);' +
      'CREATE TABLE items (hash TEXT PRIMARY KEY, body TEXT NOT NULL) WITHOUT ROWID;' +
      'CREATE TABLE history (version TEXT NOT NULL, revision INTEGER NOT NULL, data TEXT NOT NULL, seal TEXT NOT NULL, PRIMARY KEY(version,revision)) WITHOUT ROWID;',
  )
  savePolicy({ db, owner, revoked: new Set() })
}

/** A revocation applies to the whole product, including its previous versions. */
export function savePolicy({ db, owner, revoked }: ProductStore) {
  const policy = JSON.stringify({ schema: 1, owner, revoked: identifiers([...revoked]) })
  db.prepare('INSERT OR REPLACE INTO meta VALUES (1,?,?)').run(policy, digest(policy))
}

function loadPolicy(db: DatabaseSync, owner: string) {
  const row = db.prepare('SELECT policy,seal FROM meta WHERE id=1').get()
  check(
    typeof row?.policy === 'string' && digest(row.policy) === row.seal,
    'Damaged knowledge policy',
  )
  const policy: unknown = JSON.parse(row.policy)
  check(
    isRecord(policy) && policy.schema === 1 && policy.owner === owner,
    'Knowledge store identity mismatch',
  )
  return new Set(identifiers(policy.revoked))
}

/** Keep policy checks and every read or mutation in the same product transaction. */
export function withStore<T>(
  root: string,
  scope: KnowledgeScope,
  write: boolean,
  action: (store: ProductStore) => T,
) {
  const { file, owner, exists } = storeLocation(root, scope, write)
  if (!write && !exists) return undefined
  const db = new DatabaseSync(file, {
    timeout: 3000,
    readOnly: !write,
    enableDoubleQuotedStringLiterals: false,
  })
  try {
    db.exec('PRAGMA trusted_schema=OFF')
    db.exec(write ? 'PRAGMA secure_delete=ON; BEGIN IMMEDIATE' : 'BEGIN')
    if (!exists && !db.prepare("SELECT 1 FROM sqlite_schema WHERE name='meta'").get()) {
      initialize(db, owner)
      // A rejected first batch must leave an empty, usable schema.
      db.exec('COMMIT; BEGIN IMMEDIATE')
    }
    const result = action({ db, owner, revoked: loadPolicy(db, owner) })
    db.exec('COMMIT')
    return result
  } finally {
    if (db.isTransaction) db.exec('ROLLBACK')
    db.close()
  }
}
