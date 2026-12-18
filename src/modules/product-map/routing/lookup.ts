import {
  type KnowledgeScope,
  type KnowledgeView,
  readKnowledge,
} from '../../../context/knowledge/index.js'
import { lookupRoutes } from '../../../context/knowledge/routes.js'
import { authorizedCriterion, parseSessions, readKnowledgeReferences } from '../connections.js'
import { compareText } from '../engine/delivery.js'
import { sourceRoots } from '../files.js'
import { resolveCriterion } from '../query.js'
import {
  deliveryDigest,
  readManifest,
  readRoutingScope,
  routeKey,
  type RoutingCatalog,
  type RoutingManifest,
} from './manifest.js'
import { readRoutingRequest, type RoutingRequest } from './request.js'
import { hashCatalogs, loadCatalog, type LoadedCatalog } from './sources.js'

type Resolved = NonNullable<Awaited<ReturnType<typeof resolveCriterion>>>
type Proof = Resolved['answer']['proofs'][number]

/** States that never credit a criterion; the operator may still run the direct query. */
interface RoutingState {
  schema: 1
  status: 'not-indexed' | 'refresh-required' | 'unavailable'
}

/** Several live authorized catalogs match; only their count is disclosed. */
interface RoutingAmbiguity {
  schema: 1
  status: 'ambiguous'
  count: number
}

/** The live answer of the single eligible catalog, with explicitly bounded proofs. */
interface RoutingAnswer {
  schema: 1
  status: 'resolved'
  catalog: string
  answer: Resolved['answer']
  omitted: number
}

/**
 * Opt-in outcome read from the one requested granted catalog because the private index was
 * missing. The markers keep a single-source answer distinguishable from a routed one.
 */
type DirectOutcome = (RoutingAnswer | RoutingState) & { index: 'missing'; read: 'direct' }

/** Every public lookup outcome. */
export type LookupResult = RoutingState | RoutingAmbiguity | RoutingAnswer | DirectOutcome

interface Pinned {
  root: string
  manifest: RoutingManifest
  request: RoutingRequest
  scope: KnowledgeScope
  view: KnowledgeView
}

const refresh = 'refresh-required'

function state(status: RoutingState['status']): RoutingState {
  return { schema: 1, status }
}

function sameView(left: KnowledgeView, right: KnowledgeView) {
  return left.revision === right.revision && left.asOf === right.asOf
}

/** Re-read one routed catalog and keep it only if it is unchanged and its rule is live. */
async function liveCandidate(pin: Pinned, grant: RoutingCatalog, content: string) {
  const loaded = await loadCatalog(pin.root, pin.manifest, grant)
  if (loaded.content !== content) return refresh
  const { catalog, raw } = loaded
  const { view, references, scope } = readKnowledgeReferences(pin.root, catalog, raw.knowledge)
  if (!sameView(view, pin.view) || JSON.stringify(scope) !== JSON.stringify(pin.scope))
    return refresh
  const { criterion, revision } = pin.request.criterion
  const declared = catalog.criteria.find((row) => row.id === criterion)
  const ref = declared && references.get(declared.id)
  if (!declared || !ref || declared.revision !== revision) return undefined
  return authorizedCriterion(view, catalog.delivery, ref, declared) ? loaded : undefined
}

async function liveCandidates(
  pin: Pinned,
  located: readonly string[],
  hashed: ReadonlyMap<string, string>,
) {
  const selected = pin.manifest.catalogs.filter(
    (grant) =>
      located.includes(grant.alias) &&
      (pin.request.catalog === undefined || grant.id === pin.request.catalog),
  )
  const visible: LoadedCatalog[] = []
  for (const grant of selected) {
    const content = hashed.get(grant.alias)
    const live = content === undefined ? refresh : await liveCandidate(pin, grant, content)
    if (live === refresh) return refresh
    if (live) visible.push(live)
  }
  return visible
}

/** Canonical proof order: binding, then run, then outcome, by code unit. */
function compareProofs(left: Proof, right: Proof) {
  return (
    compareText(left.binding, right.binding) ||
    compareText(left.run, right.run) ||
    compareText(left.outcome, right.outcome)
  )
}

function bounded(grant: RoutingCatalog, answer: Resolved['answer'], limit: number): RoutingAnswer {
  const proofs = [...answer.proofs].sort(compareProofs)
  const omitted = Math.max(0, proofs.length - limit)
  return {
    schema: 1,
    status: 'resolved',
    catalog: grant.id,
    answer: { ...answer, proofs: proofs.slice(0, limit) },
    omitted,
  }
}

async function resolveLive(
  pin: Pinned,
  loaded: LoadedCatalog,
  roots: Map<string, string>,
): Promise<RoutingAnswer | RoutingState> {
  const { raw, catalog } = loaded
  const sessions = parseSessions(raw.sessions, catalog)
  const request = pin.request.criterion
  const result = await resolveCriterion({ root: pin.root, roots, raw, catalog, sessions, request })
  if (!result) return state('unavailable')
  const pinned =
    sameView(result.view, pin.view) && JSON.stringify(result.scope) === JSON.stringify(pin.scope)
  if (!pinned) return state(refresh)
  return bounded(loaded.grant, result.answer, pin.request.limit)
}

async function locate(pin: Pinned) {
  const sources = await hashCatalogs(pin.root, pin.manifest)
  const index = {
    delivery: deliveryDigest(pin.manifest.delivery),
    revision: pin.view.revision,
    sources,
  }
  const { criterion, revision } = pin.request.criterion
  const found = lookupRoutes(pin.root, pin.scope, index, routeKey(criterion, revision))
  const hashed = new Map(sources.map((source) => [source.catalog, source.content]))
  return { found, hashed }
}

/**
 * Answer from the requested granted catalog only, after the index reported it missing.
 * The same live grant, delivery, authority and proof checks apply; a revoked rule stays unavailable.
 */
async function resolveDirect(
  pin: Pinned,
  hashed: ReadonlyMap<string, string>,
  roots: Map<string, string>,
): Promise<LookupResult> {
  const grant = pin.manifest.catalogs.find((row) => row.id === pin.request.catalog)
  const content = grant && hashed.get(grant.alias)
  if (!grant || content === undefined) return state(refresh)
  const live = await liveCandidate(pin, grant, content)
  if (live === refresh) return state(refresh)
  const result = live ? await resolveLive(pin, live, roots) : state('unavailable')
  if (result.status === refresh) return result
  return { ...result, index: 'missing', read: 'direct' }
}

/** Route one criterion request through the private index and answer it from live evidence. */
export async function lookupIndex(
  root: string,
  manifestFile: string,
  requestFile: string,
  grants: string[],
): Promise<LookupResult> {
  const manifest = await readManifest(root, manifestFile, 'read')
  const request = await readRoutingRequest(root, requestFile, manifest)
  const roots = sourceRoots(grants)
  const scope = readRoutingScope(root, manifest)
  const view = readKnowledge(root, scope)
  if (view.revision < 1) return state('not-indexed')
  const pin = { root, manifest, request, scope, view }
  const { found, hashed } = await locate(pin)
  // Only an absent index admits the opt-in; a stale index never falls back.
  if (found.status === 'not-indexed' && request.directIfMissing)
    return resolveDirect(pin, hashed, roots)
  if (found.status !== 'located') return state(found.status)
  const visible = await liveCandidates(pin, found.catalogs, hashed)
  if (visible === refresh) return state(refresh)
  const [first] = visible
  if (!first) return state('unavailable')
  if (visible.length > 1) return { schema: 1, status: 'ambiguous', count: visible.length }
  return resolveLive(pin, first, roots)
}
