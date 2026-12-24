import { badge, href } from '../design/components.js'
import { type Check, checks } from '../evidence.js'
import { plural, when } from '../format.js'
import { type Automation, severalBranches } from '../health.js'
import type { Workspace } from '../workspace.js'
import { readable, unreadable } from './flow-record.js'
import { groupOf, type TicketRow } from './work-tickets.js'

/** One thing that waits for a decision, with the facts that prove it. */
export interface Need {
  badgeHtml: string
  title: string
  detail: string
  href: string
  action: string
}

const rejected = new Set(['failed', 'error'])

const confirmed = (check: Check) =>
  check.status === 'failed' && check.actual === check.repeat && check.actual !== check.expected

function rejection(recorded: Check[]) {
  const count = recorded.filter(confirmed).length
  if (!count) return 'O parecer registrou uma reprovação.'
  const subject = plural(count, 'verificação deu', 'verificações deram')
  return `${subject} valor diferente do esperado, nas duas leituras.`
}

function doubt(row: TicketRow, recorded: Check[]) {
  if (!row.scope?.version) return 'Falta informar a versão, por isso nenhum teste rodou.'
  if (!row.scope.probes.length) return 'Nenhuma verificação está configurada.'
  const count = recorded.filter((check) => check.status === 'unknown').length
  if (!count) return 'O parecer não chegou a um resultado.'
  return `${plural(count, 'verificação', 'verificações')} sem resultado conclusivo.`
}

function reason(space: Workspace, row: TicketRow, id: string) {
  if (row.status === 'error')
    return { text: 'O fluxo não conseguiu executar.', action: 'Ver tentativa' }
  if (row.status === 'interrupted')
    return { text: 'O fluxo não terminou, por isso não há parecer.', action: 'Ver tentativa' }
  const record = readable(space.journal, id)
  if (!record) return { text: unreadable, action: 'Ver tentativa' }
  const recorded = checks(record) ?? []
  const text = row.status === 'failed' ? rejection(recorded) : doubt(row, recorded)
  return { text, action: 'Abrir parecer' }
}

function ticketNeed(space: Workspace, row: TicketRow): Need[] {
  if (!row.run) return []
  const { text, action } = reason(space, row, row.run.id)
  return [
    {
      badgeHtml: badge('run', row.status),
      title: row.ticket.title,
      detail: `Chamado ${row.ticket.id}. ${text}`,
      href: href('flow', { id: row.run.id }),
      action,
    },
  ]
}

/** What the history proves about when it last worked; nothing when it proves nothing. */
function since(item: Automation) {
  const { lastPassed, finished } = item
  const where = severalBranches(item) ? ' dessa branch' : ''
  if (lastPassed) return ` Última execução que passou: ${when(lastPassed.updated)}.`
  if (finished.length === 1) return ` A única execução concluída que foi lida${where} falhou.`
  return ` Nenhuma das ${finished.length} execuções concluídas que foram lidas${where} passou.`
}

function automationNeed(item: Automation): Need[] {
  if (!item.failures) return []
  const partial = item.finished.length < item.runs.length
  const span =
    item.failures === 1
      ? `na última execução${partial ? ' concluída' : ''}`
      : `nas ${item.failures} últimas execuções${partial ? ' concluídas' : ''}`
  const where = severalBranches(item) ? ` da branch ${item.branch}` : ''
  const others = item.alsoFailing.length ? ` Também falhando: ${item.alsoFailing.join(', ')}.` : ''
  return [
    {
      badgeHtml: badge('pipeline', 'failed'),
      title: `A automação de ${item.kind.label} falhou ${span}${where}`,
      detail: `${item.project}, branch ${item.branch}.${since(item)}${others}`,
      href: href('runs', { project: item.project }),
      action: 'Ver execuções',
    },
  ]
}

/** Rejected tickets, then broken automations, then inconclusive tickets. */
export function needs(space: Workspace, rows: TicketRow[], automations: Automation[]): Need[] {
  const decisions = rows.filter((row) => groupOf(row.status) === 'decision')
  const tickets = (isRejected: boolean) =>
    decisions
      .filter((row) => rejected.has(row.status) === isRejected)
      .flatMap((row) => ticketNeed(space, row))
  return [...tickets(true), ...automations.flatMap(automationNeed), ...tickets(false)]
}
