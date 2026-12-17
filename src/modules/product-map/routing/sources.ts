import type { RouteSource } from '../../../context/knowledge/routes.js'
import type { ProductInput } from '../../../contracts/product-map.js'
import { requireThat as check } from '../../../core/shared/assertions.js'
import { digest } from '../../../core/shared/hash.js'
import { sameDelivery } from '../engine/delivery.js'
import { readMapJson } from '../files.js'
import { catalogFields, fields, label, parseCatalog } from '../validation.js'
import type { RoutingCatalog, RoutingManifest } from './manifest.js'

/** A catalog read once from disk, pinned to the digest of its exact UTF-8 text. */
export interface LoadedCatalog {
  grant: RoutingCatalog
  content: string
  raw: Record<string, unknown>
  catalog: ProductInput
}

function failure(grant: RoutingCatalog): Error {
  // File system and JSON diagnostics may quote paths or private text.
  return new Error('Routing catalog ' + grant.id + ' is unavailable or invalid')
}

async function readText(root: string, grant: RoutingCatalog) {
  let text: string | undefined
  try {
    await readMapJson(root, grant.path, (value) => {
      text = value
      return null
    })
  } catch {
    throw failure(grant)
  }
  check(text !== undefined, 'Routing catalog was not read')
  return text
}

/** Hash one declared catalog without parsing it. */
async function hashCatalog(root: string, grant: RoutingCatalog): Promise<RouteSource> {
  return { catalog: grant.alias, content: digest(await readText(root, grant)) }
}

/** Hash every declared catalog sequentially so each file is read and held one at a time. */
export async function hashCatalogs(root: string, manifest: RoutingManifest) {
  const sources: RouteSource[] = []
  for (const grant of manifest.catalogs) sources.push(await hashCatalog(root, grant))
  return sources
}

function parseLoaded(grant: RoutingCatalog, text: string) {
  let decoded: unknown
  try {
    decoded = JSON.parse(text)
  } catch {
    throw failure(grant)
  }
  const raw = fields(decoded, catalogFields)
  return { raw, catalog: parseCatalog(raw) }
}

/** Read, hash and parse one catalog, requiring the exact declared delivery and scope file. */
export async function loadCatalog(
  root: string,
  manifest: RoutingManifest,
  grant: RoutingCatalog,
): Promise<LoadedCatalog> {
  const text = await readText(root, grant)
  const { raw, catalog } = parseLoaded(grant, text)
  check(sameDelivery(catalog.delivery, manifest.delivery), 'Catalog delivery mismatch')
  check(raw.knowledge !== undefined, 'Knowledge configuration is required for routing')
  const config = fields(raw.knowledge, 'scopeFile references')
  check(label(config.scopeFile) === manifest.scopeFile, 'Knowledge scope file mismatch')
  return { grant, content: digest(text), raw, catalog }
}
