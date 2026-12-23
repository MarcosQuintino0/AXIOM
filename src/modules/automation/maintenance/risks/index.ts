import { redact } from '../../../../context/safety.js'
import { type Risk, RISKS } from '../../risk/families.js'
import type { MaintenanceContext } from '../model.js'
import { compareText } from '../view.js'
import { classify } from './classify.js'
import type { RiskCounts, RiskReport, RiskRow } from './model.js'
import { discoverFor, type Discovery, type OperationGroup, operationGroups } from './union.js'

/** High first, then what nobody could classify, then the rest. */
const RANK: Record<Risk | 'pending', number> = { high: 0, pending: 1, medium: 2, low: 3 }

const levelOf = ({ declared, proposed }: RiskRow) =>
  RISKS.findLast((level) => level === declared || level === proposed) ?? 'pending'

const nameOf = (row: RiskRow) => row.endpoint ?? '\uffff' + row.ids.join(', ')

function rowOf(context: MaintenanceContext, group: OperationGroup): RiskRow {
  return {
    endpoint: group.endpoint === null ? null : redact(group.endpoint),
    ids: [...group.ids].sort(compareText).map(redact),
    ...classify(context, group),
    approval: 'not-granted',
  }
}

/** Totals of the rows by risk level and by status. */
export function countRisks(rows: RiskRow[]): RiskCounts {
  const counts: RiskCounts = {
    operations: rows.length,
    levels: { high: 0, medium: 0, low: 0, pending: 0 },
    statuses: { declared: 0, proposal: 0, divergent: 0, pending: 0 },
  }
  for (const row of rows) {
    counts.levels[levelOf(row)] += 1
    counts.statuses[row.status] += 1
  }
  return counts
}

function orphansOf(context: MaintenanceContext, groups: OperationGroup[]) {
  const ids = new Set(groups.flatMap((group) => [...group.ids]))
  return context.requirements.requirements.filter((item) => !ids.has(item.operation)).length
}

function limitationsOf(context: MaintenanceContext, discovery: Discovery | null, orphans: number) {
  return [
    'A proposta usa só sinais declarados ou estruturais. Ela não concede aceite nem altera o arquivo de risco.',
    ...(discovery
      ? [
          ...discovery.limitations,
          ...discovery.unavailable.map((id) => 'Fonte do inventário indisponível: ' + id),
        ]
      : [
          'Sem inventário: o escopo está incompleto; só aparecem operações dos requisitos e do risco.',
        ]),
    ...(context.operations.length ? [] : ['Sem arquivo de risco: não há risco declarado.']),
    ...(orphans
      ? [`${orphans} requisito(s) citam operação não declarada e ficaram fora da classificação.`]
      : []),
  ].map(redact)
}

/** Propose a risk for every operation without writing to the risk file or granting approval. */
export async function reportRisks(
  context: MaintenanceContext,
  grants: string[],
): Promise<RiskReport> {
  const discovery = await discoverFor(context, grants)
  const groups = operationGroups(context, discovery)
  const rows = groups
    .map((group) => rowOf(context, group))
    .sort(
      (left, right) =>
        RANK[levelOf(left)] - RANK[levelOf(right)] || compareText(nameOf(left), nameOf(right)),
    )
  const orphans = orphansOf(context, groups)
  const scoped = discovery !== null && !discovery.unavailable.length && !orphans
  const settled = rows.length > 0 && rows.every(({ status }) => status === 'declared')
  return {
    schema: 1,
    kind: 'automation-risks',
    status: scoped && settled ? 'complete' : 'review',
    counts: countRisks(rows),
    rows,
    limitations: limitationsOf(context, discovery, orphans),
  }
}
