/** Release Notes: the choice of a ticket and the request of one note, with no written text. */
import {
  backLink,
  blank,
  choices,
  crumbLink,
  esc,
  href,
  mark,
  notice,
  pageTitle,
  searchBox,
  sectionTitle,
  trail,
  v2Form,
  v2Link,
} from '../design/components.js'
import { block } from '../design/v2-detail.js'
import { when } from '../format.js'
import { type NoteKind, noteKinds, type NoteRequest } from '../release-note-store.js'
import { findNoteTicket, noteHref, type NoteTicket, noteTickets } from '../release-notes.js'
import { unavailable } from './mission-shared.js'
import type { Props } from './props.js'

const kinds: Record<NoteKind, { title: string; text: string }> = {
  bug: { title: 'BUG', text: 'Correção de um erro. Modelo em breve.' },
  improvement: { title: 'Melhoria', text: 'Algo novo ou aprimorado. Modelo em breve.' },
  legal: { title: 'Atendimento legal', text: 'Adequação a uma lei ou norma. Modelo em breve.' },
}

const requested = ({ kind }: NoteRequest) =>
  mark('run', 'bookmark', `Solicitada · ${kinds[kind].title}`)

type RowTicket = Pick<NoteTicket, 'id' | 'code' | 'title' | 'source'>

/** The class `ticket` is what the search of the page filters. */
function row(ticket: RowTicket, request?: NoteRequest) {
  const label = request ? 'Ver solicitação' : 'Criar Release Note'
  const open = v2Link({
    href: noteHref(ticket.id),
    label,
    kind: request ? 'outline' : 'soft',
    name: `${label} do chamado ${ticket.code ?? ticket.id}`,
  })
  return `<li class="ticket v2-note"><div class="v2-note-text"><strong>${esc(ticket.title)}</strong><small>Chamado ${esc(ticket.code ?? ticket.id)} · ${esc(ticket.source)}</small></div><div class="v2-row">${request ? requested(request) : ''}${open}</div></li>`
}

function group(title: string, rowsHtml: string[]) {
  if (!rowsHtml.length) return ''
  return `<section class="v2-note-group">${sectionTitle(title, rowsHtml.length)}<ul class="v2-sheet v2-notes">${rowsHtml.join('')}</ul></section>`
}

/** Without a reading of the source, an empty list does not mean that there are no tickets. */
function nothing({ space }: Props) {
  if (space.snapshot.gaps.some((gap) => gap.startsWith('Zoho')))
    return blank({
      icon: 'triangle-alert',
      title: 'Chamados sem leitura',
      text: 'O Zoho não respondeu. Isso não quer dizer que não há chamados.',
      actionHtml: v2Link({ href: href('connections'), label: 'Ver conexões', icon: 'link' }),
    })
  const action = space.options.desk
    ? { href: href('settings') + '#cenarios', label: 'Abrir cenários' }
    : { href: href('activities'), label: 'Ver chamados' }
  return blank({
    icon: 'inbox',
    title: 'Nenhum chamado recebido',
    text: 'A Release Note começa por um chamado.',
    actionHtml: v2Link(action),
  })
}

const missing = { title: 'Chamado fora da leitura atual', source: 'Solicitação guardada' }

/** Release Notes: every received ticket, with or without an investigation. */
export function releaseNotes(props: Props) {
  const { space } = props
  const tickets = noteTickets(space)
  const known = new Map(tickets.map((ticket) => [ticket.id, ticket]))
  const requests = space.notes.list()
  const taken = new Set(requests.map((request) => request.ticket))
  const saved = requests.map((request) =>
    row(
      known.get(request.ticket) ?? { id: request.ticket, code: request.ticket, ...missing },
      request,
    ),
  )
  const free = tickets.filter((ticket) => !taken.has(ticket.id)).map((ticket) => row(ticket))
  const list = saved.length + free.length
  const search =
    searchBox('Buscar chamado', 'Buscar por título ou código') +
    '<p id="missing" role="status" hidden>Nenhum chamado encontrado nesta busca.</p>'
  const body = search + group('Solicitadas', saved) + group('Escolha um chamado', free)
  return `<div class="v2-wide v2-note-page"><p>Nem todo chamado precisa de Release Note. Crie só para os que você escolher.</p>${list ? body : nothing(props)}</div>`
}

/** What the person asked for, told apart from a text that does not exist yet. */
function state(request: NoteRequest) {
  const { kind, created, changed } = request
  const again = changed === created ? '' : ` Última troca de tipo: ${when(changed)}.`
  return notice(
    'run',
    `Tipo: ${kinds[kind].title}. Data do pedido: ${when(created)}.${again} O texto ainda não foi gerado e nada foi enviado.`,
    { lead: 'Solicitação guardada.', icon: 'check' },
  )
}

const undo = ({ key }: Props, id: string) =>
  v2Form({
    csrf: key,
    op: 'release-undo',
    id,
    label: 'Desfazer solicitação',
    icon: 'rotate-ccw',
    kind: 'link',
  })

/** Says where the marked choice came from, so that nobody takes it for a decision. */
function hint({ type, suggestion }: NoteTicket) {
  if (!type) return ''
  const text = suggestion
    ? `O item é do tipo ${type}, por isso ${kinds[suggestion].title} já vem marcado. Confira antes de solicitar.`
    : `O item é do tipo ${type}, que não indica um modelo. Escolha o que combina.`
  return `<p class="v2-fine">${esc(text)}</p>`
}

function requestBlock(props: Props, ticket: NoteTicket, request: NoteRequest | undefined) {
  const form = v2Form({
    csrf: props.key,
    op: 'release-request',
    id: ticket.id,
    label: request ? 'Salvar tipo' : 'Solicitar Release Note',
    icon: 'check',
    kind: 'primary',
    bodyHtml: choices({
      name: 'kind',
      legend: 'Tipo da Release Note',
      selected: request?.kind ?? ticket.suggestion ?? '',
      required: true,
      options: noteKinds.map((kind) => ({ value: kind, ...kinds[kind] })),
    }),
  })
  const intro =
    '<p>A escolha fica guardada neste computador. Nenhum texto é gerado e nada é enviado.</p>'
  return block(
    {
      id: 'request',
      icon: 'scroll-text',
      title: request ? 'Sua solicitação' : 'Escolha o tipo',
      asideHtml: mark('idle', 'clock', 'Modelos em breve'),
    },
    request ? state(request) : intro + hint(ticket),
    `<div class="v2-start">${form}</div>`,
    request ? undo(props, ticket.id) : '',
  )
}

function ticketBlock({ summary, description, criteria, unread }: NoteTicket) {
  const items = criteria.map((item) => `<li>${esc(item)}</li>`).join('')
  const told = summary || description
  const none = unread
    ? 'A descrição ainda não foi lida no Zoho. Atualize a página em alguns instantes.'
    : 'O chamado não trouxe descrição.'
  return block(
    { id: 'source', icon: 'clipboard-list', title: 'O que o chamado pede' },
    summary && `<p>${esc(summary)}</p>`,
    description && `<p class="v2-literal">${esc(description)}</p>`,
    told ? '' : `<p>${none}</p>`,
    items && `<h3>Critérios de aceite</h3><ul>${items}</ul>`,
  )
}

const toList = () => backLink(href('release-notes'), 'Release Notes')
const reader = (topHtml: string, blocksHtml: string) =>
  `<div class="v2-reader">${topHtml}<div class="v2-stream">${blocksHtml}</div></div>`

/** A request whose ticket is no longer in the source can still be undone. */
function lost(props: Props, request: NoteRequest) {
  const title = pageTitle({ title: missing.title, subtitle: `Chamado ${request.ticket}` })
  const body = block(
    { id: 'request', icon: 'scroll-text', title: 'Sua solicitação' },
    '<p>A última leitura da fonte não trouxe este chamado. A solicitação continua guardada.</p>',
    state(request),
    undo(props, request.ticket),
  )
  return reader(trail(toList()) + title, body)
}

/** Release Note of one ticket. The investigation is never read as content. */
export function releaseNote(props: Props) {
  const { space, id } = props
  const ticket = findNoteTicket(space, id)
  const request = space.notes.find(ticket?.id ?? id)
  if (ticket) {
    const links = trail(
      toList(),
      crumbLink(ticket.href, `Chamado ${ticket.code ?? ticket.id}`, 'clipboard-list'),
    )
    const title = pageTitle({
      title: `Release Note: ${ticket.title}`,
      subtitle: `Chamado ${ticket.code ?? ticket.id} · ${ticket.source}`,
    })
    return reader(links + title, ticketBlock(ticket) + requestBlock(props, ticket, request))
  }
  if (request) return lost(props, request)
  return unavailable('Release Note indisponível', 'release-notes', 'Release Notes')
}
