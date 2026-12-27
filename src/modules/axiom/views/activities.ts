import {
  badge,
  code,
  empty,
  esc,
  filters,
  href,
  linkButton,
  notice,
  pageHeader,
  panel,
  searchBox,
  simulated,
  table,
  twoLines,
} from '../design/components.js'
import { plural, when } from '../format.js'
import type { Workspace } from '../workspace.js'
import type { Props } from './props.js'
import { syncForm } from './shared.js'
import { type Group, groupOf, type TicketRow, ticketRows } from './work-tickets.js'

const groups: readonly (readonly [Group, string, string])[] = [
  ['new', 'Novos', 'Faltam ler e analisar'],
  ['analysis', 'Em análise', 'O fluxo está em andamento'],
  ['decision', 'Para decidir', 'O fluxo parou e falta a sua decisão'],
  ['done', 'Concluídos', 'Aprovados ou encerrados'],
]
const shows = [
  { value: 'open', label: 'Abertos', has: (group: Group) => group !== 'done' },
  { value: 'done', label: 'Concluídos', has: (group: Group) => group === 'done' },
  { value: 'all', label: 'Todos', has: () => true },
] as const
type Show = (typeof shows)[number]

/** A closed ticket that never ran is not waiting for anything. */
const situation = ({ arrival, run, status }: TicketRow) =>
  badge('run', arrival?.closed && !run ? 'Encerrado' : status)

/** The `ticket` class is what the search script filters; styles hide the whole row with it. */
function cells(row: TicketRow, withArrival: boolean) {
  const { ticket, scope, arrival } = row
  const link = `<a href="${esc(href('ticket', { id: ticket.id }))}">${esc(ticket.title)}</a>`
  const received = arrival ? esc(when(arrival.received)) : ''
  return [
    `<span class="ticket">${twoLines(link, 'Chamado ' + ticket.id)}</span>`,
    esc(plural(ticket.acceptanceCriteria.length, 'critério', 'critérios')),
    scope?.version ? code(scope.version) : '<span class="work-missing">Não informada</span>',
    ...(withArrival ? [received] : []),
    `<span class="row">${situation(row)}${arrival ? simulated() : ''}</span>`,
  ]
}

function group(title: string, hint: string, rows: TicketRow[]) {
  if (!rows.length) return ''
  const withArrival = rows.some((row) => row.arrival)
  const list = table({
    label: title,
    columns: [
      { label: 'Chamado' },
      { label: 'Critérios', optional: true },
      { label: 'Versão', optional: true },
      ...(withArrival ? [{ label: 'Chegou', optional: true }] : []),
      { label: 'Situação' },
    ],
    rowsHtml: rows.map((row) => cells(row, withArrival)),
  })
  const count = `<small>${plural(rows.length, 'chamado', 'chamados')}. ${hint}.</small>`
  return `<div class="work-group">${panel(title, list, count)}</div>`
}

const simulateLink = (space: Workspace) =>
  space.product
    ? linkButton({
        href: href('simulate'),
        label: 'Simular chamado',
        kind: 'primary',
        icon: 'flask',
      })
    : ''

function none(space: Workspace) {
  const real = space.product
    ? { text: 'Simule um chamado para ensaiar o processo.' }
    : {
        text: 'Confira as fontes em Conexões.',
        actionHtml: linkButton({ href: href('connections'), label: 'Ver conexões' }),
      }
  return panel('Fila de QA', empty({ title: 'Nenhum chamado disponível.', ...real }))
}

function choice(rows: TicketRow[], current: Show) {
  const items = shows.map((show) => ({
    label: show.label,
    count: rows.filter((row) => show.has(groupOf(row))).length,
    href: href('activities', show.value === 'open' ? {} : { show: show.value }),
    current: show === current,
  }))
  return filters('Filtrar chamados', items)
}

function queue(space: Workspace, show: Show) {
  const rows = ticketRows(space)
  if (!rows.length) return none(space)
  const shown = rows.filter((row) => show.has(groupOf(row)))
  if (!shown.length)
    return (
      choice(rows, show) + panel(show.label, empty({ title: 'Nenhum chamado nesta situação.' }))
    )
  return (
    choice(rows, show) +
    searchBox('Buscar chamado', 'Buscar por título ou código') +
    '<p id="missing" hidden>Nenhum resultado para esta busca.</p>' +
    groups
      .map(([key, title, hint]) =>
        group(
          title,
          hint,
          shown.filter((row) => groupOf(row) === key),
        ),
      )
      .join('')
  )
}

/** The board of Zoho has its own place in the main page, with the current columns. */
const queued = ({ queue: board }: Workspace) =>
  board?.reading
    ? notice(
        'run',
        `${plural(board.reading.tickets.length, 'chamado', 'chamados')} do Zoho na Fila de QA.`,
        { actionHtml: linkButton({ href: href('home') + '#fila-qa', label: 'Abrir Fila de QA' }) },
      )
    : ''

/** Chamados. */
export function activities(props: Props) {
  const { space, params } = props
  const show = shows.find((item) => item.value === params.get('show')) ?? shows[0]
  return (
    pageHeader({
      title: 'Chamados',
      subtitle: space.product
        ? `Tudo que chegou para ${space.profile.product}`
        : 'Chamados do Zoho Sprints que estão no seu escopo',
      actionsHtml: syncForm(props) + simulateLink(space),
    }) +
    space.snapshot.gaps
      .filter((gap) => gap.startsWith('Zoho'))
      .map((gap) => notice('warn', gap))
      .join('') +
    queued(space) +
    queue(space, show)
  )
}
