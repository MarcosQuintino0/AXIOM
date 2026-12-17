import { type KnowledgeScope, readKnowledgeScope } from '../../../context/knowledge/index.js'
import type { Delivery } from '../../../contracts/product-map.js'
import { requireThat as check } from '../../../core/shared/assertions.js'
import { digest } from '../../../core/shared/hash.js'
import { readMapJson, relativeSource } from '../files.js'
import { choice, entries, fields, label, parseDelivery } from '../validation.js'

/** Operator mode explicitly granted by the manifest. It selects a command, not an identity. */
export type RoutingAccess = 'rebuild' | 'read' | 'recover'

/** One granted catalog: a nonpersonal alias and its declared relative JSON path. */
export interface RoutingCatalog {
  id: string
  path: string
  /** SHA-256 of the alias; the only catalog identity handed to the store. */
  alias: string
}

/** Validated operator scope for the routing index. */
export interface RoutingManifest {
  access: RoutingAccess
  scopeFile: string
  delivery: Delivery
  catalogs: RoutingCatalog[]
}

const maxCatalogs = 64
const catalogId = /^[a-z0-9]+(?:[-_.][a-z0-9]+)*$/

function parseCatalogGrant(value: unknown) {
  const raw = fields(value, 'id path')
  const id = label(raw.id, 64)
  check(catalogId.test(id), 'Expected a lowercase nonpersonal catalog ID')
  const path = relativeSource(raw.path)
  check(path.endsWith('.json'), 'Expected a JSON catalog path')
  return { id, path, alias: digest(id) }
}

function distinctGrants(catalogs: readonly RoutingCatalog[]) {
  const ids = new Set(catalogs.map((row) => row.id))
  const paths = new Set(catalogs.map((row) => row.path.replace(/\\/g, '/').toLowerCase()))
  check(ids.size === catalogs.length, 'Duplicate catalog ID')
  check(paths.size === catalogs.length, 'Duplicate catalog path')
}

/** Parse the closed routing manifest; no catalog or knowledge file is opened here. */
function parseManifest(value: unknown, expected: RoutingAccess): RoutingManifest {
  const raw = fields(value, 'schema blind access scopeFile delivery catalogs')
  check(raw.schema === 1, 'Expected routing manifest schema 1')
  check(raw.blind === false, 'Blind or unspecified manifests cannot use the routing index')
  const access = choice(raw.access, ['rebuild', 'read', 'recover'])
  check(access === expected, 'Routing manifest access does not grant this command')
  if (access === 'recover') {
    check(raw.catalogs === undefined, 'Recovery is scoped to the product store, omit catalogs')
    return {
      access,
      scopeFile: label(raw.scopeFile),
      delivery: parseDelivery(raw.delivery),
      catalogs: [],
    }
  }
  check(
    Array.isArray(raw.catalogs) && raw.catalogs.length >= 1,
    'Expected 1 to 64 routing catalogs',
  )
  const catalogs = entries(raw.catalogs, parseCatalogGrant, maxCatalogs)
  distinctGrants(catalogs)
  return {
    access,
    scopeFile: label(raw.scopeFile),
    delivery: parseDelivery(raw.delivery),
    catalogs,
  }
}

/** Read the manifest file and parse it for the requested command mode. */
export async function readManifest(root: string, file: string, expected: RoutingAccess) {
  return parseManifest(await readMapJson(root, relativeSource(file)), expected)
}

/** Read the explicit knowledge grant and require it to match the declared delivery. */
export function readRoutingScope(root: string, manifest: RoutingManifest): KnowledgeScope {
  const scope = readKnowledgeScope(root, manifest.scopeFile)
  const { organization, product, version } = manifest.delivery
  check(scope.blind === false, 'Blind scopes cannot use the routing index')
  check(
    scope.organization === organization && scope.product === product && scope.version === version,
    'Knowledge scope mismatch',
  )
  return scope
}

/** Canonical delivery digest shared by rebuild and lookup. */
export function deliveryDigest(delivery: Delivery) {
  return digest(JSON.stringify(parseDelivery(delivery)))
}

/** Route key of one criterion revision; never stores the identifier itself. */
export function routeKey(criterion: string, revision: string) {
  return digest(JSON.stringify([criterion, revision]))
}
