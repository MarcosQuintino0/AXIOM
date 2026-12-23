import { discoverApi } from '../../api/discovery.js'
import type { MaintenanceContext } from '../model.js'
import { compareText } from '../view.js'

export type Discovery = Awaited<ReturnType<typeof discoverApi>>
export type Discovered = Discovery['operations'][number]
type Link = MaintenanceContext['requirements']['operations'][number]

/** Everything that points at one endpoint, or at one ID that has no known endpoint. */
export interface OperationGroup {
  endpoint: string | null
  ids: Set<string>
  discovered: Discovered[]
  links: Link[]
}

/** Parameter spelling differs between sources: {id}, :id and {reservaId} are the same place. */
export const canonical = (endpoint: string) =>
  endpoint.replace(/\/(?:\{[^/{}]+\}|:[a-zA-Z_]\w*)(?=\/|$)/gu, '/{}')

/** Read the declared inventory, or nothing when the request names none. */
export async function discoverFor(context: MaintenanceContext, grants: string[]) {
  const { inventory, catalog } = context.request
  if (!inventory) return null
  const args = [inventory, ...(catalog ? ['--catalog', catalog] : []), ...grants]
  return discoverApi(context.root, args)
}

/** Union of discovered, linked and risk operations, ordered by their key. */
export function operationGroups(
  context: MaintenanceContext,
  discovery: Discovery | null,
): OperationGroup[] {
  const groups = new Map<string, OperationGroup>()
  const group = (key: string, endpoint: string | null) => {
    const found = groups.get(key) ?? { endpoint, ids: new Set(), discovered: [], links: [] }
    groups.set(key, found)
    return found
  }
  for (const item of discovery?.operations ?? [])
    group(canonical(item.operation), item.operation).discovered.push(item)
  const linked = new Set<string>()
  for (const link of context.requirements.operations) {
    const found = group(canonical(link.endpoint), link.endpoint)
    found.links.push(link)
    found.ids.add(link.id)
    linked.add(link.id)
  }
  for (const { id } of context.operations) if (!linked.has(id)) group('id:' + id, null).ids.add(id)
  return [...groups.entries()]
    .sort(([left], [right]) => compareText(left, right))
    .map(([, value]) => value)
}
