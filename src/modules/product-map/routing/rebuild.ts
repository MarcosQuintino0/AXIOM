import {
  type KnowledgeScope,
  type KnowledgeView,
  readKnowledge,
} from '../../../context/knowledge/index.js'
import { rebuildRoutes, type RouteBatch } from '../../../context/knowledge/routes.js'
import { requireThat as check } from '../../../core/shared/assertions.js'
import { authorizedCriterion, parseSessions, readKnowledgeReferences } from '../connections.js'
import { deliveryDigest, readManifest, readRoutingScope, routeKey } from './manifest.js'
import { loadCatalog, type LoadedCatalog } from './sources.js'

const maxPerCatalog = 50000
const maxReferences = 200000

/** Public result of a successful rebuild. The fingerprint summarizes; it grants nothing. */
export interface RebuildResult {
  schema: 1
  status: 'indexed'
  catalogs: number
  references: number
  fingerprint: string
}

function samePin(left: KnowledgeView, right: KnowledgeView) {
  return left.revision === right.revision && left.asOf === right.asOf
}

/** Route every referenced criterion whose live reviewed rule is visible; refuse broken links. */
function catalogBatch(
  root: string,
  loaded: LoadedCatalog,
  pinned: KnowledgeView,
  grantScope: KnowledgeScope,
): RouteBatch {
  const { grant, raw, catalog, content } = loaded
  parseSessions(raw.sessions, catalog)
  const { view, references, scope } = readKnowledgeReferences(root, catalog, raw.knowledge)
  check(
    samePin(view, pinned) && JSON.stringify(scope) === JSON.stringify(grantScope),
    'Knowledge revision changed. Rebuild again.',
  )
  const keys: string[] = []
  for (const row of catalog.criteria) {
    const ref = references.get(row.id)
    if (!ref) continue
    check(
      authorizedCriterion(view, catalog.delivery, ref, row) !== null,
      'Catalog ' + grant.id + ' references an unavailable knowledge rule',
    )
    keys.push(routeKey(row.id, row.revision))
  }
  check(keys.length <= maxPerCatalog, 'Catalog ' + grant.id + ' exceeds the routing limit')
  return { catalog: grant.alias, content, keys }
}

/** Rebuild the private routing index from every declared catalog, or fail without writing. */
export async function rebuildIndex(root: string, manifestFile: string): Promise<RebuildResult> {
  const manifest = await readManifest(root, manifestFile, 'rebuild')
  const scope = readRoutingScope(root, manifest)
  const pinned = readKnowledge(root, scope)
  check(pinned.revision > 0, 'An approved knowledge store is required to build the routing index')
  const batches: RouteBatch[] = []
  let total = 0
  for (const grant of manifest.catalogs) {
    const batch = catalogBatch(root, await loadCatalog(root, manifest, grant), pinned, scope)
    total += batch.keys.length
    check(total <= maxReferences, 'The routing index exceeds the reference limit')
    batches.push(batch)
  }
  const index = {
    delivery: deliveryDigest(manifest.delivery),
    revision: pinned.revision,
    sources: batches.map(({ catalog, content }) => ({ catalog, content })),
  }
  const { references, fingerprint } = rebuildRoutes(root, scope, index, batches)
  return { schema: 1, status: 'indexed', catalogs: batches.length, references, fingerprint }
}
