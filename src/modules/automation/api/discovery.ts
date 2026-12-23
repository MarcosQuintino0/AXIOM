import type { MapRow } from '../../../contracts/product-map.js'
import { requireThat as check } from '../../../core/shared/assertions.js'
import { scanProduct } from '../../product-map/catalog.js'
import { sameDelivery } from '../../product-map/engine/delivery.js'
import { buildProductReport } from '../../product-map/engine/index.js'
import { readMapJson, relativeSource, sourceRoots } from '../../product-map/files.js'
import { resolveProductCatalog } from '../../product-map/index.js'
import { strictJson } from '../json.js'
import { inspectContracts } from './contract.js'
import { readCodeHints } from './hints/index.js'
import { type PlacedOperation, placeOperations } from './hints/placement.js'

function action(row: MapRow) {
  if (row.authority !== 'approved') return 'clarify'
  if (row.execution === 'failed' || row.execution === 'unstable') return 'investigate'
  if (row.mode === 'manual') return 'manual'
  if (!row.covered) return 'review-gap'
  return row.execution === 'passed' ? 'check-equivalence' : 'rerun'
}

function coverage(rows: MapRow[]) {
  return rows.map((row) => ({
    criterion: row.id,
    revision: row.revision,
    expected: row.expected,
    source: row.source,
    authority: row.authority,
    module: row.module,
    risk: row.risk,
    execution: row.execution,
    covered: row.covered,
    action: action(row),
    bindings: row.tests.filter((test) => test.credited).map((test) => test.id),
  }))
}

function canonical(operation: string) {
  // Parameter spelling may differ between an OpenAPI path and a literal server route.
  return operation.replace(/\/(?:\{[^/{}]+\}|:[a-zA-Z_][a-zA-Z_0-9]*)(?=\/|$)/gu, '/{}')
}

function summarize(
  placed: PlacedOperation[],
  rows: MapRow[],
  hints: ReturnType<typeof inspectContracts>,
) {
  const signals = Map.groupBy(placed, (item) => item.key)
  const mapped = Map.groupBy(rows, (row) => row.operation)
  const keys = new Set([...signals.keys(), ...mapped.keys()])
  const names = [...keys].filter((key): key is string => key !== undefined).sort()
  const aliases = Map.groupBy(names, canonical)
  return {
    operations: names.map((operation) => {
      const sources = (signals.get(operation) ?? []).map((item) => item.source)
      const criteria = coverage(mapped.get(operation) ?? [])
      return {
        operation,
        sources: sources.map((source) => ({
          ...source,
          constraints: hints(source.sourceId, source.path, source.method),
        })),
        criteria,
        possibleAliases: aliases.get(canonical(operation))?.filter((name) => name !== operation),
        needsRuleDiscovery: criteria.length === 0,
        missingFromInventory: sources.length === 0,
      }
    }),
    unassigned: coverage(mapped.get(undefined) ?? []),
  }
}

async function resolveMap(root: string, file: string, roots: Map<string, string>) {
  const raw = await readMapJson(root, file, strictJson)
  const result = await resolveProductCatalog(root, raw, roots)
  const { backend } = buildProductReport(result.input)
  const rows = backend.modules.flatMap((module) => module.areas.flatMap((area) => area.rows))
  const { input, ...review } = result
  return { rows, delivery: input.delivery, review }
}

/** Join inventory candidates to reviewed backend effects without granting coverage or executing code. */
export async function discoverApi(root: string, args: string[]) {
  const [manifest, ...rest] = args
  check(manifest, 'Expected api discover SOURCES.json [--catalog FILE.json] [alias=path ...]')
  const withCatalog = rest[0] === '--catalog'
  const catalog = withCatalog ? relativeSource(rest[1]) : undefined
  const roots = sourceRoots(rest.slice(withCatalog ? 2 : 0))
  let hints = inspectContracts([])
  let codeHints = readCodeHints([])
  const scan = await scanProduct(root, relativeSource(manifest), roots, {
    parse: strictJson,
    inspect(sources) {
      hints = inspectContracts(sources)
      codeHints = readCodeHints(sources)
    },
  })
  const map = catalog ? await resolveMap(root, catalog, roots) : undefined
  if (map)
    check(sameDelivery(scan.delivery, map.delivery), 'API inventory and catalog delivery differ')
  const { items, sources, limitations } = scan.inventory
  const rows = map?.rows ?? []
  const reviewed = new Set(rows.flatMap((row) => row.operation ?? []))
  return {
    schemaVersion: 1,
    delivery: scan.delivery,
    sources,
    unavailable: scan.unavailable,
    limitations,
    inventoryScope: scan.scope,
    catalogReview: map?.review ?? null,
    ...summarize(placeOperations(items, codeHints.routes, reviewed), rows, hints),
    codeHints,
    context: items.filter(
      (item) => item.kind !== 'api-operation' && item.kind !== 'screen' && item.kind !== 'route',
    ),
  }
}
