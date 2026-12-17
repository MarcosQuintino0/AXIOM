import type { MapLayer, ProductInput, ReportScope } from '../../contracts/product-map.js'
import { requireThat as check } from '../../core/shared/assertions.js'
import { digest } from '../../core/shared/hash.js'
import { refreshCatalog, scanProduct } from './catalog.js'
import { appendSessions, applyKnowledge } from './connections.js'
import { buildProductReport } from './engine/index.js'
import { manifestBytes, publishMap, readMapJson, relativeSource, sourceRoots } from './files.js'
import { printProductMap, renderProductMap } from './ui/index.js'
import { fields, parseCatalog } from './validation.js'

function serialize(value: unknown) {
  return JSON.stringify(value, null, 2) + '\n'
}

function summary(layer: MapLayer) {
  const { modules, ...totals } = layer
  return { ...totals, modules: modules.length }
}

async function exportReport(
  root: string,
  input: ProductInput,
  scope: ReportScope,
  options: { pdf?: boolean; files?: Record<string, string | Buffer> },
) {
  const { pdf, files = {} } = options
  const report = buildProductReport(input)
  if (Object.values(scope).some((count) => count > 0)) report.scope = scope
  files['report.json'] = serialize(report)
  for (const layer of ['frontend', 'backend'] as const) {
    const html = renderProductMap(report, layer)
    files[layer + '.html'] = html
    if (pdf) files[layer + '.pdf'] = await printProductMap(html)
  }
  const output = publishMap(root, report.delivery, files)
  return {
    ...output,
    fingerprint: digest(files['report.json']),
    frontend: summary(report.frontend),
    backend: summary(report.backend),
  }
}

async function draftCatalog(root: string, file: string, roots: Map<string, string>) {
  const { delivery, inventory, unavailable, draft, scope } = await scanProduct(root, file, roots)
  const data = { delivery, ...inventory, unavailable }
  const artifacts = { 'inventory.json': serialize(data), 'draft.json': serialize(draft) }
  check(
    Buffer.byteLength(artifacts['draft.json']) <= manifestBytes,
    'Split the inventory into smaller drafts',
  )
  const output = await exportReport(
    root,
    parseCatalog(draft),
    {
      ...scope,
      withheld: 0,
      changed: 0,
    },
    { files: artifacts },
  )
  return {
    ...output,
    unavailable,
    signals: inventory.items.length,
    partial: inventory.sources
      .filter((item) => item.status !== 'enumerated')
      .map((item) => item.id),
  }
}

/** Resolve the same authority, recorded sessions and inventory for the map and its consumers. */
export async function resolveProductCatalog(
  root: string,
  value: unknown,
  roots: Map<string, string>,
) {
  const raw = fields(
    value,
    'schema delivery criteria bindings observations knowledge sessions inventory',
  )
  const catalog = parseCatalog(raw)
  const authorized = applyKnowledge(root, catalog, raw.knowledge)
  const scoped = await appendSessions(root, authorized, raw.sessions, catalog)
  const { input, changes, scope } = await refreshCatalog(root, roots, scoped, raw.inventory)
  const withheld = catalog.criteria.length - scoped.criteria.length
  const duplicateCount = Array.isArray(raw.observations)
    ? raw.observations.length - catalog.observations.length
    : 0
  return { input, changes, scope, withheld, duplicateCount }
}

/** Standalone workspace command. All output goes to new, isolated QA snapshots. */
export async function productMapCommand(root: string, args: string[]) {
  const [mode, path, ...grants] = args
  check(
    path && (mode === 'scan' || mode === 'render' || mode === 'pdf'),
    'Expected product-map scan|render|pdf FILE.json [alias=directory ...]',
  )
  const file = relativeSource(path)
  const roots = sourceRoots(grants)
  if (mode === 'scan') return draftCatalog(root, file, roots)
  const { input, changes, scope, withheld } = await resolveProductCatalog(
    root,
    await readMapJson(root, file),
    roots,
  )
  const result = await exportReport(
    root,
    input,
    { ...scope, withheld, changed: changes.length },
    { pdf: mode === 'pdf' },
  )
  return { ...result, changes, withheld }
}
