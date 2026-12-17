import { isRecord, requireThat as check } from '../../core/shared/assertions.js'
import { digest } from '../../core/shared/hash.js'
import { storeLocation } from './paths.js'
import { hasRouteTable } from './route-table.js'
import { latest } from './snapshots.js'
import { type ProductStore, withStore } from './store.js'
import type { KnowledgeScope } from './types.js'
import { parseScope } from './validation.js'

/** One declared catalog: SHA-256 of its operator alias and of its raw UTF-8 text. */
export interface RouteSource {
  catalog: string
  content: string
}

/** The exact delivery, knowledge view revision and declared catalogs an index belongs to. */
export interface RouteScope {
  delivery: string
  revision: number
  sources: RouteSource[]
}

/** Eligible route keys of one declared catalog, in any order. */
export interface RouteBatch extends RouteSource {
  keys: string[]
}

/** Lookup result. Catalogs are alias digests for internal routing only. */
export type RouteLookup =
  { status: 'not-indexed' | 'refresh-required' } | { status: 'located'; catalogs: string[] }

interface SealedCatalog extends RouteSource {
  keys: string[]
}

interface SealedRoutes {
  schema: 1
  owner: string
  version: string
  grant: string
  revoked: string
  delivery: string
  revision: number
  references: number
  catalogs: SealedCatalog[]
}

const maxCatalogs = 64
const maxCatalogReferences = 50_000
/** Bound a complete generation, including all authorized catalogs. */
export const maxReferences = 200_000
const table = 'routes'
const payloadFields = [
  'schema',
  'owner',
  'version',
  'grant',
  'revoked',
  'delivery',
  'revision',
  'references',
  'catalogs',
]
const serializedFields = [...payloadFields, 'catalog', 'content', 'keys']

function isDigest(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f0-9]{64}$/.test(value)
}

function isRevision(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
}

function closed(value: unknown, fields: string[]) {
  check(
    isRecord(value) &&
      Object.getPrototypeOf(value) === Object.prototype &&
      Object.keys(value).length === fields.length &&
      fields.every((field) => Object.hasOwn(value, field)),
    'Invalid route fields',
  )
  return value
}

function bounded(value: unknown, limit: number) {
  check(Array.isArray(value) && value.length <= limit, 'Expected a bounded route list')
  const entries: unknown[] = Array.from(value)
  return entries
}

function source(value: unknown): RouteSource {
  const raw = closed(value, ['catalog', 'content'])
  check(isDigest(raw.catalog) && isDigest(raw.content), 'Expected route source digests')
  return { catalog: raw.catalog, content: raw.content }
}

function byCatalog(left: RouteSource, right: RouteSource) {
  return left.catalog < right.catalog ? -1 : left.catalog > right.catalog ? 1 : 0
}

function parseIndex(value: unknown): RouteScope {
  const raw = closed(value, ['delivery', 'revision', 'sources'])
  check(isDigest(raw.delivery), 'Expected a delivery digest')
  check(isRevision(raw.revision), 'Expected a positive knowledge revision')
  const sources = bounded(raw.sources, maxCatalogs).map(source).sort(byCatalog)
  check(sources.length > 0, 'Expected at least one route catalog')
  check(
    new Set(sources.map((entry) => entry.catalog)).size === sources.length,
    'Duplicate route catalog',
  )
  return { delivery: raw.delivery, revision: raw.revision, sources }
}

function ascending(keys: string[]) {
  for (let index = 1; index < keys.length; index++) {
    const previous = keys[index - 1]
    const current = keys[index]
    if (previous === undefined || current === undefined || previous >= current) return false
  }
  return true
}

function parseKeys(value: unknown) {
  const keys = bounded(value, maxCatalogReferences)
  const valid = keys.filter(isDigest)
  check(valid.length === keys.length, 'Expected route key digests')
  valid.sort()
  check(ascending(valid), 'Duplicate route key')
  return valid
}

function parseBatches(index: RouteScope, value: unknown): SealedCatalog[] {
  const entries = bounded(value, maxCatalogs)
  check(entries.length === index.sources.length, 'Route batches must match the declared catalogs')
  const parsed = entries.map((entry) => {
    const raw = closed(entry, ['catalog', 'content', 'keys'])
    return { ...source({ catalog: raw.catalog, content: raw.content }), keys: parseKeys(raw.keys) }
  })
  parsed.sort(byCatalog)
  parsed.forEach((batch, position) => {
    const declared = index.sources[position]
    check(
      declared?.catalog === batch.catalog && declared.content === batch.content,
      'Route batches must match the declared catalogs',
    )
  })
  const total = parsed.reduce((sum, batch) => sum + batch.keys.length, 0)
  check(total <= maxReferences, 'Too many route references')
  return parsed
}

/** Bind the index to the product, version, effective grant and product-wide revocations. */
function binding(store: ProductStore, grant: KnowledgeScope) {
  return {
    owner: store.owner,
    version: digest(JSON.stringify(['version', grant.version])),
    grant: digest(JSON.stringify(['grant', grant.version, grant.asOf, grant.sources])),
    revoked: digest(JSON.stringify(['revoked', [...store.revoked].sort()])),
  }
}

function decodeCatalog(value: unknown): SealedCatalog {
  const raw = closed(value, ['catalog', 'content', 'keys'])
  const keys = bounded(raw.keys, maxCatalogReferences)
  const valid = keys.filter(isDigest)
  check(valid.length === keys.length && ascending(valid), 'Damaged route index')
  return { ...source({ catalog: raw.catalog, content: raw.content }), keys: valid }
}

function parseJson(data: string): unknown {
  try {
    const parsed: unknown = JSON.parse(data)
    return parsed
  } catch {
    throw new Error('Damaged route index')
  }
}

function decodePayload(data: string, delivery: string, owner: string): SealedRoutes {
  const raw = closed(parseJson(data), payloadFields)
  const { version, grant, revoked, revision, references } = raw
  check(raw.schema === 1 && raw.owner === owner && raw.delivery === delivery, 'Damaged route index')
  check(isDigest(version) && isDigest(grant) && isDigest(revoked), 'Damaged route index')
  check(isRevision(revision), 'Damaged route index')
  const catalogs = bounded(raw.catalogs, maxCatalogs).map(decodeCatalog)
  const total = catalogs.reduce((sum, entry) => sum + entry.keys.length, 0)
  check(
    catalogs.length > 0 &&
      ascending(catalogs.map((entry) => entry.catalog)) &&
      references === total &&
      total <= maxReferences,
    'Damaged route index',
  )
  return {
    schema: 1,
    owner,
    version,
    grant,
    revoked,
    delivery,
    revision,
    references: total,
    catalogs,
  }
}

function readRow(store: ProductStore, delivery: string) {
  const rows = store.db
    .prepare(`SELECT delivery,data,seal FROM ${table} WHERE delivery=?`)
    .all(delivery)
  if (!rows.length) return undefined
  const row = rows[0]
  check(rows.length === 1 && row, 'Damaged route index')
  const { data, seal } = row
  check(
    row.delivery === delivery && typeof data === 'string' && digest(data) === seal,
    'Damaged route index',
  )
  return decodePayload(data, delivery, store.owner)
}

function matches(sealed: SealedRoutes, expected: ReturnType<typeof binding>, index: RouteScope) {
  const declared = sealed.catalogs.map(({ catalog, content }) => ({ catalog, content }))
  return (
    sealed.version === expected.version &&
    sealed.grant === expected.grant &&
    sealed.revoked === expected.revoked &&
    sealed.revision === index.revision &&
    JSON.stringify(declared) === JSON.stringify(index.sources)
  )
}

function contains(keys: string[], key: string) {
  let low = 0
  let high = keys.length - 1
  while (low <= high) {
    const middle = (low + high) >> 1
    const candidate = keys[middle]
    if (candidate === key) return true
    if (candidate !== undefined && candidate < key) low = middle + 1
    else high = middle - 1
  }
  return false
}

function locate(
  store: ProductStore,
  grant: KnowledgeScope,
  index: RouteScope,
  key: string,
): RouteLookup {
  if (!hasRouteTable(store.db)) return { status: 'not-indexed' }
  const sealed = readRow(store, index.delivery)
  if (!sealed) return { status: 'not-indexed' }
  // A historical view or any later head, grant or revocation makes the generation stale.
  const head = latest(store, grant.version)
  const current =
    head?.revision === index.revision &&
    head.asOf <= grant.asOf &&
    matches(sealed, binding(store, grant), index)
  if (!current) return { status: 'refresh-required' }
  const catalogs = sealed.catalogs
    .filter((entry) => contains(entry.keys, key))
    .map((entry) => entry.catalog)
  return { status: 'located', catalogs }
}

/**
 * Replace the single route generation of a delivery from live, already verified batches.
 * Requires an existing store whose current head is the indexed revision; never creates one.
 */
export function rebuildRoutes(
  root: string,
  scope: KnowledgeScope,
  index: RouteScope,
  batches: RouteBatch[],
): { references: number; fingerprint: string } {
  const grant = parseScope(scope)
  const declared = parseIndex(index)
  const catalogs = parseBatches(declared, batches)
  check(storeLocation(root, grant, false).exists, 'Route index requires an existing product store')
  const result = withStore(root, grant, true, (store) => {
    const head = latest(store, grant.version)
    check(
      head?.revision === declared.revision && head.asOf <= grant.asOf,
      'Knowledge revision changed. Rebuild the route index again.',
    )
    const references = catalogs.reduce((sum, entry) => sum + entry.keys.length, 0)
    const sealed: SealedRoutes = {
      schema: 1,
      ...binding(store, grant),
      delivery: declared.delivery,
      revision: declared.revision,
      references,
      catalogs,
    }
    // A fixed field order keeps the seal independent of object construction.
    const data = JSON.stringify(sealed, serializedFields)
    const fingerprint = digest(data)
    store.db.exec(
      `CREATE TABLE IF NOT EXISTS ${table} (delivery TEXT PRIMARY KEY, data TEXT NOT NULL, seal TEXT NOT NULL) WITHOUT ROWID`,
    )
    store.db
      .prepare(`INSERT OR REPLACE INTO ${table} VALUES (?,?,?)`)
      .run(declared.delivery, data, fingerprint)
    return { references, fingerprint }
  })
  check(result, 'Unable to open the product store')
  return result
}

/** Locate a route key in the current index without writing; absent stores and tables are not indexed. */
export function lookupRoutes(
  root: string,
  scope: KnowledgeScope,
  index: RouteScope,
  key: string,
): RouteLookup {
  const grant = parseScope(scope)
  const declared = parseIndex(index)
  check(isDigest(key), 'Expected a route key digest')
  return (
    withStore(root, grant, false, (store) => locate(store, grant, declared, key)) ?? {
      status: 'not-indexed',
    }
  )
}

/** Give SQLite an authorized writable open to replay its journal without replacing any index. */
export function recoverRouteStore(root: string, scope: KnowledgeScope) {
  const grant = parseScope(scope)
  check(
    storeLocation(root, grant, false).exists,
    'Route recovery requires an existing product store',
  )
  const verified = withStore(root, grant, true, (store) => {
    check(latest(store, grant.version), 'Version not found after opening the product store')
    return store.db.prepare('PRAGMA quick_check(1)').get()?.quick_check === 'ok'
  })
  check(verified, 'Knowledge store consistency check failed')
}
