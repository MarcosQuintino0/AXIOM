/** Release notes start from one received ticket, never from an investigation or its evidence. */
import { href } from './design/html.js'
import { Refusal, type TicketView } from './missions/model.js'
import { type NoteKind, readNoteKind, suggestNoteKind } from './release-note-store.js'
import type { Workspace } from './workspace.js'
import type { BoardTicket } from './zoho/board-model.js'

/** Only what the ticket brought. The results of tests have no field here. */
export interface NoteTicket {
  id: string
  /** Code that a person recognises. It is the identifier when the source has no other. */
  code: string
  title: string
  source: string
  summary: string
  description: string
  criteria: string[]
  /** Page of the original ticket. */
  href: string
  /** Kind of the item in the source, or empty. */
  type: string
  /** Type of note that the kind of the item suggests. The person still confirms it. */
  suggestion: NoteKind | undefined
  /** The description was not read yet, which is different from not having one. */
  unread: boolean
}

const fromMission = ({ id, spec }: Pick<TicketView, 'id' | 'spec'>): NoteTicket => ({
  id: spec.number,
  code: spec.number,
  title: spec.title,
  source: `Zoho simulado · ${spec.area}`,
  summary: spec.summary,
  description: spec.description,
  criteria: spec.criteria,
  href: href('ticket', { id }),
  type: '',
  suggestion: undefined,
  unread: false,
})

/** Only the ticket itself. Its comments, subitems and tests never reach a note. */
function fromQueue({ queue }: Workspace, ticket: BoardTicket): NoteTicket {
  const { id, code, title, type } = ticket
  const details = queue?.detail(id).details
  return {
    id,
    code,
    title,
    source: ['Zoho Sprints', ...(details?.confirmedReleases ?? [])].join(' · '),
    summary: '',
    description: details?.description ?? '',
    criteria: [],
    href: href('ticket', { id }),
    type,
    suggestion: suggestNoteKind(type),
    unread: !details,
  }
}

/** Tickets that a person may choose, investigated or not. */
export function noteTickets(space: Workspace): NoteTicket[] {
  const { desk } = space.options
  if (desk) return desk.originals().map(fromMission)
  const simulated = new Set(space.arrivals().map((arrival) => arrival.id))
  const queued = space.queue?.reading?.tickets.map((ticket) => fromQueue(space, ticket)) ?? []
  const others = space.snapshot.tickets.map(({ id, title, description, acceptanceCriteria }) => ({
    id,
    code: id,
    title,
    source: space.options.demo || simulated.has(id) ? 'Chamado simulado' : 'Zoho Sprints',
    summary: '',
    description: description ?? '',
    criteria: acceptanceCriteria,
    href: href('ticket', { id }),
    type: '',
    suggestion: undefined,
    unread: false,
  }))
  return [...queued, ...others]
}

/** The ticket of an address: its number, one of its arrivals or an attempt that it had. */
export function findNoteTicket(space: Workspace, id: string): NoteTicket | undefined {
  const { desk } = space.options
  if (!desk) return noteTickets(space).find((ticket) => ticket.id === id)
  const found = desk.originalTicket(id)
  return found && fromMission(found)
}

/** Address of the release note of one ticket. */
export const noteHref = (id: string) => href('mission-note', { id })

/** Keep the request of a person. It writes no text and sends nothing. */
export function requestNote(space: Workspace, id: string, kind: string): string {
  const ticket = findNoteTicket(space, id)
  if (!ticket) throw new Refusal('Não encontrei esse chamado neste produto.')
  const chosen = readNoteKind(kind)
  if (!chosen) throw new Refusal('Escolha um tipo: BUG, Melhoria ou Atendimento legal.')
  space.notes.save(ticket.id, chosen)
  return noteHref(ticket.id) + '#request'
}

/** Undo a request, even when its ticket left the last reading of the source. */
export function undoNote(space: Workspace, id: string): string {
  const ticket = findNoteTicket(space, id)
  space.notes.remove(ticket?.id ?? id)
  return ticket ? noteHref(ticket.id) + '#request' : href('release-notes')
}
