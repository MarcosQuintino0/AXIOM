/** Reads the lists of Zoho Sprints: teams, projects, columns and the tickets of a board. */
import { isRecord } from '../../../contracts/record.js'
import type { Board, BoardReading, BoardStatus, BoardTicket, Project, Team } from './board-model.js'
import { isWorkspace } from './board-store.js'
import { failure } from './link-failure.js'
import type { ZohoLink } from './link-model.js'
import { type Names, type Place, ticketOf } from './sprints-items.js'
import { isId, type SprintsRoute } from './sprints-routes.js'
import { nextPage, peopleOf, type Row, rowsOf, type TableName } from './sprints-table.js'
import { plainLabel } from './sprints-text.js'

const maxPages = 10

export interface Pages {
  payloads: unknown[]
  /** Whether there may be more than what was read. */
  partial: boolean
}
/**
 * Reads page by page until the end, a repeated page or the limit. A promised page that brings
 * nothing new means that the list is incomplete.
 */
export async function readPages(
  link: ZohoLink,
  route: (index: number) => SprintsRoute,
  keysOf: (payload: unknown) => string[],
  limit = maxPages,
): Promise<Pages> {
  const payloads: unknown[] = []
  const seen = new Set<string>()
  let index = 1
  let promised = false
  while (payloads.length < limit) {
    const payload = await link.read(route(index))
    const keys = keysOf(payload)
    const next = nextPage(payload, index, keys.length)
    const fresh = keys.filter((key) => !seen.has(key))
    if (payloads.length && !fresh.length) return { payloads, partial: promised }
    for (const key of fresh) seen.add(key)
    payloads.push(payload)
    if (!next) return { payloads, partial: false }
    index = next.index
    promised = next.sure
  }
  return { payloads, partial: true }
}

/** Rows of every page, without repetition. */
async function readRows(link: ZohoLink, name: TableName, route: (index: number) => SprintsRoute) {
  const keys = (payload: unknown) => rowsOf(payload, name).map((row) => row.id)
  const { payloads, partial } = await readPages(link, route, keys)
  const rows = new Map<string, Row>()
  const people = new Map<string, string>()
  for (const payload of payloads) {
    for (const row of rowsOf(payload, name)) rows.set(row.id, row)
    for (const [id, person] of peopleOf(payload)) people.set(id, person)
  }
  return { rows: [...rows.values()], people, partial }
}

/** The name in the address is not described by the source, so only a name that fits is used. */
function workspaceOf(portal: Record<string, unknown>) {
  const names = [portal.orgName, portal.teamName].filter((name) => typeof name === 'string')
  return names.find((name) => name && isWorkspace(name) && name === name.toLowerCase()) ?? ''
}

/** Teams of the account that authorised the link. */
export async function readTeams(link: ZohoLink): Promise<Team[]> {
  const payload = await link.read({ kind: 'teams' })
  if (!isRecord(payload) || !Array.isArray(payload.portals)) throw failure('unrecognized')
  const portals: unknown[] = payload.portals
  const teams = portals.filter(isRecord).flatMap((portal) => {
    const id = String(portal.zsoid)
    const name = plainLabel(portal.teamName, 120) || plainLabel(portal.orgName, 120)
    return isId(id) && name ? [{ id, name, workspace: workspaceOf(portal) }] : []
  })
  if (!teams.length) throw failure('noTeams')
  return teams
}

export interface Choices<T> {
  items: T[]
  partial: boolean
}
/** Projects of one team, by name. */
export async function readProjects(link: ZohoLink, team: string): Promise<Choices<Project>> {
  const { rows, partial } = await readRows(link, 'projects', (index) => ({
    kind: 'projects',
    team,
    index,
  }))
  const items = rows.flatMap((row): Project[] => {
    const name = plainLabel(row.get('projName'), 200)
    const number = Number(row.get('projNo'))
    return name && Number.isSafeInteger(number) && number > 0 ? [{ id: row.id, name, number }] : []
  })
  if (!items.length) throw failure('noProjects')
  return { items: items.toSorted((a, b) => a.name.localeCompare(b.name, 'pt-BR')), partial }
}

/** The prefix is decoration of the code, so a project without one is still valid. */
async function readPrefix(link: ZohoLink, team: string, project: string) {
  const payload = await link.read({ kind: 'project', team, project })
  const direct = isRecord(payload) ? payload.prefix : undefined
  const found = direct ?? prefixInTable(payload, project)
  const prefix = plainLabel(found, 40)
  return /^[\p{L}\p{N}_-]{1,20}$/u.test(prefix) ? prefix : ''
}
function prefixInTable(payload: unknown, project: string) {
  if (!isRecord(payload) || !isRecord(payload.projectJObj)) return undefined
  return rowsOf({ projectIds: [project], ...payload }, 'projects')
    .find((row) => row.id === project)
    ?.get('prefix')
}

async function readStatuses(link: ZohoLink, team: string, project: string) {
  const { rows, partial } = await readRows(link, 'statuses', (index) => ({
    kind: 'statuses',
    team,
    project,
    index,
  }))
  const items = rows.flatMap((row): BoardStatus[] => {
    const name = plainLabel(row.get('statusName'), 120)
    return name ? [{ id: row.id, name }] : []
  })
  if (items.length < 2) throw failure('unrecognized')
  return { items, partial }
}

/** Names of the item types. Only needed when the board brings identifiers. */
async function readTypes(link: ZohoLink, team: string, project: string) {
  const { rows } = await readRows(link, 'types', (index) => ({
    kind: 'types',
    team,
    project,
    index,
  }))
  return new Map(rows.map((row) => [row.id, plainLabel(row.get('itemTypeName'), 80)]))
}

/** Accepts `128`, `#128`, `I128` and `DEMO-I128`. */
export function itemNumber(typed: string): number {
  const [, digits] = /^#?(?:[\p{L}\p{N}_]{1,20}-)?I?(\d{1,9})$/iu.exec(typed.trim()) ?? []
  const number = Number(digits)
  if (!digits || number < 1) throw failure('itemNumber')
  return number
}

/** Kanban boards do not list their sprint, so one ticket of the board tells it. */
async function findSprint(link: ZohoLink, team: string, project: string, number: number) {
  const payload = await link.read({ kind: 'numbers', team, project, numbers: [number] })
  const row = rowsOf(payload, 'items').find((item) => Number(item.get('itemNo')) === number)
  const sprint = String(row?.get('sprintId'))
  if (!isId(sprint)) throw failure('itemOutside')
  return sprint
}

export interface ProjectBoard {
  prefix: string
  sprint: string
  statuses: Choices<BoardStatus>
}
/** What is needed to choose the columns of a project. */
export async function readProject(
  link: ZohoLink,
  team: string,
  project: string,
  number: number,
): Promise<ProjectBoard> {
  const sprint = await findSprint(link, team, project, number)
  const [prefix, statuses] = await Promise.all([
    readPrefix(link, team, project).catch(() => ''),
    readStatuses(link, team, project),
  ])
  return { prefix, sprint, statuses }
}

const typeKnown = (row: Row) => plainLabel(row.get('itemTypeName'), 80) !== ''

/** Names that a list of items needs. A list that already has the types saves one reading. */
export async function namesFor(
  link: ZohoLink,
  board: Place & Partial<Pick<Board, 'backlog' | 'active'>>,
  rows: readonly Row[],
  people: ReadonlyMap<string, string>,
): Promise<Names> {
  const { team, project, backlog, active } = board
  const types = rows.every(typeKnown)
    ? new Map<string, string>()
    : await readTypes(link, team.id, project.id).catch(() => new Map<string, string>())
  const known = [backlog, active].flatMap((it) => (it ? [[it.id, it.name] as const] : []))
  return { people, types, statuses: new Map(known) }
}

/** Use the board's sequence when present on every row. Otherwise preserve source order. */
function orderedRows(rows: Row[]) {
  const position = (row: Row) => Number(row.get('sequence') ?? Number.NaN)
  return rows.every((row) => Number.isSafeInteger(position(row)))
    ? rows.toSorted((a, b) => position(a) - position(b))
    : rows
}

/** Tickets of the two chosen columns. The answer is filtered again before it is used. */
export async function readBoard(
  link: ZohoLink,
  board: Board,
  readAt: () => string,
): Promise<BoardReading & { people: ReadonlyMap<string, string> }> {
  const { team, project, sprint, backlog, active } = board
  const { rows, people, partial } = await readRows(link, 'items', (index) => ({
    kind: 'board',
    team: team.id,
    project: project.id,
    sprint,
    statuses: [backlog.id, active.id],
    index,
  }))
  const names = await namesFor(link, board, rows, people)
  const columnOf = (id: string) =>
    id === backlog.id ? 'backlog' : id === active.id ? 'active' : undefined
  const tickets = orderedRows(rows)
    .filter((row) => row.get('sprintId') === undefined || String(row.get('sprintId')) === sprint)
    .map((row) => ticketOf(row, board, names))
    .flatMap((ticket): BoardTicket[] => {
      const column = columnOf(ticket.status.id)
      return column ? [{ ...ticket, column }] : []
    })
  return { tickets, partial, readAt: readAt(), people }
}
