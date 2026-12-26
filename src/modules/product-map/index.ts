import type { MapLayer, ProductInput, ReportScope } from '../../contracts/product-map.js'
import { requireThat as check } from '../../core/shared/assertions.js'
import { digest } from '../../core/shared/hash.js'
import { refreshCatalog, scanProduct } from './catalog.js'
import { appendSessions, applyKnowledge, applyReferencedKnowledge } from './connections.js'
import { buildProductReport } from './engine/index.js'
import { manifestBytes, publishMap, readMapJson, relativeSource, sourceRoots } from './files.js'
import { isPlanMode, planCommand } from './handoff/index.js'
import { queryCriterion } from './query.js'
import {
  type LookupResult,
  type RebuildResult,
  type RecoveryResult,
  routingCommand,
} from './routing/index.js'
import { printProductMap, renderProductMap } from './ui/index.js'
import { catalogFields, fields, parseCatalog } from './validation.js'
import { queryWork, type WorkAnswer } from './work.js'

export { requiredResponseField, requiredResponseFields } from './equivalence.js'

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

/** Validate the whole catalog, then import sessions only for the criteria kept by `authorize`. */
async function resolveCatalog(
  root: string,
  value: unknown,
  roots: Map<string, string>,
  authorize: typeof applyKnowledge,
) {
  const raw = fields(value, catalogFields)
  const catalog = parseCatalog(raw)
  const authorized = authorize(root, catalog, raw.knowledge)
  const scoped = await appendSessions(root, authorized, raw.sessions, catalog)
  const { input, changes, scope } = await refreshCatalog(root, roots, scoped, raw.inventory)
  const withheld = catalog.criteria.length - scoped.criteria.length
  const duplicateCount = Array.isArray(raw.observations)
    ? raw.observations.length - catalog.observations.length
    : 0
  return { input, changes, scope, withheld, duplicateCount }
}

/** Resolve the same authority, recorded sessions and inventory for the map and its consumers. */
export function resolveProductCatalog(root: string, value: unknown, roots: Map<string, string>) {
  return resolveCatalog(root, value, roots, applyKnowledge)
}

/** Resolve only criteria with an authorized reference; `withheld` counts all the others. */
function resolveWorkCatalog(root: string, value: unknown, roots: Map<string, string>) {
  return resolveCatalog(root, value, roots, applyReferencedKnowledge)
}

/** Read-only query of one reviewed criterion; it never exports a report or writes state. */
async function criterionCommand(root: string, [map, request, ...grants]: string[]) {
  check(
    map && request,
    'Expected product-map criterion MAP.json REQUEST.json [alias=directory ...]',
  )
  return queryCriterion(root, relativeSource(map), relativeSource(request), sourceRoots(grants))
}

/** Read-only search for existing work about a topic, without knowing criterion IDs. */
async function workCommand(root: string, [map, request, ...grants]: string[]) {
  check(map && request, 'Expected product-map work MAP.json REQUEST.json [alias=directory ...]')
  const files = {
    root,
    map: relativeSource(map),
    request: relativeSource(request),
    roots: sourceRoots(grants),
  }
  return queryWork(files, resolveWorkCatalog)
}

/** Export modes write only new, isolated QA snapshots. */
async function exportCommand(root: string, [mode, path, ...grants]: string[]) {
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

type CriterionResult = Awaited<ReturnType<typeof queryCriterion>>
type ExportResult = Awaited<ReturnType<typeof exportCommand>>
type PlanResult = Awaited<ReturnType<typeof planCommand>>
type CommandResult =
  | ExportResult
  | CriterionResult
  | WorkAnswer
  | PlanResult
  | LookupResult
  | RebuildResult
  | RecoveryResult

/** Read-only query of one reviewed criterion. */
export function productMapCommand(
  root: string,
  args: ['criterion', ...string[]],
): Promise<CriterionResult>
/** Read-only search for existing work about a topic of the exact delivery. */
export function productMapCommand(root: string, args: ['work', ...string[]]): Promise<WorkAnswer>
/** Opt-in handoff of one planned risk; only plan-record writes, and only to the plan store. */
export function productMapCommand(
  root: string,
  args: ['plan-preview' | 'plan-record' | 'plans', ...string[]],
): Promise<PlanResult>
/** Authorize journal recovery separately from lookup or rebuild. */
export function productMapCommand(
  root: string,
  args: ['index-recover', ...string[]],
): Promise<RecoveryResult>
/** Resolve one criterion from the permitted reviewed catalogs. */
export function productMapCommand(
  root: string,
  args: ['lookup', ...string[]],
): Promise<LookupResult>
/** Replace the private catalog index for this delivery in one transaction. */
export function productMapCommand(
  root: string,
  args: ['index-rebuild', ...string[]],
): Promise<RebuildResult>
/** Scan, render and PDF modes write only new, isolated QA snapshots. */
export function productMapCommand(
  root: string,
  args: ['scan' | 'render' | 'pdf', ...string[]],
): Promise<ExportResult>
/** Standalone workspace command dispatched from untyped CLI arguments. */
export function productMapCommand(root: string, args: string[]): Promise<CommandResult>
export function productMapCommand(root: string, args: string[]): Promise<CommandResult> {
  const [mode, ...rest] = args
  if (mode === 'criterion') return criterionCommand(root, rest)
  if (mode === 'work') return workCommand(root, rest)
  if (mode === 'index-rebuild' || mode === 'index-recover' || mode === 'lookup')
    return routingCommand(root, mode, rest)
  if (isPlanMode(mode)) return planCommand(root, mode, rest)
  return exportCommand(root, args)
}
