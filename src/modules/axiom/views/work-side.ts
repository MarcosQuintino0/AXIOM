import {
  badge,
  code,
  empty,
  entry,
  type Fact,
  facts,
  href,
  panel,
  textLink,
} from '../design/components.js'
import { plural } from '../format.js'
import type { Automation } from '../health.js'
import { authorizedOrigin } from '../probes.js'
import type { Workspace } from '../workspace.js'
import { groupOf, type TicketRow } from './work-tickets.js'

const queueLimit = 5

/** The configured lab address, or why it cannot be used. */
export function target(space: Workspace) {
  try {
    return authorizedOrigin(space.profile.base)
  } catch {
    return 'Origem inválida · Verifique o perfil'
  }
}

function queued(row: TicketRow) {
  const { id, title, acceptanceCriteria } = row.ticket
  const criteria = plural(acceptanceCriteria.length, 'critério', 'critérios')
  return entry({
    href: href('ticket', { id }),
    title,
    detail: `Chamado ${id}, ${criteria}`,
    asideHtml: row.status === 'pending' ? '' : badge('run', row.status),
  })
}

/** The first tickets still waiting for a verdict. */
export function queuePanel(rows: TicketRow[]) {
  const waiting = rows.filter((row) => groupOf(row.status) === 'queue')
  const list =
    waiting.slice(0, queueLimit).map(queued).join('') ||
    empty({ title: 'Nenhum chamado pendente.' })
  const all = textLink({ href: href('activities'), label: 'Todos os chamados →' })
  return panel('Próximos na fila', `<div class="work-queue">${list}</div><div>${all}</div>`)
}

function ticketFact(space: Workspace) {
  const configured = space.profile.sources.ids.length
  const read = space.snapshot.tickets.length
  if (read < configured) return `${read} de ${configured} chamados lidos`
  return plural(read, 'chamado lido', 'chamados lidos')
}

function projectFact(items: Automation[]) {
  if (!items.length) return 'Nenhum projeto configurado'
  const read = items.filter((item) => item.runs.length).length
  return `${read} de ${plural(items.length, 'projeto lido', 'projetos lidos')}`
}

/** What the last read of each source proves. */
export function sourcesPanel(space: Workspace, items: Automation[]) {
  const list: Fact[] = [
    { name: 'Zoho Sprints', value: ticketFact(space) },
    { name: 'GitLab', value: projectFact(items) },
    { name: 'Laboratório', valueHtml: code(target(space)) },
  ]
  const more = textLink({ href: href('connections'), label: 'Integrações', icon: 'arrow' })
  return panel('Fontes', facts(list), more)
}
