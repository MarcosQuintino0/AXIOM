import {
  empty,
  href,
  linkButton,
  panel,
  type Segment,
  summary,
  textLink,
} from '../design/components.js'
import { plural } from '../format.js'
import type { Workspace } from '../workspace.js'
import { type Group, groupOf, type TicketRow } from './work-tickets.js'

const words: readonly (readonly [Group, one: string, many: string])[] = [
  ['new', 'novo', 'novos'],
  ['analysis', 'em análise', 'em análise'],
  ['decision', 'para decidir', 'para decidir'],
  ['done', 'concluído', 'concluídos'],
]

/** Green only when every concluded ticket was really approved. */
function toneOf(group: Group, rows: TicketRow[]): Segment['tone'] {
  if (group === 'new') return 'idle'
  if (group === 'analysis') return 'run'
  if (group === 'done') return rows.every((row) => row.status === 'passed') ? 'pass' : 'idle'
  return rows.some((row) => row.status === 'failed' || row.status === 'error') ? 'fail' : 'warn'
}

function title(space: Workspace, rows: TicketRow[]) {
  const configured = space.profile.sources.ids.length
  const read = rows.filter((row) => !row.arrival).length
  if (read < configured) return `${read} de ${configured} chamados lidos`
  return `${plural(rows.length, 'chamado', 'chamados')} no escopo`
}

/** How many tickets are in each situation, and the way to the list. */
export function ticketCounts(space: Workspace, rows: TicketRow[]) {
  if (!rows.length && space.product)
    return panel(
      'Chamados',
      empty({
        title: 'Nenhum chamado ainda.',
        text: 'Simule a chegada de um para ensaiar o processo de QA.',
        actionHtml: linkButton({ href: href('simulate'), label: 'Simular chamado' }),
      }),
    )
  const segments = words.map(([group, one, many]) => {
    const found = rows.filter((row) => groupOf(row) === group)
    const label = found.length === 1 ? one : many
    return { tone: toneOf(group, found), count: found.length, label }
  })
  const all = textLink({ href: href('activities'), label: 'Todos os chamados →' })
  return `<section class="panel">${summary(title(space, rows), segments)}<div>${all}</div></section>`
}
