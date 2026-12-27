/** Reads one ticket with its comments, files and subitems. */
import { isRecord } from '../../../contracts/record.js'
import type { Attachment, Board, ItemRecord, QueueTicket, TicketDetails } from './board-model.js'
import { rememberAttachment, rememberDescription } from './gallery-source.js'
import { failure, safeFailure } from './link-failure.js'
import type { ZohoLink } from './link-model.js'
import { entriesOf, type History, historyOf } from './sprints-activity.js'
import { type Names, ticketOf } from './sprints-items.js'
import { namesFor, readPages } from './sprints-reader.js'
import { isId } from './sprints-routes.js'
import { itemOf, peopleOf, type Row, rowsOf } from './sprints-table.js'
import { plainLabel, plainText } from './sprints-text.js'

const maxHistoryPages = 4
const maxChildren = 30
const imageKinds = new Set([
  'png',
  'jpg',
  'jpeg',
  'gif',
  'webp',
  'bmp',
  'svg',
  'heic',
  'tif',
  'tiff',
])

/** A part that failed becomes a gap. What ends the whole reading keeps being an error. */
async function optional<T>(work: Promise<T>, fallback: T, gap: string, gaps: string[]) {
  try {
    return await work
  } catch (error) {
    const known = safeFailure(error)
    if (known.effect !== 'untouched' || known.message === failure('cancelled').message) throw known
    gaps.push(`${gap} ${known.message}`)
    return fallback
  }
}

function sizeOf(value: unknown) {
  const text = plainLabel(value, 40)
  if (!/^\d{1,15}$/.test(text)) return text
  const bytes = Number(text)
  if (bytes < 1024) return `${bytes} B`
  const kilo = bytes / 1024
  const [amount, unit] = kilo < 1024 ? [kilo, 'KB'] : [kilo / 1024, 'MB']
  return `${amount.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} ${unit}`
}

/** Files of one item. Their identifiers and addresses stay out. */
export function attachmentsOf(payload: unknown, item?: string): Attachment[] {
  if (!isRecord(payload)) throw failure('unrecognized')
  const { itemAttachments: groups } = payload
  if (groups === undefined || groups === null) return []
  if (!isRecord(groups) && !Array.isArray(groups)) throw failure('unrecognized')
  const files: unknown[] = Object.values(groups).flat()
  return files.map((file) => {
    if (!isRecord(file)) throw failure('unrecognized')
    const name = plainLabel(file.FILENAME, 260) || 'Arquivo sem nome'
    const told = plainLabel(file.EXTENSION, 20) || (/\.([a-z0-9]{1,10})$/i.exec(name)?.[1] ?? '')
    const extension = told.replace(/^\./, '').toLowerCase()
    const attachment = {
      name,
      extension,
      image: imageKinds.has(extension),
      size: sizeOf(file.SIZE),
    }
    if (item) rememberAttachment(attachment, file, item)
    return attachment
  })
}

interface Address {
  board: Board
  sprint: string
  item: string
}
const placeOf = ({ board, sprint, item }: Address) => ({
  team: board.team.id,
  project: board.project.id,
  sprint,
  item,
})

async function readHistory(link: ZohoLink, address: Address, gaps: string[]): Promise<History> {
  const { number } = address.board.project
  const events = (payload: unknown) => entriesOf(payload).map((event) => JSON.stringify(event))
  const { payloads, partial } = await readPages(
    link,
    (index) => ({ kind: 'activity', ...placeOf(address), index }),
    events,
    maxHistoryPages,
  )
  if (partial) gaps.push('O histórico é longo e só a parte mais recente foi lida.')
  return historyOf(payloads, number)
}

const noHistory: History = { comments: [], children: [], pastVersion: undefined }

async function readParts(link: ZohoLink, address: Address, gaps: string[]) {
  const [files, history] = await Promise.all([
    optional(
      link
        .read({ kind: 'attachments', ...placeOf(address) })
        .then((value) => attachmentsOf(value, address.item)),
      [],
      'Os anexos não foram lidos.',
      gaps,
    ),
    optional(readHistory(link, address, gaps), noHistory, 'Os comentários não foram lidos.', gaps),
  ])
  return { files, history }
}

function describe(row: Row, files: Attachment[], gaps: string[]) {
  const { text, images, cut } = plainText(row.get('description'))
  rememberDescription(images, row.get('description'))
  if (cut) gaps.push('A descrição passou do limite e foi cortada.')
  const told = String(row.get('isDocsAdded')) === 'true'
  if (told && !files.length && !gaps.some((gap) => gap.startsWith('Os anexos')))
    gaps.push('O Zoho indica anexos, mas não os listou.')
  return { description: text, images }
}

async function readChild(
  link: ZohoLink,
  board: Board,
  row: Row,
  names: Names,
): Promise<ItemRecord> {
  const gaps: string[] = []
  const ticket = ticketOf(row, board, names)
  const sprint = String(row.get('sprintId'))
  const parts = isId(sprint)
    ? await readParts(link, { board, sprint, item: row.id }, gaps)
    : { files: [], history: noHistory }
  if (!isId(sprint)) gaps.push('Comentários e anexos não foram lidos, porque falta o quadro dele.')
  return {
    ...ticket,
    ...describe(row, parts.files, gaps),
    comments: parts.history.comments,
    attachments: parts.files,
    gaps,
  }
}

/** The history may name an item that moved elsewhere, so each one must still point to the parent. */
async function readChildren(
  link: ZohoLink,
  { board, parent }: { board: Board; parent: string },
  listed: number[],
  gaps: string[],
) {
  const numbers = listed.slice(0, maxChildren)
  if (listed.length > numbers.length)
    gaps.push(`Só ${maxChildren} de ${listed.length} subitens foram lidos.`)
  if (!numbers.length) return []
  const { team, project } = board
  const payload = await link.read({ kind: 'numbers', team: team.id, project: project.id, numbers })
  const found = rowsOf(payload, 'items').filter((row) =>
    numbers.includes(Number(row.get('itemNo'))),
  )
  if (found.length < numbers.length)
    gaps.push(`${numbers.length - found.length} subitem(ns) do histórico não foram encontrados.`)
  const rows = found.filter((row) => String(row.get('parentItem')) === parent)
  const names = await namesFor(link, board, rows, peopleOf(payload))
  const children: ItemRecord[] = []
  // Two at a time, each with two readings, to be gentle with the limits of the service.
  for (let at = 0; at < rows.length; at += 2)
    children.push(
      ...(await Promise.all(
        rows.slice(at, at + 2).map((row) => readChild(link, board, row, names)),
      )),
    )
  return children
}

function releasesOf(row: Row) {
  const value = row.get('releaseCount')
  const count = Number(value)
  const told = value !== undefined && value !== null && value !== ''
  return told && Number.isSafeInteger(count) && count >= 0 ? count : undefined
}

export interface Wanted {
  /** The ticket as the board showed it. It completes what the detail does not repeat. */
  ticket: QueueTicket
  /** Subitems that the board already showed below this ticket. */
  children: number[]
  /** Names of people read with the board. */
  people: ReadonlyMap<string, string>
}

/** The detail is newer than the board, but it may come without some of the names. */
function current(row: Row, board: Board, { ticket, people }: Wanted): QueueTicket {
  const { backlog, active } = board
  const statuses = new Map([ticket.status, backlog, active].map(({ id, name }) => [id, name]))
  try {
    const fresh = ticketOf(row, board, { people, types: new Map(), statuses })
    const owners = row.get('ownerId') === undefined ? ticket.owners : fresh.owners
    return { ...fresh, owners, type: fresh.type || ticket.type }
  } catch {
    return ticket
  }
}

/** Everything about one ticket. Only its own description is indispensable. */
export async function readDetails(
  link: ZohoLink,
  board: Board,
  wanted: Wanted,
  readAt: () => string,
): Promise<TicketDetails> {
  const { id } = wanted.ticket
  const gaps: string[] = []
  const address = { board, sprint: board.sprint, item: id }
  const [payload, { files, history }] = await Promise.all([
    link.read({ kind: 'item', ...placeOf(address) }),
    readParts(link, address, gaps),
  ])
  const row = itemOf(payload, id)
  const people = new Map([...wanted.people, ...peopleOf(payload)])
  const listed = [...new Set([...wanted.children, ...history.children])]
  const children = await optional(
    readChildren(link, { board, parent: id }, listed, gaps),
    [],
    'Os subitens não foram lidos.',
    gaps,
  )
  return {
    ...current(row, board, { ...wanted, people }),
    ...describe(row, files, gaps),
    comments: history.comments,
    attachments: files,
    gaps,
    releases: releasesOf(row),
    pastVersion: history.pastVersion,
    children,
    readAt: readAt(),
  }
}
