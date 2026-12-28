/**
 * What may leave this computer, by the sources that the person selected. The local reading uses
 * more than this: the contract, the server code, the knowledge base and the tickets stay here.
 */
import { discoverInventory } from '../../product-map/inventory/index.js'
import { readRoutes } from './area-routes.js'
import type { Area, Case, CoverageMap } from './model.js'
import { isScreenSource } from './screen-source.js'
import type { SourceFile } from './sources.js'

type Picked = Pick<CoverageMap, 'picked'>

const screenScripts = new WeakMap<SourceFile, boolean>()

/** A script with a route of the server is server code, even when it also has a screen or a cookie. */
function declaresOnlyScreens(file: SourceFile) {
  if (file.kind === 'script') {
    if (/\.(?:py|java)$/i.test(file.path) || !isScreenSource(file)) return false
    if (!readRoutes(file.content, file.path).routes.some((route) => route.drawn)) return false
  }
  const { items } = discoverInventory([
    { id: 'server', kind: 'backend', content: file.content, path: file.path },
  ])
  return !items.some((item) => item.kind === 'api-operation')
}

function isScreenScript(file: SourceFile) {
  const known = screenScripts.get(file)
  if (known !== undefined) return known
  const found = declaresOnlyScreens(file)
  screenScripts.set(file, found)
  return found
}

/** Whether an agent may read this file. Selecting only the contract does not share the screens. */
export function mayRead({ picked }: Picked, file: SourceFile) {
  if (file.kind === 'document') return picked.includes('documents')
  if (!picked.includes('frontend')) return false
  return (file.kind === 'frontend' || file.kind === 'script') && isScreenScript(file)
}

/** Screens that an agent may know. Operations come from the contract or from the server code. */
export const sharedAreas = ({ picked, areas }: CoverageMap): Area[] =>
  picked.includes('frontend')
    ? areas.filter((area) => !area.gone && area.path && area.layer === 'frontend')
    : []

/**
 * Cases that an agent may know. Only the documents give rules to it. A question without a rule is
 * about a screen, and the words of an agent can come from any source that it read before.
 */
export function sharedCases(map: CoverageMap): Case[] {
  const documents = map.picked.includes('documents')
  const rules = new Map(map.rules.map((rule) => [rule.id, rule.origin]))
  const screens = new Set(sharedAreas(map).map(({ id }) => id))
  return map.cases.flatMap((item) => {
    if (item.origin === 'person') return []
    if (item.rule === undefined) {
      const known = item.kind === 'no-rule' || (item.origin === 'agent' && documents)
      return known && screens.has(item.area) ? [item] : []
    }
    if (!documents || rules.get(item.rule) !== 'document') return []
    // The sentence is from a document, but its place can be an operation of the contract.
    return [screens.has(item.area) ? item : { ...item, area: '' }]
  })
}
