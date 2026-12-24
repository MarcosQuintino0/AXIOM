import { arrayOf, isRecord, requireThat as check } from '../../core/shared/assertions.js'
import { digest } from '../../core/shared/hash.js'
import { dependencyOrder, fingerprint, retain, retireOpposed } from './merge.js'
import { purgePlans } from './plan-store.js'
import { purgeRoutes } from './route-table.js'
import { type ProductStore, savePolicy } from './store.js'
import type { Snapshot } from './types.js'
import { day, identifiers, parseItem } from './validation.js'

function isDigest(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f0-9]{64}$/.test(value)
}

function records(store: ProductStore, hashes: string[], version: string) {
  const find = store.db.prepare('SELECT body FROM items WHERE hash=?')
  const items = hashes.map((hash) => {
    const body = find.get(hash)?.body
    check(typeof body === 'string' && digest(body) === hash, 'Damaged knowledge record')
    const item = parseItem(JSON.parse(body))
    check(item.version === version && fingerprint(item) === hash, 'Inconsistent knowledge record')
    return item
  })
  return dependencyOrder(items)
}

function decode(store: ProductStore, row: Record<string, unknown>): Snapshot {
  const { version, revision, data, seal } = row
  check(
    typeof version === 'string' &&
      typeof revision === 'number' &&
      Number.isSafeInteger(revision) &&
      revision > 0,
    'Invalid snapshot identity',
  )
  check(typeof data === 'string' && digest(data) === seal, 'Damaged knowledge snapshot')
  const raw: unknown = JSON.parse(data)
  check(
    isRecord(raw) &&
      raw.owner === store.owner &&
      raw.version === version &&
      raw.revision === revision,
    'Mismatched knowledge snapshot',
  )
  check(arrayOf(raw.hashes, isDigest) && raw.hashes.length <= 10000, 'Invalid knowledge references')
  return {
    version,
    revision,
    asOf: day(raw.asOf),
    items: records(store, raw.hashes, version),
    removed: identifiers(raw.removed),
    unavailable: identifiers(raw.unavailable),
  }
}

/** Read prior revisions in order, up to the requested collection date. */
export function snapshots(store: ProductStore, version: string, asOf?: string) {
  const query = store.db.prepare('SELECT * FROM history WHERE version=? ORDER BY revision')
  const result: Snapshot[] = []
  for (const row of query.iterate(version)) {
    const snapshot = decode(store, row)
    if (!asOf || snapshot.asOf <= asOf) result.push(snapshot)
  }
  return result
}

/** Normal updates only need the latest revision of the target version. */
export function latest(store: ProductStore, version: string) {
  const row = store.db
    .prepare('SELECT * FROM history WHERE version=? ORDER BY revision DESC LIMIT 1')
    .get(version)
  return row ? decode(store, row) : undefined
}

function payload(store: ProductStore, snapshot: Snapshot) {
  const { version, revision, asOf, items, removed, unavailable } = snapshot
  const hashes = items.map(fingerprint)
  return JSON.stringify({
    owner: store.owner,
    version,
    revision,
    asOf,
    hashes,
    removed,
    unavailable,
  })
}

function persist(store: ProductStore, snapshot: Snapshot) {
  const { db } = store
  const data = payload(store, snapshot)
  db.prepare('INSERT OR REPLACE INTO history VALUES (?,?,?,?)').run(
    snapshot.version,
    snapshot.revision,
    data,
    digest(data),
  )
}

/** Repeated synchronizations reuse the current revision and immutable item bodies. */
export function commitSnapshot(store: ProductStore, next: Snapshot, prior: Snapshot | undefined) {
  if (
    prior &&
    payload(store, { ...next, revision: prior.revision, asOf: prior.asOf }) ===
      payload(store, prior)
  )
    return prior
  const known = new Set(prior?.items.map(fingerprint))
  const insert = store.db.prepare('INSERT OR IGNORE INTO items VALUES (?,?)')
  const find = store.db.prepare('SELECT body FROM items WHERE hash=?')
  for (const item of next.items) {
    const hash = fingerprint(item)
    if (known.has(hash)) continue
    const body = JSON.stringify(item)
    const inserted = insert.run(hash, body)
    // A returning item may reference an old body outside the verified head.
    check(
      inserted.changes === 1 || find.get(hash)?.body === body,
      'Damaged historical knowledge record',
    )
  }
  persist(store, next)
  return next
}

/**
 * Purge revoked sources and the approvals that a purged dependency would leave unopposed. A
 * snapshot also answers later dates, so scheduled refutations count and only expired ones do not.
 */
function withoutRevocations(snapshot: Snapshot, revoked: Set<string>) {
  const permitted = (source: string) => !revoked.has(source)
  const items = retireOpposed(
    snapshot.items,
    retain(snapshot.items, (item) => permitted(item.source)),
    (item) => permitted(item.source) && (item.validTo ?? snapshot.asOf) >= snapshot.asOf,
  )
  return {
    ...snapshot,
    items,
    removed: snapshot.removed.filter(permitted),
    unavailable: snapshot.unavailable.filter(permitted),
  }
}

/** Purge the transitive closure in all revisions before deleting unreferenced bodies. */
export function revoke(store: ProductStore, sources: string[]) {
  if (sources.every((source) => store.revoked.has(source))) return
  for (const source of sources) store.revoked.add(source)
  savePolicy(store)
  const kept = new Set<string>()
  const changedHeads = new Map<string, Snapshot>()
  const rows = store.db.prepare('SELECT * FROM history ORDER BY version,revision').all()
  for (const row of rows) {
    const prior = decode(store, row)
    const filtered = withoutRevocations(prior, store.revoked)
    for (const item of filtered.items) kept.add(fingerprint(item))
    if (payload(store, filtered) !== payload(store, prior)) {
      persist(store, filtered)
      changedHeads.set(filtered.version, filtered)
    } else changedHeads.delete(filtered.version)
  }
  // Invalidate consumers that key a derived index by product version and head revision.
  for (const head of changedHeads.values()) persist(store, { ...head, revision: head.revision + 1 })
  // Handoffs never outlive the rule or decision content they were recorded against.
  purgePlans(store.db, kept)
  purgeRoutes(store.db)
  const remove = store.db.prepare('DELETE FROM items WHERE hash=?')
  for (const { hash } of store.db.prepare('SELECT hash FROM items').all()) {
    check(isDigest(hash), 'Invalid stored digest')
    if (!kept.has(hash)) remove.run(hash)
  }
}
