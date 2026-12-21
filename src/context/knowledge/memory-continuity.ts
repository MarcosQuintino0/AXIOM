import { requireThat as check } from '../../core/shared/assertions.js'
import { canonicalId } from './memory-ledger.js'
import { productKey } from './memory-parse.js'
import type {
  ComponentVersion,
  MemoryEntry,
  MemoryFact,
  MemoryLedger,
  ProductRef,
} from './memory-types.js'
import { memoryView } from './memory-view.js'
import { day, identifier, object, versionLabel } from './validation.js'

/** A lead to recheck, not a confirmation; `source` backs the fact, not its confirmation. */
interface ContinuityReference {
  id: string
  component: string
  key: string
  expected: string
  source: MemoryFact['source']
}

/** `recheck` holds ids from `references`, while `revalidate` holds keys from the request. */
interface ContinuityPath {
  id: string
  recheck: string[]
  revalidate: string[]
}

/** Advisory projection of memory; `paths` omits requested paths without a linked note. */
export interface ContinuityProjection {
  product: ProductRef
  delivery: string
  asOf: string
  notice: string
  references: ContinuityReference[]
  paths: ContinuityPath[]
}

/** Portuguese caveat shipped in every projection so consumers do not read it as a verdict. */
export const continuityNotice =
  'Data declarada em asOf. Confira recheck na fonte atual. Investigue revalidate e itens omitidos do zero. Pistas sem veredito.'

interface RequestedPath {
  id: string
  component: string
  keys: string[]
}

interface ContinuityRequest {
  product: ProductRef
  delivery: string
  asOf: string
  paths: RequestedPath[]
}

/** A view entry with every latest revision behind it. */
interface Candidate {
  entry: MemoryEntry
  heads: MemoryFact[]
}

function name(value: unknown, label: string): string {
  check(identifier(value), `Invalid continuity ${label}`)
  return value
}

function parseProduct(value: unknown): ProductRef {
  const raw = object(value, ['organization', 'scope', 'product'])
  return {
    organization: name(raw.organization, 'organization'),
    scope: name(raw.scope, 'scope'),
    product: name(raw.product, 'product'),
  }
}

function parsePath(value: unknown): RequestedPath {
  const raw = object(value, ['id', 'component', 'keys'])
  const id = name(raw.id, 'path')
  const component = name(raw.component, 'component')
  const list: unknown = raw.keys
  check(
    Array.isArray(list) && list.length >= 1 && list.length <= 6,
    'Each continuity path needs 1 to 6 keys',
  )
  const keys = Array.from(list, (key: unknown) => name(key, 'key'))
  check(new Set(keys).size === keys.length, 'Duplicate continuity key')
  return { id, component, keys }
}

function parsePaths(value: unknown): RequestedPath[] {
  check(
    Array.isArray(value) && value.length >= 1 && value.length <= 12,
    'Continuity needs 1 to 12 paths',
  )
  const paths = Array.from(value, parsePath)
  check(new Set(paths.map((path) => path.id)).size === paths.length, 'Duplicate continuity path')
  return paths
}

function parseRequest(value: unknown): ContinuityRequest {
  const raw = object(value, ['product', 'delivery', 'asOf', 'paths'])
  return {
    product: parseProduct(raw.product),
    delivery: versionLabel(raw.delivery),
    asOf: day(raw.asOf),
    paths: parsePaths(raw.paths),
  }
}

// The view shows a single body of a tied revision, so the other heads come from the ledger.
function headsOf(ledger: MemoryLedger, entry: MemoryEntry, asOf: string): MemoryFact[] {
  if (!entry.pending.includes('conflicting-revision')) return [entry.fact]
  return ledger.facts.filter(
    (fact) =>
      fact.recordedOn <= asOf &&
      fact.revision === entry.fact.revision &&
      canonicalId(ledger, fact.id) === entry.fact.id,
  )
}

function candidatesByKey(ledger: MemoryLedger, asOf: string) {
  const byKey = new Map<string, Candidate[]>()
  for (const entry of memoryView(ledger, asOf).entries) {
    const heads = headsOf(ledger, entry, asOf)
    check(
      heads.every((fact) => fact.class !== 'conflict' || fact.claim),
      'Unscoped memory conflict',
    )
    const keys = new Set(heads.flatMap((fact) => (fact.claim ? [fact.claim.key] : [])))
    for (const key of keys) byKey.set(key, [...(byKey.get(key) ?? []), { entry, heads }])
  }
  return byKey
}

function disputed({ entry }: Candidate) {
  return (
    entry.fact.class === 'conflict' ||
    entry.pending.includes('divergent') ||
    entry.pending.includes('conflicting-revision')
  )
}

// The view accepts an unregistered component; a reference requires a known current version.
function registered(ledger: MemoryLedger, pin: ComponentVersion) {
  const known = ledger.components.filter((component) => component.id === pin.id)
  return known.length === 1 && known[0]?.version === pin.version
}

function toReference(ledger: MemoryLedger, delivery: string, { entry }: Candidate) {
  const { fact, trusted } = entry
  const { claim, component, source } = fact
  const pins = [component, ...(fact.dependsOn ?? [])]
  if (!claim || !trusted || fact.delivery !== delivery) return []
  if (!pins.every((pin) => registered(ledger, pin))) return []
  return [
    {
      id: fact.id,
      component: component.id,
      key: claim.key,
      expected: claim.value,
      source: { id: source.id, kind: source.kind, revision: source.revision },
    },
  ]
}

function selectLink(
  ledger: MemoryLedger,
  delivery: string,
  candidates: Candidate[],
  { component, key }: { component: string; key: string },
) {
  const linked = candidates.filter(({ heads }) =>
    heads.some((fact) => fact.claim?.key === key && fact.component.id === component),
  )
  if (!linked.length) return undefined
  if (candidates.some(disputed)) return 'pending'
  const eligible = linked.flatMap((candidate) => toReference(ledger, delivery, candidate))
  return eligible.sort((left, right) => (left.id < right.id ? -1 : 1))[0] ?? 'pending'
}

function projectPaths(ledger: MemoryLedger, request: ContinuityRequest) {
  const byKey = candidatesByKey(ledger, request.asOf)
  const references = new Map<string, ContinuityReference>()
  const paths: ContinuityPath[] = []
  for (const { id, component, keys } of request.paths) {
    const path: ContinuityPath = { id, recheck: [], revalidate: [] }
    for (const key of keys) {
      const chosen = selectLink(ledger, request.delivery, byKey.get(key) ?? [], { component, key })
      if (!chosen) continue
      if (chosen === 'pending') path.revalidate.push(key)
      else {
        references.set(chosen.id, chosen)
        path.recheck.push(chosen.id)
      }
    }
    if (path.recheck.length || path.revalidate.length) paths.push(path)
  }
  return { references: [...references.values()], paths }
}

/**
 * Point each requested path at remembered notes worth rechecking on the current source. A key is
 * referenced only by a trusted, undisputed fact of the same delivery whose components are all
 * registered at the pinned versions; otherwise it is listed to revalidate. Keys and paths without
 * a linked note are omitted. Pure: neither the ledger nor the request is mutated, and the result
 * is not a verdict.
 *
 * @throws When the request is not the closed contract (1 to 12 paths with unique ids, each with 1
 * to 6 unique keys), or when the request or any ledger fact belongs to another product.
 *
 * @example
 * continuity(ledger, {
 *   product: { organization: 'acme', scope: 'billing', product: 'shop' },
 *   delivery: '2.0',
 *   asOf: '2026-01-15',
 *   paths: [{ id: 'checkout', component: 'api', keys: ['fee'] }],
 * })
 */
export function continuity(ledger: MemoryLedger, request: unknown): ContinuityProjection {
  const parsed = parseRequest(request)
  const key = productKey(parsed.product)
  check(
    productKey(ledger.product) === key &&
      ledger.facts.every((fact) => productKey(fact.product) === key),
    'Continuity cannot use memory of another product',
  )
  const { product, delivery, asOf } = parsed
  return { product, delivery, asOf, notice: continuityNotice, ...projectPaths(ledger, parsed) }
}
