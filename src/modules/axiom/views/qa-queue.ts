/** Fila de QA: the two chosen columns of the Zoho board, side by side in the main page. */
import {
  blank,
  esc,
  href,
  lucide,
  type LucideName,
  notice,
  sectionTitle,
  v2Form,
  v2Link,
} from '../design/components.js'
import { plural, when } from '../format.js'
import type { BoardReading, BoardTicket, Column } from '../zoho/board-model.js'
import type { ConnectionStatus } from '../zoho/link.js'
import type { QaQueue } from '../zoho/qa-queue.js'
import type { Props } from './props.js'
import { codeLink, owner, tag, titleTags, typeTag } from './qa-parts.js'

const anchor = '#fila-qa'
const shownAtFirst = 4
const reserved = 2
const setupHref = href('connections') + anchor

/** Up to two active tickets, then the backlog, then the remaining active ones. */
export function firstCards(backlog: number, active: number) {
  const first = Math.min(reserved, active)
  const waiting = Math.min(shownAtFirst - first, backlog)
  return { backlog: waiting, active: Math.min(shownAtFirst - waiting, active) }
}

function card(queue: QaQueue, ticket: BoardTicket) {
  const { details } = queue.detail(ticket.id)
  const address = href('ticket', { id: ticket.id })
  const count = details?.children.length
  const tags = [
    titleTags(ticket, Boolean(ticket.parent)),
    ticket.parent ? tag('corner-down-right', 'Subitem') : '',
    details?.confirmedReleases?.length ? tag('tags', details.confirmedReleases.join(', ')) : '',
    count ? tag('list-tree', plural(count, 'subitem', 'subitens')) : '',
  ].join('')
  const action = v2Link({
    href: address + '#investigar',
    label: 'Investigar',
    icon: 'scan-search',
    kind: 'soft',
    name: `Investigar chamado ${ticket.code}`,
  })
  return `<article class="v2-ticket v2-qa-card"><div class="v2-ticket-head">${codeLink(ticket)}${typeTag(ticket)}</div><h3><a href="${esc(address)}">${esc(ticket.title)}</a></h3>${tags && `<div class="v2-qa-tags">${tags}</div>`}<div class="v2-ticket-foot">${owner(ticket)}${action}</div></article>`
}

interface Lane {
  column: Column
  icon: LucideName
  tone: 'warn' | 'run'
  name: string
  tickets: BoardTicket[]
  shown: number
  width: number
}

function lane(queue: QaQueue, { icon, tone, name, tickets, shown, width, column }: Lane) {
  const cards = tickets.slice(0, shown).map((ticket) => card(queue, ticket))
  const hidden = tickets.length - cards.length
  const none = tickets.length
    ? `<p class="v2-fine">${plural(hidden, 'chamado recolhido', 'chamados recolhidos')}.</p>`
    : '<p class="v2-fine">Nenhum chamado nesta coluna.</p>'
  const body = cards.length ? `<div class="v2-qa-cards">${cards.join('')}</div>` : none
  return `<section class="v2-lane v2-n${width}" aria-labelledby="fila-${column}"><header class="v2-lane-head"><span class="v2-lane-icon tone-${tone}">${lucide(icon, 18)}</span><h3 id="fila-${column}">${esc(name)}</h3><span class="v2-count">${tickets.length}<span class="sr"> ${tickets.length === 1 ? 'chamado' : 'chamados'}</span></span></header>${body}</section>`
}

/** The proportion follows the first cards, so opening the rest never moves the columns. */
function lanes(queue: QaQueue, { tickets }: BoardReading, all: boolean) {
  const { board } = queue
  if (!board) return ''
  const backlog = tickets.filter((ticket) => ticket.column === 'backlog')
  const active = tickets.filter((ticket) => ticket.column === 'active')
  const first = firstCards(backlog.length, active.length)
  const left = Math.min(3, Math.max(1, first.backlog))
  const right = Math.min(4 - left, Math.max(1, first.active))
  const hidden = tickets.length - first.backlog - first.active
  const more = v2Link({
    href: (all ? href('home') : href('home', { fila: 'todos' })) + anchor,
    label: all ? 'Mostrar menos' : `Mostrar mais ${plural(hidden, 'chamado', 'chamados')}`,
    icon: all ? 'chevron-up' : 'chevron-down',
    kind: 'outline',
  })
  const columns = [
    {
      column: 'backlog' as const,
      icon: 'clock' as const,
      tone: 'warn' as const,
      name: board.backlog.name,
      tickets: backlog,
      shown: all ? backlog.length : first.backlog,
      width: left,
    },
    {
      column: 'active' as const,
      icon: 'flask-conical' as const,
      tone: 'run' as const,
      name: board.active.name,
      tickets: active,
      shown: all ? active.length : first.active,
      width: right,
    },
  ]
  const even = left === right ? ' v2-even' : ''
  return `<div class="v2-lanes${even}">${columns.map((column) => lane(queue, column)).join('')}</div>${hidden > 0 ? `<div class="v2-qa-more">${more}</div>` : ''}`
}

function section(count: number | undefined, asideHtml: string, bodyHtml: string) {
  return `<section class="v2-section v2-qa" id="fila-qa" aria-label="Fila de QA">${sectionTitle('Fila de QA', count, asideHtml)}${bodyHtml}</section>`
}

/** The way to a queue that does not exist yet, with the reason in words. */
function invitation(status: ConnectionStatus, pending: boolean, problem: string) {
  const [title, text, label] = pending
    ? [
        'A conexão com o Zoho ainda não foi verificada',
        'Use Sincronizar em Integrações para ler este produto.',
        'Abrir Integrações',
      ]
    : status.state === 'off'
      ? [
          'Conecte o Zoho Sprints para ver a Fila de QA',
          'Depois da conexão, escolha a equipe, o quadro e as duas colunas da homologação.',
          'Conectar o Zoho',
        ]
      : status.state === 'error'
        ? ['Verifique a conexão com o Zoho', status.message ?? '', 'Ver conexão']
        : [
            'Falta escolher o quadro da Fila de QA',
            problem || 'Informe a equipe, o projeto e as duas colunas da homologação.',
            'Configurar a fila',
          ]
  return blank({
    icon: status.state === 'error' ? 'triangle-alert' : 'link',
    title,
    text,
    actionHtml: v2Link({ href: setupHref, label, kind: 'primary' }),
  })
}

/** Without any answer from the source there is no count and no empty column. */
function unread(queue: QaQueue, status: ConnectionStatus) {
  if (queue.busy)
    return blank({
      icon: 'loader-circle',
      title: 'Lendo a fila no Zoho',
      text: 'Os chamados aparecem aqui assim que a leitura terminar.',
    })
  const reason = queue.problem || status.message || 'Ainda não houve uma leitura.'
  return blank({
    icon: 'triangle-alert',
    title: 'Fila sem leitura',
    text: `${reason} Isso não quer dizer que não há chamados.`,
    actionHtml: v2Link({ href: setupHref, label: 'Ver conexão', icon: 'link' }),
  })
}

function warnings(queue: QaQueue, reading: BoardReading, status: ConnectionStatus) {
  const reason = queue.problem || (status.state === 'connected' ? '' : status.message)
  const old = reason
    ? notice('warn', `${reason} A fila abaixo é de ${when(reading.readAt)}.`, {
        lead: 'A última leitura falhou.',
      })
    : ''
  const cut = reading.partial
    ? notice('warn', 'O quadro tem mais chamados do que a AXIOM leu. Os totais estão incompletos.')
    : ''
  return old + cut
}

/** Undefined when this product has no queue to show, such as a demonstration. */
export function qaQueue({ space, params }: Props): string {
  const { queue, zoho, zohoPending } = space
  if (!queue || !zoho) return ''
  const status = zoho.status()
  const { board, reading } = queue
  if (!board || zohoPending || (!reading && status.state !== 'connected' && !queue.busy))
    return section(undefined, '', invitation(status, zohoPending, queue.problem))
  const settings = v2Link({
    href: setupHref,
    label: board.project.name,
    icon: 'folder-kanban',
    kind: 'link',
    name: `Quadro ${board.project.name}, abrir configuração`,
  })
  if (!reading) return section(undefined, settings, unread(queue, status))
  const age = `<small>${queue.busy ? 'Lendo de novo. ' : ''}Lida: ${esc(when(reading.readAt))}</small>`
  const all = params.get('fila') === 'todos'
  return section(
    reading.partial ? undefined : reading.tickets.length,
    `<div class="v2-row">${age}${settings}</div>`,
    warnings(queue, reading, status) + lanes(queue, reading, all),
  )
}

/** Reads one ticket again, when the person asks. */
export const rereadTicket = (key: string, product: string, id: string) =>
  v2Form({
    csrf: key,
    op: 'zoho-ticket',
    id: product,
    label: 'Atualizar chamado',
    icon: 'refresh-cw',
    kind: 'link',
    fields: { ticket: id },
  })
