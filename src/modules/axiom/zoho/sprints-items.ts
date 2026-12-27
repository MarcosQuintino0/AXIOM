/** Translates rows of Zoho Sprints into tickets. */
import type { Board, QueueTicket } from './board-model.js'
import { failure } from './link-failure.js'
import { isId } from './sprints-routes.js'
import type { Row } from './sprints-table.js'
import { plainLabel } from './sprints-text.js'

/** Names that an item only mentions by identifier. */
export interface Names {
  people: ReadonlyMap<string, string>
  types: ReadonlyMap<string, string>
  statuses: ReadonlyMap<string, string>
}
export type Place = Pick<Board, 'team' | 'project' | 'prefix'>

/** Code of an item for a person. The prefix belongs to the project. */
export const codeOf = ({ prefix }: Pick<Place, 'prefix'>, number: number) =>
  (prefix ? `${prefix}-` : '') + `I${number}`

/** Address that opens an item in Zoho. It is built only from checked parts. */
export function itemAddress({ team, project }: Place, number: number) {
  if (!team.workspace || !project.number) return ''
  return `https://sprints.zoho.com/workspace/${encodeURIComponent(team.workspace)}#P${project.number}/itemdetails/I${number}/details`
}

function ownersOf(value: unknown, people: Names['people']) {
  const listed: unknown[] = Array.isArray(value) ? value : [value]
  const ids = listed.map(String).filter(isId)
  return ids
    .map((id) => people.get(id) ?? 'Responsável sem nome na leitura')
    .filter((name) => !/^(?:unassigned|sem responsável|não atribuído)$/i.test(name.trim()))
}

/** Zoho writes zero, minus one or nothing when an item has no parent. */
const reference = (value: unknown) => (isId(String(value)) ? String(value) : '')

/** One ticket. A row without title, number or status is refused instead of shown incomplete. */
export function ticketOf(row: Row, place: Place, names: Names): QueueTicket {
  const number = Number(row.get('itemNo'))
  const title = plainLabel(row.get('itemName'))
  const statusId = String(row.get('statusId'))
  if (!Number.isSafeInteger(number) || number < 1 || !title || !isId(statusId))
    throw failure('unrecognized')
  const typeId = String(row.get('projItemTypeId') ?? row.get('itemTypeId'))
  const status = plainLabel(row.get('statusName'), 120) || names.statuses.get(statusId)
  const parent = reference(row.get('parentItem'))
  return {
    id: row.id,
    number,
    code: codeOf(place, number),
    title,
    status: { id: statusId, name: status ?? 'Situação sem nome na leitura' },
    type: plainLabel(row.get('itemTypeName'), 80) || (names.types.get(typeId) ?? ''),
    owners: ownersOf(row.get('ownerId'), names.people),
    parent: parent === row.id ? '' : parent,
    url: itemAddress(place, number),
  }
}
