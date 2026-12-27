/** Comments, subitems and past versions told by the history of one item. */
import { isRecord } from '../../../contracts/record.js'
import type { Comment, TicketDetails } from './board-model.js'
import { failure } from './link-failure.js'
import { columns, peopleOf } from './sprints-table.js'
import { plainLabel, plainText } from './sprints-text.js'

export interface History {
  comments: Comment[]
  /** Numbers of the items that were once added below this one. */
  children: number[]
  pastVersion: TicketDetails['pastVersion']
}
const events = { child: 8, comment: 11, version: 126 }
const authorNames = ['ownerId', 'userId', 'actionBy', 'actionby', 'actionOwner', 'user', 'zuid']

const list = (value: unknown): unknown[] =>
  Array.isArray(value) ? value : isRecord(value) ? Object.values(value) : []

/** Arrays and objects with numeric names arrive for the same field. */
function valueAt(values: unknown, key: number): Record<string, unknown> {
  const found: unknown = Array.isArray(values)
    ? values[key]
    : isRecord(values)
      ? values[key]
      : undefined
  return isRecord(found) ? found : {}
}

/** Accepts milliseconds or a date in text. Anything else is an unknown date. */
export function isoDate(value: unknown): string {
  const text = String(value ?? '')
  const date = new Date(/^\d{12,14}$/.test(text) ? Number(text) : text)
  const known = /^\d{4}-\d{2}-\d{2}|^\d{12,14}$/.test(text) && !Number.isNaN(date.getTime())
  return known ? date.toISOString() : ''
}

type Read = ReturnType<typeof columns>
interface Event {
  values: unknown
  kind: number
  date: string
  author: string
}

/** The first value of an event is only an author when the answer lists that person. */
function authorOf(
  entry: readonly unknown[],
  read: Read,
  values: unknown,
  people: Map<string, string>,
) {
  const ids = authorNames.map((name) => people.get(String(read(entry, name))))
  const known = ids.find(Boolean)
  if (known) return known
  const first = plainLabel(valueAt(values, 0).title, 120)
  return [...people.values()].includes(first) ? first : 'Autor não informado'
}

/** Raw events of one page, whatever their group. */
export const entriesOf = (payload: unknown): unknown[] =>
  isRecord(payload)
    ? list(payload.auditJObj).flatMap((group) => (isRecord(group) ? list(group.auditObj) : []))
    : []

function eventsOf(payload: unknown): Event[] {
  if (!isRecord(payload)) throw failure('unrecognized')
  const { auditJObj: groups, audit_prop: names } = payload
  if (groups === undefined && names === undefined) return []
  if (!isRecord(names) || (!isRecord(groups) && !Array.isArray(groups)))
    throw failure('unrecognized')
  const read = columns(names)
  const people = peopleOf(payload)
  return entriesOf(payload)
    .filter((entry): entry is unknown[] => Array.isArray(entry))
    .map((entry) => {
      const shown = read(entry, 'displayprop')
      const values = isRecord(shown) ? shown.values : undefined
      return {
        values,
        kind: Number(read(entry, 'activity')),
        date: isoDate(read(entry, 'actiontime')),
        author: authorOf(entry, read, values, people),
      }
    })
}

function childNumber(url: unknown, project: number) {
  const [, owner, number] = /#itemdetails\/P(\d{1,9})\/I(\d{1,9})(?:\/|$)/.exec(String(url)) ?? []
  return owner && Number(owner) === project ? Number(number) : 0
}

/** Newest first, as the source sends the pages. The same comment may come in two pages. */
export function historyOf(payloads: readonly unknown[], project: number): History {
  const found = payloads.flatMap(eventsOf)
  const comments = new Map<string, Comment>()
  for (const { kind, values, date, author } of found) {
    if (kind !== events.comment) continue
    const { text } = plainText(valueAt(values, 1).title)
    if (text) comments.set(JSON.stringify([date, author, text]), { id: '', author, date, text })
  }
  const children = found
    .filter(({ kind }) => kind === events.child)
    .map(({ values }) => childNumber(valueAt(values, 2).url, project))
    .filter((number) => number > 0)
  const [version] = found
    .filter(({ kind }) => kind === events.version)
    .map(({ values, date }) => ({ name: plainLabel(valueAt(values, 101).title, 120), date }))
    .filter(({ name }) => name)
    .toSorted((a, b) => b.date.localeCompare(a.date))
  return {
    comments: [...comments.values()]
      .toSorted((a, b) => b.date.localeCompare(a.date))
      .map((comment, index) => ({ ...comment, id: String(index + 1) })),
    children: [...new Set(children)],
    pastVersion: version,
  }
}
