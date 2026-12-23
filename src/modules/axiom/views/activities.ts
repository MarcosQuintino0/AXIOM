import {
  badge,
  code,
  empty,
  esc,
  href,
  linkButton,
  notice,
  pageHeader,
  panel,
  searchBox,
  table,
  twoLines,
} from '../design/components.js'
import { plural } from '../format.js'
import type { Props } from './props.js'
import { syncForm } from './shared.js'
import { type Group, groupOf, type TicketRow, ticketRows } from './work-tickets.js'

const groups: readonly (readonly [Group, string])[] = [
  ['decision', 'Pedem decisão'],
  ['queue', 'Na fila'],
  ['done', 'Concluídos'],
]

/** The `ticket` class is what the search script filters; styles hide the whole row with it. */
function cells({ ticket, scope, status }: TicketRow) {
  const link = `<a href="${esc(href('ticket', { id: ticket.id }))}">${esc(ticket.title)}</a>`
  return [
    `<span class="ticket">${twoLines(link, 'Chamado ' + ticket.id)}</span>`,
    esc(plural(ticket.acceptanceCriteria.length, 'critério', 'critérios')),
    scope?.version ? code(scope.version) : '<span class="work-missing">Não informada</span>',
    badge('run', status),
  ]
}

function group(title: string, rows: TicketRow[]) {
  if (!rows.length) return ''
  const list = table({
    label: title,
    columns: [
      { label: 'Chamado' },
      { label: 'Critérios', optional: true },
      { label: 'Versão', optional: true },
      { label: 'Situação' },
    ],
    rowsHtml: rows.map(cells),
  })
  const count = `<small>${plural(rows.length, 'chamado', 'chamados')}</small>`
  return `<div class="work-group">${panel(title, list, count)}</div>`
}

function queue(rows: TicketRow[]) {
  if (!rows.length)
    return panel(
      'Fila de QA',
      empty({
        title: 'Nenhum chamado disponível.',
        text: 'Confira as fontes em Integrações.',
        actionHtml: linkButton({ href: href('connections'), label: 'Ver integrações' }),
      }),
    )
  return (
    searchBox('Buscar chamado', 'Buscar por título ou código') +
    '<p id="missing" hidden>Nenhum resultado para esta busca.</p>' +
    groups
      .map(([key, title]) =>
        group(
          title,
          rows.filter((row) => groupOf(row.status) === key),
        ),
      )
      .join('')
  )
}

/** Minhas atividades. */
export function activities(props: Props) {
  const { space } = props
  return (
    pageHeader({
      title: 'Minhas atividades',
      subtitle: 'Chamados do Zoho Sprints que estão no seu escopo',
      actionsHtml: syncForm(props),
    }) +
    space.snapshot.gaps.map((gap) => notice('warn', gap)).join('') +
    queue(ticketRows(space))
  )
}
