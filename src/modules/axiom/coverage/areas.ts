/** Screens and API operations found in the sources of the product, without running it. */
import { redact } from '../../../context/safety.js'
import { discoverInventory, type InventorySource } from '../../product-map/inventory/index.js'
import type { InventoryReport } from '../../product-map/inventory/types.js'
import { Labels } from './area-labels.js'
import { operationAreas, type SeenOperation } from './area-operations.js'
import {
  addressOf,
  comparablePath,
  endsInVariable,
  html,
  isReserved,
  linkAddress,
  pageAddress,
  pagePath,
  repositoryOf,
  scopeOf,
  screenPath,
  segmentsOf,
} from './area-paths.js'
import { type FoundRoute, readRoutes, type RouteReading } from './area-routes.js'
import { type Area, idOf, type SourceGroup } from './model.js'
import type { SourceFile } from './sources.js'
import { nameOf } from './words.js'

export { comparablePath, screenPath } from './area-paths.js'

const rootModule = 'Início'
const maxAreas = 400

const asSource = (file: SourceFile, kind: InventorySource['kind']): InventorySource => ({
  id: `${kind}:${file.key}`,
  kind,
  content: file.content,
  path: file.path,
})

const isPage = (file: SourceFile) => file.kind === 'frontend' && html.test(file.path)
const declaresRoutes = (file: SourceFile) =>
  (file.kind === 'frontend' || file.kind === 'script') && !/\.(?:html?|py|java)$/i.test(file.path)

function inventorySources(files: readonly SourceFile[], picked: readonly SourceGroup[]) {
  return files.flatMap((file) => {
    if (isPage(file)) return picked.includes('frontend') ? [asSource(file, 'html')] : []
    if (!picked.includes('contract')) return []
    if (file.kind === 'contract') return [asSource(file, 'openapi')]
    return file.kind === 'script' ? [asSource(file, 'backend')] : []
  })
}

/** Up to five examples in one sentence, so that a long list stays readable. */
function examples(items: readonly string[]) {
  const all = [...new Set(items)]
  const rest = all.length - 5
  return all.slice(0, 5).join(', ') + (rest > 0 ? ` e mais ${rest}` : '')
}

interface Seen {
  path: string
  file: SourceFile
  scope: string
}
interface Reading {
  /** Routes first, because they say more than a link to the same screen. */
  screens: Seen[]
  labels: Labels
  gaps: string[]
}

/** Name that a link or a route gives to an address, whatever the address looks like. */
function labelAddress(file: SourceFile, value: string) {
  if (!value || /^(?:[a-z][\w+.-]*:|\/\/)/i.test(value)) return undefined
  if (!value.startsWith('/') && !isPage(file)) return undefined
  const address = pageAddress(isPage(file) ? linkAddress(file, value) : value)
  return address === undefined ? undefined : comparablePath(address)
}

/** A route that draws something or has a name for people is a screen, even in an address such as `/docs`. */
function routePath({ path, drawn, label }: FoundRoute) {
  const technical = /^\/(?:api|v\d+|graphql)(?:\/|$)/i.test(path)
  return drawn || (label && !technical) ? pageAddress(path) : screenPath(path)
}

const doubtTexts = {
  parent: 'tem rotas sem o endereço completo, e elas ficaram fora do mapa',
  pattern: 'tem rotas com endereço que o mapa não lê',
}

function routeGaps(file: SourceFile, doubts: RouteReading['doubts']) {
  return (['parent', 'pattern'] as const).flatMap((kind) => {
    const found = doubts.filter((doubt) => doubt.kind === kind)
    const places = found.map(({ shown, line }) => `${shown} (linha ${line})`)
    return found.length ? [`${file.key} ${doubtTexts[kind]}: ${examples(places)}.`] : []
  })
}

/** Screens declared in the scripts and components. */
function declaredScreens(files: readonly SourceFile[], reading: Reading) {
  const readings = files
    .filter(declaresRoutes)
    .map((file) => ({ file, scope: scopeOf(file), found: readRoutes(file.content, file.path) }))
  // Another component continues an address such as `/admin/*`, so a relative one can be inside it.
  const delegated = new Set(
    readings.filter(({ found }) => found.delegates).map(({ scope }) => scope),
  )
  for (const { file, scope, found } of readings) {
    const doubts = [...found.doubts]
    for (const route of found.routes) {
      if (route.loose && delegated.has(scope) && !found.delegates) {
        doubts.push({ kind: 'parent', shown: route.path, line: route.line })
        continue
      }
      const path = routePath(route)
      if (!path) continue
      reading.screens.push({ path, file, scope })
      const address = comparablePath(path)
      const from = { file: file.key }
      reading.labels.add(scope, address, { ...from, text: route.label, origin: 'declared' })
      reading.labels.add(scope, address, { ...from, text: route.name, origin: 'routeName' })
    }
    reading.gaps.push(...routeGaps(file, doubts))
  }
}

function pageLink(file: SourceFile, target: string, linked: Seen[], left: string[]) {
  const address = linkAddress(file, target)
  const path = screenPath(address)
  if (path) linked.push({ path, file, scope: scopeOf(file) })
  else if (isReserved(addressOf(address))) left.push(`${addressOf(address)} (${file.key})`)
}

/** Screens of complete HTML pages and of the links between them. */
function pageScreens({ items }: InventoryReport, byKey: FileIndex, reading: Reading) {
  const left: string[] = []
  const linked: Seen[] = []
  for (const item of items) {
    const file = byKey.get(item.sourceId)
    if (!file || !isPage(file)) continue
    const scope = scopeOf(file)
    if (item.kind === 'screen' && item.syntax === 'html-title') {
      const path = screenPath(pagePath(file).replace(/(?:^|\/)index\.html?$/i, ''))
      if (!path) continue
      reading.screens.push({ path, file, scope })
      const name = { text: item.title, origin: 'pageTitle', file: file.key } as const
      reading.labels.add(scope, comparablePath(path), name)
    }
    if (item.kind !== 'route' || item.syntax === 'html-form') continue
    pageLink(file, item.path, linked, left)
  }
  reading.screens.push(...linked)
  if (left.length)
    reading.gaps.push(
      `Links para endereços de API, arquivos ou documentação não viraram telas: ${examples(left)}.`,
    )
}

/** Name of a screen when no link or title says it. */
function screenName(path: string) {
  const last = segmentsOf(path).at(-1)
  if (!last) return rootModule
  const name = nameOf(last.replace(html, ''))
  return endsInVariable(path) ? `${name} · detalhe` : name
}

function screenAreas({ screens, labels, gaps }: Reading): Area[] {
  const found = new Map<string, Seen>()
  for (const seen of screens) {
    const key = JSON.stringify([seen.scope, comparablePath(seen.path)])
    if (redact(seen.path) === seen.path && !found.has(key)) found.set(key, seen)
  }
  const list = [...found.values()]
  const places = Map.groupBy(list, ({ path }) => comparablePath(path))
  const ties: string[] = []
  const areas = list.map(({ path, file, scope }): Area => {
    const address = comparablePath(path)
    // Names shared by the applications of one repository stay outside their folders.
    const scopes = [...new Set([scope, repositoryOf(file)])]
    const names = labels.ties(scope, address)
    if (names.length) ties.push(`${path} (${names.join(' ou ')})`)
    const [first] = segmentsOf(path)
    const module = first
      ? (labels.of(scopes, '/' + first) ?? nameOf(first.replace(html, '')))
      : rootModule
    const place = (places.get(address)?.length ?? 0) > 1 ? ` · ${scope}` : ''
    return {
      id: idOf('a', 'frontend', scope, address),
      ...{ layer: 'frontend', module, name: labels.of(scopes, address) ?? screenName(path) },
      ...{ detail: path + place, path, file: file.key },
    }
  })
  if (ties.length)
    gaps.push(
      `As fontes dão nomes diferentes para a mesma tela. O mapa usa o primeiro: ${examples(ties)}.`,
    )
  return areas
}

type FileIndex = ReadonlyMap<string, SourceFile>

const noteTexts: Record<string, string> = {
  'item-limit-reached': 'tem itens demais. Parte ficou fora do mapa',
  'source-size-limit-reached': 'é grande demais e não foi lido',
  'unsupported-openapi-document': 'não é um contrato OpenAPI 3 ou Swagger 2 reconhecido',
  'missing-paths-object': 'não tem a lista de operações (paths)',
  'unresolved-path-reference': 'tem caminhos descritos por referência, que o mapa não lê',
  'unsupported-path-item': 'tem caminhos em um formato que o mapa não lê',
  'unsupported-operation': 'tem operações em um formato que o mapa não lê',
  'additional-openapi-operations-not-enumerated': 'tem webhooks ou callbacks, que o mapa não lê',
}

function readingGaps({ sources }: InventoryReport, byKey: FileIndex) {
  return sources.flatMap(({ id, notes }) =>
    notes.flatMap((note) => {
      const text = noteTexts[note]
      return text ? [`${byKey.get(id)?.key ?? id} ${text}.`] : []
    }),
  )
}

function limited(areas: Area[], gaps: string[]) {
  const left = areas.slice(maxAreas)
  if (!left.length) return areas
  const screens = left.filter((area) => area.layer === 'frontend').length
  gaps.unshift(
    `O mapa mostra ${maxAreas} de ${areas.length} telas e operações. Ficaram de fora ${screens} telas e ${left.length - screens} operações: ${examples(left.map(({ detail }) => detail))}.`,
  )
  return areas.slice(0, maxAreas)
}

export interface FoundAreas {
  areas: Area[]
  /** Operations that the contract describes. The others only exist in the code. */
  documented: Set<string>
  /** What the sources have and the map could not place, in sentences for the person. */
  gaps: string[]
}

/** Find every area once. A documented operation wins over the same one found in the code. */
export function findAreas(
  files: readonly SourceFile[],
  picked: readonly SourceGroup[],
): FoundAreas {
  // The names of the files decide the order, never the order in which they were read.
  const ordered = files.toSorted((a, b) => (a.key < b.key ? -1 : Number(a.key > b.key)))
  const sources = inventorySources(ordered, picked)
  const byName = new Map(ordered.map((file) => [file.key, file]))
  const byKey: FileIndex = new Map(
    sources.flatMap(({ id }) => {
      const file = byName.get(id.slice(id.indexOf(':') + 1))
      return file ? [[id, file] as const] : []
    }),
  )
  const report = discoverInventory(sources)
  const reading: Reading = { screens: [], labels: new Labels(), gaps: readingGaps(report, byKey) }
  if (picked.includes('frontend')) {
    const shown = ordered.filter((file) => isPage(file) || declaresRoutes(file))
    for (const file of shown) reading.labels.read(scopeOf(file), file, labelAddress)
    declaredScreens(ordered, reading)
    pageScreens(report, byKey, reading)
  }
  const screens = screenAreas(reading)
  const seen = report.items.flatMap((item): SeenOperation[] => {
    const file = byKey.get(item.sourceId)
    if (item.kind !== 'api-operation' || !file) return []
    const { method, path } = item
    return [{ method, path, file, repository: repositoryOf(file) }]
  })
  const operations = operationAreas(seen, screens)
  const gaps = [...reading.gaps, ...operations.gaps]
  const areas = limited([...screens, ...operations.areas], gaps)
  return { areas, documented: operations.documented, gaps }
}
