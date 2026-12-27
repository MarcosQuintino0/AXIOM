import { badge, href, pageHeader, simulated, split, textLink } from '../design/components.js'
import { when } from '../format.js'
import { profileLinks } from './profile-links.js'
import type { Props } from './props.js'
import { qaTicket } from './qa-ticket.js'
import { evidence } from './work-ticket-evidence.js'
import { flowPanel, ticketPath } from './work-ticket-flow.js'
import { type TicketRow, ticketRows } from './work-tickets.js'

const verdicts = new Set(['passed', 'failed', 'unknown'])

/** Situation of the current run and the way to the newest recorded one. */
function previous({ latest, run, status, arrival }: TicketRow) {
  const mark = arrival ? simulated() : ''
  if (!latest) return mark
  const label = run && verdicts.has(status) ? 'Último parecer' : 'Ver tentativa anterior'
  const link = textLink({ href: href('flow', { id: latest.id }), label, icon: 'arrow' })
  return mark + (run ? badge('run', status) : '') + link
}

const origin = ({ ticket, arrival }: TicketRow) =>
  arrival
    ? `Chamado ${ticket.id}, simulado. Chegou: ${when(arrival.received)}`
    : `Chamado ${ticket.id} do Zoho Sprints`

const back = () =>
  `<div>${textLink({ href: href('activities'), label: 'Chamados', icon: 'back' })}</div>`

/** Chamado. */
export function ticket(props: Props) {
  const { space, id } = props
  const queued = qaTicket(props)
  if (queued !== undefined) return queued
  const row = ticketRows(space).find((item) => item.ticket.id === id)
  if (!row?.scope) return pageHeader({ title: 'Chamado indisponível' }) + back()
  return (
    back() +
    pageHeader({
      title: row.ticket.title,
      subtitle: origin(row),
      actionsHtml: previous(row) + profileLinks(space, id),
    }) +
    ticketPath(space, row) +
    split(
      evidence(row.ticket, row.scope),
      `<div class="work-flow">${flowPanel(props, row, row.scope)}</div>`,
    )
  )
}
