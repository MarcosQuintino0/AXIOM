/** Zoho Sprints answers lists as arrays of values plus a map with the position of each name. */
import { isRecord } from '../../../contracts/record.js'
import { failure } from './link-failure.js'
import { isId, pageSize } from './sprints-routes.js'
import { plainLabel } from './sprints-text.js'

export interface Row {
  id: string
  get(name: string): unknown
}
interface Shape {
  ids: string
  rows: string
  names: string
}
const shapes = {
  projects: { ids: 'projectIds', rows: 'projectJObj', names: 'project_prop' },
  statuses: { ids: 'statusIds', rows: 'statusJObj', names: 'status_prop' },
  types: { ids: 'projItemTypeIds', rows: 'projItemTypeJObj', names: 'projItemType_prop' },
  items: { ids: 'itemIds', rows: 'itemJObj', names: 'item_prop' },
} as const satisfies Record<string, Shape>
export type TableName = keyof typeof shapes

const idOf = (value: unknown) => (Number.isSafeInteger(value) ? String(value) : value)

/** Values of an array by the name of their column. An unknown name has no value. */
export function columns(names: unknown) {
  const places = new Map<string, number>()
  if (isRecord(names))
    for (const [name, place] of Object.entries(names)) {
      const index = Number(place)
      if (Number.isSafeInteger(index) && index >= 0) places.set(name, index)
    }
  return (values: readonly unknown[], name: string): unknown => {
    const place = places.get(name)
    return place === undefined ? undefined : values[place]
  }
}

/** An empty list may come without its rows or without its identifiers, but never without both. */
function isEmpty(ids: unknown, rows: unknown) {
  const noRows = isRecord(rows) && !Object.keys(rows).length
  if (ids === undefined) return noRows
  return Array.isArray(ids) && !ids.length && (noRows || rows === undefined)
}

/** Rows of a list, in the order of the source. A list with another shape is refused whole. */
export function rowsOf(payload: unknown, name: TableName): Row[] {
  const shape = shapes[name]
  if (!isRecord(payload)) throw failure('unrecognized')
  const { [shape.ids]: ids, [shape.rows]: rows, [shape.names]: names } = payload
  if (isEmpty(ids, rows)) return []
  if (!Array.isArray(ids) || !isRecord(rows) || !isRecord(names)) throw failure('unrecognized')
  const read = columns(names)
  const listed: unknown[] = ids
  return listed.map((entry) => {
    const id = idOf(entry)
    const values = isId(id) ? rows[id] : undefined
    if (!isId(id) || !Array.isArray(values)) throw failure('unrecognized')
    return { id, get: (column) => read(values, column) }
  })
}

/** The item of a detail answer, which may come as a list of arrays or of objects. */
export function itemOf(payload: unknown, wanted: string): Row {
  if (isRecord(payload) && Array.isArray(payload.items)) {
    const items: unknown[] = payload.items
    const found = items.filter(isRecord).find((item) => String(item.itemId) === wanted)
    if (found) return { id: wanted, get: (name) => found[name] }
    throw failure('unrecognized')
  }
  const row = rowsOf(payload, 'items').find((item) => item.id === wanted)
  if (!row) throw failure('unrecognized')
  return row
}

/** Names of the people that an answer mentions. */
export function peopleOf(payload: unknown): Map<string, string> {
  const people = new Map<string, string>()
  if (!isRecord(payload) || !isRecord(payload.userDisplayName)) return people
  for (const [id, value] of Object.entries(payload.userDisplayName)) {
    const name = plainLabel(value, 120)
    if (isId(id) && name) people.set(id, name)
  }
  return people
}

/** Position of the next page, or undefined at the end. `sure` is false when it was deduced. */
export function nextPage(payload: unknown, index: number, read: number) {
  const next = isRecord(payload) ? payload.next : undefined
  // The service may send less than what was asked, so the position follows what really came.
  const following = index + (read || pageSize)
  if (next === false || next === 'false') return undefined
  if (next === true || next === 'true') return { index: following, sure: true }
  const position = Number(next)
  if (next !== null && next !== '' && Number.isSafeInteger(position))
    return position > index ? { index: position, sure: true } : undefined
  return read >= pageSize ? { index: following, sure: false } : undefined
}
