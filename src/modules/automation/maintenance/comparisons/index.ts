import type { MaintenanceContext, MaintenanceFinding } from '../model.js'
import type { ComparisonSummary } from '../reports.js'
import { compareText } from '../view.js'
import { coverageGaps } from './coverage.js'
import { type CaseIndex, compareLabels, indexRun } from './inventory.js'
import type { ComparisonReport, ComparisonRow, CoverageGap } from './model.js'
import { compareRuns } from './reduction.js'
import { buildRow } from './rows.js'

export type { ComparisonReport } from './model.js'

const LIMIT =
  'Só entram comparações registradas pela captura; asserções fora dela são invisíveis. ' +
  '"complete" vale apenas para as entradas declaradas neste pedido.'

function rowsOf(cases: Map<string, CaseIndex>): ComparisonRow[] {
  return [...cases.values()].flatMap((index) =>
    [...index.groups.values()].map((group) => buildRow(index, group, group)),
  )
}

/** A stale run is no evidence of the evaluated revision, so it is never compared. */
function inventory(context: MaintenanceContext) {
  const { current, baseline, requirements } = context
  const cases = current
    ? indexRun(current, requirements.requirements)
    : new Map<string, CaseIndex>()
  const comparable = current && baseline && current.freshness !== 'other-revision'
  const compared = comparable
    ? compareRuns(cases, indexRun(baseline.evidence, baseline.requirements.requirements))
    : { rows: rowsOf(cases), totals: null }
  const rows = compared.rows.sort(
    (left, right) => compareLabels(left, right) || compareText(left.case, right.case),
  )
  return { rows, totals: compared.totals, gaps: coverageGaps(context, cases) }
}

function coverageState({ current }: MaintenanceContext, gaps: CoverageGap[]) {
  if (!current) return 'not-executed'
  return gaps.length ? 'partial' : 'complete'
}

function summaryOf(
  context: MaintenanceContext,
  { rows, totals, gaps }: ReturnType<typeof inventory>,
): ComparisonSummary {
  const ran = rows.filter(({ relation }) => relation !== null)
  return {
    comparisons: ran.length,
    withoutRequirement: ran.filter(({ relation }) => relation === 'without-requirement').length,
    reduced: totals ? totals.filter(({ reduced }) => reduced).length : null,
    coverage: coverageState(context, gaps),
  }
}

function identify({ current }: MaintenanceContext): ComparisonReport['evidence'] {
  if (!current) return null
  const { id, batch, freshness } = current
  return { id, delivery: batch.delivery, testRevision: batch.scope.testRevision, freshness }
}

function findingKey({ code, requirement, rule, file, message }: MaintenanceFinding) {
  return JSON.stringify([code, requirement ?? '', rule ?? '', file ?? '', message])
}

/** Counts of the inventory, as the map shows them. */
export function summarizeComparisons(context: MaintenanceContext): ComparisonSummary {
  return summaryOf(context, inventory(context))
}

/**
 * Inventory the comparisons that the current run captured and relate them to the requirements.
 * Expected and observed values are never part of the report, and no status grants acceptance.
 */
export function reportComparisons(context: MaintenanceContext): ComparisonReport {
  const found = inventory(context)
  const summary = summaryOf(context, found)
  const open =
    summary.coverage !== 'complete' ||
    context.findings.length > 0 ||
    (summary.reduced ?? 0) > 0 ||
    found.rows.some(
      (row) =>
        (row.relation !== null && row.relation !== 'declared') || row.baseline?.requirementLost,
    )
  return {
    schema: 1,
    kind: 'automation-comparisons',
    acceptance: 'not-granted',
    status: open ? 'review' : 'complete',
    evidence: identify(context),
    baseline: context.baseline?.evidence.id ?? null,
    coverage: { state: summary.coverage, gaps: found.gaps, limit: LIMIT },
    summary,
    rows: found.rows,
    totals: found.totals,
    findings: [...context.findings].sort((left, right) =>
      compareText(findingKey(left), findingKey(right)),
    ),
  }
}
