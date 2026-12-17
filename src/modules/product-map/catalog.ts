import { boundedText, scopedPath } from '../../context/safety.js'
import type { Criterion, ProductInput } from '../../contracts/product-map.js'
import { requireThat as check } from '../../core/shared/assertions.js'
import { digest } from '../../core/shared/hash.js'
import { readMapJson, relativeSource } from './files.js'
import { discoverInventory } from './inventory/index.js'
import {
  type InventoryItem,
  type InventorySource,
  inventorySourceKinds,
} from './inventory/types.js'
import {
  choice,
  draftExpectation,
  entries,
  fields,
  label,
  parseDelivery,
  unique,
} from './validation.js'

function declaration(value: unknown) {
  const raw = fields(value, 'id kind path root module')
  const kind = choice(raw.kind, inventorySourceKinds)
  return {
    id: label(raw.id),
    kind,
    path: relativeSource(raw.path),
    root: raw.root === undefined ? null : label(raw.root),
    module: raw.module === undefined ? null : label(raw.module),
  }
}
type Declaration = ReturnType<typeof declaration>

async function readSources(root: string, roots: Map<string, string>, declarations: Declaration[]) {
  const available: InventorySource[] = []
  const unavailable: string[] = []
  let bytes = 0
  for (const spec of declarations) {
    const base = spec.root === null ? root : roots.get(spec.root)
    check(base, 'Missing source directory grant')
    try {
      const content = await boundedText(await scopedPath(base, spec.path), 1024 * 1024)
      bytes += Buffer.byteLength(content)
      available.push({ id: spec.id, kind: spec.kind, path: spec.path, content })
    } catch {
      unavailable.push(spec.id)
    }
    check(bytes <= 32 * 1024 * 1024, 'Split the source inventory into smaller exports')
  }
  return { available, unavailable }
}

function proposal(item: InventoryItem) {
  if (item.kind === 'api-operation')
    return {
      layer: 'backend' as const,
      area: item.operationId?.replace(/\s+/g, ' ').trim() || item.path,
      operation: item.method + ' ' + item.path,
    }
  if (item.kind === 'route') return { layer: 'frontend' as const, area: item.path }
  if (item.kind === 'screen') return { layer: 'frontend' as const, area: item.title }
  return null
}

function candidates(items: InventoryItem[], declarations: Declaration[]): Criterion[] {
  const modules = new Map(declarations.map((spec) => [spec.id, spec.module]))
  const rows = new Map<string, Criterion>()
  for (const item of items) {
    const data = proposal(item)
    if (!data) continue
    const key = [
      modules.get(item.sourceId) ?? [item.sourceId],
      data.layer,
      data.operation ?? data.area,
    ]
    const id = 'draft-' + digest(JSON.stringify(key)).slice(0, 20)
    if (rows.has(id)) continue
    rows.set(id, {
      id,
      revision: 'draft',
      ...data,
      area: data.area.slice(0, 180).trim(),
      module: modules.get(item.sourceId) ?? 'A classificar',
      source: item.sourceId,
      expected: draftExpectation,
      authority: 'candidate',
      mode: 'automated',
      risk: 'medium',
    })
  }
  return [...rows.values()]
}

/** Read declared sources without executing product code or treating a route as a verified rule. */
export async function scanProduct(
  root: string,
  file: string,
  roots: Map<string, string>,
  options?: {
    parse: (text: string) => unknown
    inspect: (sources: readonly InventorySource[]) => void
  },
) {
  const raw = fields(await readMapJson(root, file, options?.parse), 'schema delivery sources')
  check(raw.schema === 1, 'Expected inventory schema 1')
  const delivery = parseDelivery(raw.delivery)
  const declarations = entries(raw.sources, declaration, 2000).sort((left, right) =>
    left.id < right.id ? -1 : 1,
  )
  unique(declarations, 'source')
  const { available, unavailable } = await readSources(root, roots, declarations)
  options?.inspect(available)
  const inventory = discoverInventory(available)
  check(inventory.items.length <= 50000, 'Split the inventory by module before reviewing')
  const fingerprints = new Map(inventory.sources.map((source) => [source.id, source.contentSha256]))
  const baseline = declarations.map((spec) => ({
    ...spec,
    hash: fingerprints.get(spec.id) ?? null,
  }))
  const inventoryRef = { file, baseline }
  const criteria = candidates(inventory.items, declarations)
  const draft = {
    schema: 1 as const,
    delivery,
    criteria,
    bindings: [],
    observations: [],
    inventory: inventoryRef,
  }
  const scope = {
    partial: inventory.sources.filter((item) => item.status === 'partial').length,
    unavailable:
      unavailable.length + inventory.sources.filter((item) => item.status === 'unreadable').length,
  }
  return { delivery, inventory, unavailable, baseline, draft, scope }
}

function priorSource(value: unknown) {
  const raw = fields(value, 'id kind path root module hash')
  const { hash, ...source } = raw
  const spec = declaration({
    ...source,
    root: source.root ?? undefined,
    module: source.module ?? undefined,
  })
  return { ...spec, hash: hash === null ? null : label(hash) }
}

type Fingerprint = ReturnType<typeof priorSource>

function changedScopes(previous: Fingerprint[], current: Fingerprint[], unreadable: string[]) {
  const byId = new Map(current.map((item) => [item.id, item]))
  const changed = new Set<string | null>()
  const sourceIds = new Set<string>()
  const oldIds = unique(previous, 'baseline source')
  for (const old of previous) {
    const next = byId.get(old.id)
    if (old.hash && JSON.stringify(old) === JSON.stringify(next) && !unreadable.includes(old.id))
      continue
    changed.add(old.module)
    if (next) changed.add(next.module)
    sourceIds.add(old.id)
  }
  for (const source of current) {
    if (oldIds.has(source.id)) continue
    changed.add(source.module)
    sourceIds.add(source.id)
  }
  return { changed, sourceIds }
}

/** Recheck all declared files, including additions that do not touch old source text. */
export async function refreshCatalog(
  root: string,
  roots: Map<string, string>,
  input: ProductInput,
  value: unknown,
) {
  if (value === undefined) return { input, changes: [], scope: { unavailable: 0, partial: 0 } }
  const raw = fields(value, 'file baseline')
  const before = entries(raw.baseline, priorSource, 2000)
  const scan = await scanProduct(root, relativeSource(raw.file), roots)
  check(
    JSON.stringify(scan.delivery) === JSON.stringify(input.delivery),
    'Inventory delivery mismatch',
  )
  const unreadable = scan.inventory.sources
    .filter((row) => row.status === 'unreadable')
    .map((row) => row.id)
  const { changed, sourceIds } = changedScopes(before, scan.baseline, unreadable)
  const criteria = input.criteria.map((row) => {
    if (!changed.has(null) && !changed.has(row.module) && !sourceIds.has(row.source)) return row
    return { ...row, authority: 'stale' as const }
  })
  return { input: { ...input, criteria }, changes: [...sourceIds].sort(), scope: scan.scope }
}
