import { failure } from './link-failure.js'

/** Items asked in each page of a list. */
export const pageSize = 50
const origin = 'https://sprintsapi.zoho.com/zsapi'

interface ProjectPlace {
  team: string
  project: string
}
interface ItemPlace extends ProjectPlace {
  sprint: string
  item: string
}

/** Every address that the panel may read. There is no way to ask for another one. */
export type SprintsRoute =
  | { kind: 'teams' }
  | { kind: 'projects'; team: string; index: number }
  | ({ kind: 'project' } & ProjectPlace)
  | ({ kind: 'statuses' | 'types'; index: number } & ProjectPlace)
  | ({ kind: 'numbers'; numbers: readonly number[] } & ProjectPlace)
  | ({ kind: 'board'; sprint: string; statuses: readonly string[]; index: number } & ProjectPlace)
  | ({ kind: 'item' | 'attachments' } & ItemPlace)
  | ({ kind: 'activity'; index: number } & ItemPlace)

/** An identifier of Zoho. Zero stands for an absent reference there. */
export const isId = (value: unknown): value is string =>
  typeof value === 'string' && /^[1-9]\d{0,31}$/.test(value)

function id(value: string) {
  if (!isId(value)) throw failure('unrecognized')
  return value
}
function count(value: number) {
  if (!Number.isSafeInteger(value) || value < 1 || value > 999_999_999)
    throw failure('unrecognized')
  return value
}

const project = (place: ProjectPlace) => `/team/${id(place.team)}/projects/${id(place.project)}/`
const item = (place: ItemPlace) =>
  `${project(place)}sprints/${id(place.sprint)}/item/${id(place.item)}/`
const paged = (index: number, more: Record<string, string> = {}) =>
  new URLSearchParams({ index: String(count(index)), range: String(pageSize), ...more })
const listed = (index: number) => paged(index, { action: 'data' })

function board(route: Extract<SprintsRoute, { kind: 'board' }>) {
  const filter = { 'I-status': route.statuses.map(id), queryType: 1, jsontmpl: 'item_default' }
  const query = paged(route.index, { action: 'data', filter: JSON.stringify(filter) })
  return `${project(route)}sprints/${id(route.sprint)}/item/?${query}`
}

function path(route: SprintsRoute): string {
  switch (route.kind) {
    case 'teams':
      return '/teams/'
    case 'projects':
      return `/team/${id(route.team)}/projects/?${listed(route.index)}`
    case 'project':
      return `${project(route)}?action=details`
    case 'statuses':
      return `${project(route)}itemstatus/?${listed(route.index)}`
    case 'types':
      return `${project(route)}itemtype/?${listed(route.index)}`
    case 'numbers': {
      const itemnoarr = JSON.stringify(route.numbers.map(count))
      return `${project(route)}item/?${new URLSearchParams({ action: 'multipledetails', itemnoarr })}`
    }
    case 'board':
      return board(route)
    case 'item':
      return `${item(route)}?action=details`
    case 'attachments':
      return `${item(route)}attachments/`
    case 'activity':
      return `${item(route)}activity/?${paged(route.index)}`
  }
}

/** Build the address of a route. Values outside the expected format never reach the network. */
export const routeUrl = (route: SprintsRoute) => origin + path(route)
