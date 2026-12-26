/** Ticket cards of the main page. Each card has one action and the way to its options. */
import {
  blank,
  esc,
  href,
  lucide,
  sectionTitle,
  splitAction,
  statusMark,
  statusOf,
  type Tone,
  v2Form,
  v2Link,
} from '../design/components.js'
import { ago } from '../format.js'
import type { AttemptSummary, TicketView } from '../missions/model.js'
import { isOpen, missionHref, type MissionProps, nextNumber } from './mission-shared.js'
import type { Props } from './props.js'
import { groupOf, type TicketRow, ticketRows } from './work-tickets.js'

const shown = 6

interface Card {
  id: string
  /** Beside the number, such as the area of the product. */
  about: string
  title: string
  summary: string
  /** Moment of arrival, when the source tells it. */
  received: string
  href: string
  /** Urgency or situation, already in icon and word. */
  markHtml: string
  actionHtml: string
}

function card(item: Card) {
  const about = item.about ? `<span>${esc(item.about)}</span>` : ''
  const time = item.received ? `<small>${esc(ago(item.received))}</small>` : '<small></small>'
  return `<article class="v2-ticket"><div class="v2-ticket-head"><div class="v2-ticket-id"><b>${lucide('message-square-text', 15)}#${esc(item.id)}</b>${about}</div>${item.markHtml}</div><h3><a href="${esc(item.href)}">${esc(item.title)}</a></h3><p>${esc(item.summary)}</p><div class="v2-ticket-foot">${time}${item.actionHtml}</div></article>`
}

const priorities: Record<string, readonly [Tone, string]> = {
  high: ['fail', 'Alta'],
  normal: ['warn', 'Média'],
}
function priority(level: string) {
  const [tone, label] = priorities[level] ?? ['idle', level]
  return `<span class="v2-priority tone-${tone}">${lucide('chart-no-axes-column', 14)}${esc(label)}<span class="sr">, prioridade</span></span>`
}

function open(attempt: AttemptSummary) {
  const paused = attempt.status === 'paused'
  const waiting = paused ? 'Ver pausa' : 'Acompanhar'
  const label = isOpen(attempt) ? waiting : 'Ver resultado'
  return v2Link({
    href: missionHref(attempt.id),
    label,
    kind: 'soft',
    name: `${label} do chamado ${attempt.ticketNumber}`,
  })
}

function investigate(props: MissionProps, { id, spec }: TicketView) {
  const { realAgents } = props.desk
  const start = v2Form({
    csrf: props.key,
    op: 'mission-start',
    id,
    label: 'Investigar',
    icon: 'scan-search',
    name: `Investigar chamado ${spec.number}`,
    kind: 'soft',
    fields: {
      expected: nextNumber(props.desk, id),
      effort: 'light',
      ...(realAgents && { mode: 'agents' }),
    },
  })
  return splitAction(start, {
    href: href('mission-team', { id }),
    name: `Escolher agentes para o chamado ${spec.number}`,
  })
}

function missionCard(props: MissionProps, ticket: TicketView) {
  const { id, spec, received, attempts } = ticket
  const [latest] = attempts
  return card({
    id: spec.number,
    about: spec.area,
    title: spec.title,
    summary: spec.summary,
    received,
    href: href('ticket', { id }),
    markHtml: priority(spec.priority),
    actionHtml: latest ? open(latest) : investigate(props, ticket),
  })
}

/** Says what a click really does, before the click. */
function engine({ desk }: MissionProps) {
  const text = desk.realAgents
    ? 'Investigar chama o Claude real. O texto fictício do chamado vai ao provedor e gasta a sua cota.'
    : 'Sem o Claude real neste painel, a investigação é uma simulação. Os testes do laboratório rodam de verdade.'
  return `<p class="v2-fine v2-more-tickets">${text}</p>`
}

const grid = (cardsHtml: string[]) => `<div class="v2-tickets">${cardsHtml.join('')}</div>`
const all = (count: number) =>
  v2Link({
    href: href('activities'),
    label: count > shown ? `Ver todos (${count})` : 'Ver todos',
    icon: 'list',
    kind: 'link',
  })

/** Without a reading there is no count: zero would be a claim. */
function section(count: number | undefined, bodyHtml: string) {
  return `<section class="v2-section" aria-label="Chamados">${sectionTitle('Chamados', count, all(count ?? 0))}${bodyHtml}</section>`
}

/** Tickets of the fictional product: the ones that nobody investigated come first. */
export function missionTickets(props: MissionProps) {
  const tickets = props.desk
    .tickets()
    .toSorted(
      (a, b) =>
        Number(a.attempts.length > 0) - Number(b.attempts.length > 0) || b.sequence - a.sequence,
    )
  if (!tickets.length)
    return section(
      0,
      blank({
        icon: 'inbox',
        title: 'Nenhum chamado recebido',
        text: 'Os cenários de demonstração ficam em Configurações.',
        actionHtml: v2Link({
          href: href('settings') + '#cenarios',
          label: 'Abrir cenários',
          icon: 'flask-conical',
        }),
      }),
    )
  const cards = tickets.slice(0, shown).map((ticket) => missionCard(props, ticket))
  return section(tickets.length, grid(cards) + engine(props))
}

/** The card starts only what needs no choice: local checks of a ticket that has a scope. */
function rowAction({ space, key }: Props, row: TicketRow) {
  const { ticket, run, scope } = row
  const name = `chamado ${ticket.id}`
  if (run)
    return v2Link({
      href: href('flow', { id: run.id }),
      label: groupOf(row) === 'analysis' ? 'Acompanhar' : 'Ver resultado',
      name: `${groupOf(row) === 'analysis' ? 'Acompanhar' : 'Ver resultado do'} ${name}`,
      kind: 'soft',
    })
  const options = { href: href('ticket', { id: ticket.id }), name: `Opções do ${name}` }
  if (space.active || !scope) return v2Link({ href: options.href, label: 'Abrir', kind: 'outline' })
  const start = v2Form({
    csrf: key,
    op: 'start',
    id: ticket.id,
    label: 'Investigar',
    icon: 'scan-search',
    name: `Investigar ${name}`,
    kind: 'soft',
    fields: { client: 'local', snapshot: space.updated },
  })
  return splitAction(start, options)
}

function rowCard(props: Props, row: TicketRow) {
  const { ticket, arrival } = row
  return card({
    id: ticket.id,
    about: arrival ? 'Simulado' : 'Zoho Sprints',
    title: ticket.title,
    summary: ticket.description ?? 'Sem descrição na fonte.',
    received: arrival?.received ?? '',
    href: href('ticket', { id: ticket.id }),
    markHtml: row.run ? statusMark(statusOf('run', row.status)) : '',
    actionHtml: rowAction(props, row),
  })
}

/** Tickets of a real product or of the clinic. What the source does not tell is not shown. */
export function productTickets(props: Props) {
  const rows = ticketRows(props.space).filter((row) => groupOf(row) !== 'done')
  if (rows.length)
    return section(rows.length, grid(rows.slice(0, shown).map((row) => rowCard(props, row))))
  const failed = props.space.snapshot.gaps.some((gap) => gap.startsWith('Zoho'))
  const actionHtml = failed
    ? v2Link({ href: href('connections'), label: 'Ver conexões', icon: 'link' })
    : v2Link({ href: href('activities'), label: 'Ver chamados', icon: 'list' })
  return section(
    failed ? undefined : 0,
    blank({
      icon: failed ? 'triangle-alert' : 'inbox',
      title: failed ? 'Chamados sem leitura' : 'Nenhum chamado aberto',
      text: failed ? 'O Zoho não respondeu. Isso não quer dizer que não há chamados.' : '',
      actionHtml,
    }),
  )
}
