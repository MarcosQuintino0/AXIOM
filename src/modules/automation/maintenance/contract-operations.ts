import { isRecord } from '../../../contracts/record.js'
import { httpMethods } from '../../product-map/inventory/text.js'
import { compareText, nameLabel, unionNames } from './contract-changes.js'
import { expand, type Side } from './contract-equal.js'
import type { Operation } from './contract-parameters.js'

/** A declared operation, or a path item or operation that cannot be read. */
export interface Declared extends Operation {
  id: string
  opaque?: unknown
}

/** Operations of one side paired with their counterpart, if any. */
export interface Match {
  before?: Declared
  after?: Declared
}

/** Operation name with safe path text. */
export function operationName({ method, path }: Declared): string {
  return method + ' ' + nameLabel(path)
}

function canonicalPath(path: string): string {
  return path.replace(/\{[^/{}]*\}/gu, '{}')
}

function declaredAt(side: Side, path: string, source: unknown): Declared[] {
  const endpoint = expand(side, source)
  const blank = { path, endpoint: {}, operation: {}, id: '' }
  if (!isRecord(endpoint) || Object.hasOwn(endpoint, '$ref') || Object.hasOwn(endpoint, '$target'))
    return [{ ...blank, method: '*', opaque: source }]
  return httpMethods
    .filter((method) => Object.hasOwn(endpoint, method))
    .map((method) => {
      const operation = endpoint[method]
      const name = method.toUpperCase()
      if (!isRecord(operation) || Object.hasOwn(operation, '$ref'))
        return { ...blank, method: name, opaque: operation }
      const id = typeof operation.operationId === 'string' ? operation.operationId : ''
      return { method: name, path, endpoint, operation, id }
    })
}

/** List the operations of a document in a stable order. */
export function declaredOperations(side: Side, paths: Record<string, unknown>): Declared[] {
  return Object.keys(paths)
    .filter((path) => !path.startsWith('x-'))
    .sort(compareText)
    .flatMap((path) => declaredAt(side, path, paths[path]))
}

type Pools = { before: Set<Declared>; after: Set<Declared>; matches: Match[] }

/** Pair the entries whose key identifies exactly one operation on each side. */
function pairBy(pools: Pools, keyOf: (entry: Declared) => string | undefined): void {
  const group = (entries: Set<Declared>) => Map.groupBy(entries, keyOf)
  const previous = group(pools.before)
  const next = group(pools.after)
  for (const key of unionNames(
    [...previous.keys()].filter((name) => name !== undefined),
    [],
  )) {
    const [before, ...otherBefore] = previous.get(key) ?? []
    const [after, ...otherAfter] = next.get(key) ?? []
    if (!before || !after || otherBefore.length || otherAfter.length) continue
    pools.before.delete(before)
    pools.after.delete(after)
    pools.matches.push({ before, after })
  }
}

/** Without operation ids, one removed and one added method of the same path are one operation. */
function pairByPath(pools: Pools): void {
  const pathOf = (entry: Declared) => canonicalPath(entry.path)
  const previous = Map.groupBy(pools.before, pathOf)
  const next = Map.groupBy(pools.after, pathOf)
  for (const [path, removed] of previous) {
    const added = next.get(path) ?? []
    const [before] = removed
    const [after] = added
    if (removed.length !== 1 || added.length !== 1 || !before || !after) continue
    if ((before.id && after.id) || before.method === '*' || after.method === '*') continue
    pools.before.delete(before)
    pools.after.delete(after)
    pools.matches.push({ before, after })
  }
}

/** Match operations by exact name, renamed template, operation id and finally path. */
export function matchOperations(before: Declared[], after: Declared[]): Match[] {
  const pools: Pools = { before: new Set(before), after: new Set(after), matches: [] }
  pairBy(pools, (entry) => entry.method + ' ' + entry.path)
  pairBy(pools, (entry) => entry.method + ' ' + canonicalPath(entry.path))
  pairBy(pools, (entry) => entry.id || undefined)
  pairByPath(pools)
  return [
    ...pools.matches,
    ...[...pools.before].map((entry) => ({ before: entry })),
    ...[...pools.after].map((entry) => ({ after: entry })),
  ]
}

/** Tell whether two paths differ only in the names of their template parameters. */
export function sameRoute(before: Declared, after: Declared): boolean {
  return canonicalPath(before.path) === canonicalPath(after.path)
}
