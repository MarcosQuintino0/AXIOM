/** The way from an investigation to its ticket, in the real source or in the simulation. */
import { esc, href, lucide, v2Link } from '../design/components.js'
import type { TicketSource } from '../missions/model.js'

/**
 * Address of the ticket in its source, or undefined when it must not become a link. The address
 * is never built here: it must come from the source and belong to an authorised origin.
 */
export function sourceAddress({ url, origins }: TicketSource): string | undefined {
  if (!URL.canParse(url)) return undefined
  const found = new URL(url)
  const safe = found.protocol === 'https:' && !found.username && !found.password
  return safe && origins.includes(found.origin) ? found.href : undefined
}

/** Link to the ticket in Zoho, or nothing when its address is missing or not authorised. */
export function sourceLink(source: TicketSource | undefined) {
  const address = source && sourceAddress(source)
  if (!address) return ''
  return `<a class="v2-btn v2-outline v2-compact" href="${esc(address)}" target="_blank" rel="noopener noreferrer">${lucide('external-link', 16)}Abrir no Zoho<span class="sr"> (abre em outra aba)</span></a>`
}

/** From an investigation: the real ticket, or the simulated one, which is always named as such. */
export function ticketLink(id: string, source: TicketSource | undefined) {
  if (source) return sourceLink(source)
  return v2Link({
    href: href('ticket', { id }),
    label: 'Ver chamado simulado',
    icon: 'clipboard-list',
    compact: true,
  })
}

/** Opens the page of the note of a ticket. This link generates nothing. */
export const noteLink = (id: string) =>
  v2Link({
    href: href('mission-note', { id }),
    label: 'Criar Release Note',
    icon: 'scroll-text',
    compact: true,
  })
