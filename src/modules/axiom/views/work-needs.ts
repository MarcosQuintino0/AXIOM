import { badge, href, simulated } from '../design/components.js'
import { type Check, checks } from '../evidence.js'
import { plural, when } from '../format.js'
import { type Automation, runDate, severalBranches } from '../health.js'
import type { Workspace } from '../workspace.js'
import { readable, unreadable } from './flow-record.js'
import { groupOf, type TicketRow } from './work-tickets.js'

/** One thing that waits for the person, with the facts that prove it. */
export interface Need {
  badgeHtml: string
  title: string
  detail: string
  href: string
  markHtml: string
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
  if (!(row.scope.tests ?? row.scope.probes).length) return 'Nenhuma verificação está configurada.'
  const count = recorded.filter((check) => check.status === 'unknown').length
  if (!count) return 'O parecer não chegou a um resultado.'
  return `${plural(count, 'verificação', 'verificações')} sem resultado conclusivo.`
}

function reason(space: Workspace, row: TicketRow, id: string) {
  if (row.status === 'waiting') return 'O plano de teste espera a sua aprovação.'
  if (row.status === 'error') return 'O fluxo não conseguiu executar.'
  if (row.status === 'interrupted') return 'O fluxo não terminou, por isso não há parecer.'
  const record = readable(space.journal, id)
  if (!record) return unreadable
  const recorded = checks(record) ?? []
  return row.status === 'failed' ? rejection(recorded) : doubt(row, recorded)
}

function ticketNeed(space: Workspace, row: TicketRow): Need[] {
  if (!row.run) return []
  return [
    {
      badgeHtml: badge('run', row.status),
      title: row.ticket.title,
      detail: `Chamado ${row.ticket.id}. ${reason(space, row, row.run.id)}`,
      href: href('flow', { id: row.run.id }),
      markHtml: row.arrival ? simulated() : '',
    },
  ]
}

/** A simulated ticket that nobody has started yet. */
function arrivedNeed({ ticket, arrival, latest }: TicketRow): Need[] {
  if (!arrival || arrival.closed || latest) return []
  return [
    {
      badgeHtml: badge('run', 'Novo'),
      title: ticket.title,
      detail: `Chamado ${ticket.id}. Chegou: ${when(arrival.received)}. Falta a sua análise.`,
      href: href('ticket', { id: ticket.id }),
      markHtml: simulated(),
    },
  ]
}

/** What the history proves about when it last worked; nothing when it proves nothing. */
function since(item: Automation) {
  const { lastPassed, finished } = item
  const where = severalBranches(item) ? ' dessa branch' : ''
  if (lastPassed) return ` Última execução que passou: ${when(runDate(lastPassed))}.`
  if (finished.length === 1) return ` A única execução concluída que foi lida${where} falhou.`
  return ` Nenhuma das ${finished.length} execuções concluídas que foram lidas${where} passou.`
}

function automationNeed(item: Automation): Need[] {
  const [newest] = item.finished
  if (!item.failures || !newest) return []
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
      href: href('run', { project: item.project, id: newest.id }),
      markHtml: '',
    },
  ]
}

/** Rejected tickets, broken automations, plans to approve, inconclusive and new tickets. */
export function needs(space: Workspace, rows: TicketRow[], automations: Automation[]): Need[] {
  const open = rows.filter((row) => !row.arrival?.closed)
  const decisions = open.filter((row) => groupOf(row) === 'decision')
  const tickets = (list: TicketRow[]) => list.flatMap((row) => ticketNeed(space, row))
  return [
    ...tickets(decisions.filter((row) => rejected.has(row.status))),
    ...automations.flatMap(automationNeed),
    ...tickets(open.filter((row) => row.status === 'waiting')),
    ...tickets(decisions.filter((row) => !rejected.has(row.status))),
    ...open.flatMap(arrivedNeed),
  ]
}
