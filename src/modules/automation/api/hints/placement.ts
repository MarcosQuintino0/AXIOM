import type { ApiOperation, InventoryItem } from '../../../product-map/inventory/types.js'
import type { RouteHint } from './types.js'

export type Operation = InventoryItem & ApiOperation

export interface PlacedOperation {
  key: string
  source: Operation & {
    declaredOperation?: string
    resolvedOperation?: string
    unresolvedPrefix?: string
  }
}

function position(sourceId: string, line: number | undefined, method: string | null) {
  return JSON.stringify([sourceId, line, method])
}

function keyed(method: string, path: string) {
  return method + ' ' + path
}

/** Name an operation by its proven path, unless a reviewed catalog already uses the written one. */
function place(source: Operation, path: string, reviewed: ReadonlySet<string>): PlacedOperation {
  const declared = keyed(source.method, source.path)
  const resolved = keyed(source.method, path)
  if (declared === resolved) return { key: declared, source }
  return reviewed.has(declared)
    ? { key: declared, source: { ...source, resolvedOperation: resolved } }
    : { key: resolved, source: { ...source, declaredOperation: declared } }
}

function placeItem(source: Operation, matches: RouteHint[], reviewed: ReadonlySet<string>) {
  const paths = [...new Set(matches.flatMap((match) => match.path ?? []))]
  if (paths.length) return paths.map((path) => place(source, path, reviewed))
  const reason = matches[0]?.reason
  return [
    {
      key: keyed(source.method, source.path),
      source: reason ? { ...source, unresolvedPrefix: reason } : source,
    },
  ]
}

function hintedOnly(route: RouteHint): PlacedOperation[] {
  const { sourceId, line, method, path, framework } = route
  if (!method || !path) return []
  const syntax = framework === 'spring' ? 'spring-mapping' : 'python-route'
  const source: Operation = { kind: 'api-operation', sourceId, line, method, path, syntax }
  return [{ key: keyed(method, path), source }]
}

/** Join inventory operations with proven route prefixes without changing the inventory itself. */
export function placeOperations(
  items: readonly InventoryItem[],
  routes: readonly RouteHint[],
  reviewed: ReadonlySet<string>,
): PlacedOperation[] {
  const byPosition = Map.groupBy(routes, (route) =>
    position(route.sourceId, route.line, route.method),
  )
  const used = new Set<RouteHint>()
  const placed = items
    .filter((item): item is Operation => item.kind === 'api-operation')
    .flatMap((item) => {
      const found = byPosition.get(position(item.sourceId, item.line, item.method)) ?? []
      const matches = found.filter((route) => route.declaredPath === item.path)
      matches.forEach((route) => used.add(route))
      return placeItem(item, matches, reviewed)
    })
  return [...placed, ...routes.filter((route) => !used.has(route)).flatMap(hintedOnly)]
}
