import { planImpact } from '../impact/index.js'
import type { MaintenanceContext } from '../model.js'
import type { ImpactReport, TaskSummary } from '../reports.js'
import { compareText } from '../view.js'
import { reportRedundancies } from './redundancies.js'
import { acceptanceScope, belongs, buildSheet, type Desk, openDesk } from './sheet.js'

function sheetsOf(desk: Desk) {
  return desk.impact.queue.map((item) => buildSheet(desk, item))
}

/** Blocking findings that no sheet shows, so that they do not vanish. */
function unassigned({ impact }: Desk) {
  return impact.findings
    .filter(
      (finding) =>
        finding.severity === 'blocker' && !impact.queue.some((item) => belongs(item, finding)),
    )
    .sort((a, b) => compareText(JSON.stringify(a), JSON.stringify(b)))
}

function statusOf({ impact }: Desk) {
  if (impact.status === 'blocked') return 'blocked' as const
  return impact.queue.length ? ('queued' as const) : ('empty' as const)
}

function indexOf(desk: Desk) {
  const items = sheetsOf(desk).map(({ item, status, size, omitted, unavailable, questions }) => ({
    id: item.id,
    position: item.position,
    risk: item.risk,
    certainty: item.certainty,
    status,
    sheetBytes: size.sheetBytes,
    contextBytes: size.contextBytes,
    omissions: omitted.map(({ kind, count, reason }) => ({ kind, count, reason })),
    unavailable: unavailable.length,
    questions: questions.length,
  }))
  return {
    schema: 1 as const,
    kind: 'automation-tasks' as const,
    acceptance: 'not-granted' as const,
    status: statusOf(desk),
    note: items.length
      ? 'Peça a ficha de um item com: qa automation maintenance tasks PEDIDO.json ID'
      : 'A fila está vazia. Isso não é aceitação e não dispensa a suíte completa.',
    items,
    unassignedBlockers: unassigned(desk),
    scope: acceptanceScope(desk),
  }
}

/**
 * Without an ID, return the compact index of the maintenance queue. With the stable ID of an item,
 * return its work sheet. Offline and read-only.
 *
 * @throws when the ID is not in the queue; positions and partial IDs are not resolved.
 */
export async function reportTasks(context: MaintenanceContext, item?: string) {
  const desk = openDesk(context, await planImpact(context))
  if (item === undefined) return indexOf(desk)
  const found = desk.impact.queue.find(({ id }) => id === item)
  if (!found)
    throw new Error(
      'Não há item com esse ID na fila. Use o ID completo mostrado por: qa automation maintenance tasks PEDIDO.json',
    )
  return buildSheet(desk, found)
}

/** Count the sheets of an impact report that was already computed. */
export function summarizeTasks(context: MaintenanceContext, impact: ImpactReport): TaskSummary {
  const sheets = sheetsOf(openDesk(context, impact))
  const sizes = sheets.map(({ size }) => size.sheetBytes)
  return {
    items: sheets.length,
    bytes: sizes.length
      ? {
          smallest: sizes.reduce((a, b) => Math.min(a, b)),
          largest: sizes.reduce((a, b) => Math.max(a, b)),
        }
      : null,
    itemsWithOmissions: sheets.filter(
      ({ omitted, unavailable }) => omitted.length || unavailable.length,
    ).length,
    redundancyCandidates: reportRedundancies(context).summary.candidates,
  }
}
