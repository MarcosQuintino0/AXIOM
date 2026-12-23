import { redact } from '../../../../context/safety.js'
import { FAMILIES } from '../../risk/families.js'
import { buildCoverage, coverageNeedsReview } from '../coverage/index.js'
import type { CoverageView } from '../coverage/model.js'
import type { MaintenanceContext, MaintenanceFinding } from '../model.js'
import { countRisks } from '../risks/index.js'
import { compareText } from '../view.js'
import { comparisonConcerns } from './concerns.js'
import { gapQueue } from './gaps.js'
import type {
  ApiMap,
  GapItem,
  MapParts,
  MapStatus,
  MapSummary,
  OperationNode,
  Presence,
} from './model.js'
import { indexParts, requirementNode, ruleNode } from './nodes.js'
import { buildOperations } from './operations.js'

function findingsOf(context: MaintenanceContext, { proofs, efficacy, impact }: MapParts) {
  const all = [context.findings, proofs.findings, efficacy.findings, impact.findings].flat()
  const unique = new Map(all.map((item) => [JSON.stringify(item), item]))
  const order = (item: MaintenanceFinding) =>
    [item.severity, item.code, item.rule, item.requirement, item.file, item.message].join('\n')
  return [...unique.values()].sort((left, right) => compareText(order(left), order(right)))
}

function limitationsOf(context: MaintenanceContext, { discovery }: MapParts) {
  return [
    'O mapa mostra o que foi declarado e executado nas entradas informadas. Ele não concede aceite.',
    ...(context.current ? [] : ['Nenhuma execução atual foi informada; nada conta como provado.']),
    ...(context.operations.length
      ? []
      : ['Sem arquivo de risco: as famílias de teste não foram avaliadas.']),
    ...(discovery
      ? [
          ...discovery.limitations,
          ...discovery.unavailable.map((id) => 'Fonte do inventário indisponível: ' + id),
        ]
      : ['Sem inventário: só aparecem as operações citadas nos requisitos e no risco.']),
  ]
}

/** Blockers win; any report in review, finding, gap or comparison concern prevents `complete`. */
function statusOf(
  parts: MapParts,
  findings: MaintenanceFinding[],
  gaps: GapItem[],
  coverage: CoverageView | null,
): MapStatus {
  const reports = [parts.proofs.status, parts.impact.status, parts.efficacy.status]
  if (reports.includes('blocked') || findings.some(({ severity }) => severity === 'blocker'))
    return 'blocked'
  if (coverage && coverage.blockers.fields + coverage.blockers.access > 0) return 'blocked'
  const open =
    (coverage !== null && coverageNeedsReview(coverage)) ||
    reports.includes('review') ||
    findings.length > 0 ||
    gaps.length > 0 ||
    comparisonConcerns(parts.comparisons ?? null).length > 0
  return open ? 'review' : 'complete'
}

function presenceCounts(operations: OperationNode[]): Record<Presence, number> {
  const counts = { confirmed: 0, candidate: 0, unknown: 0 }
  for (const { presence } of operations) counts[presence] += 1
  return counts
}

function summaryOf(
  operations: OperationNode[],
  semOperacao: ApiMap['semOperacao'],
  context: MaintenanceContext,
  parts: MapParts,
): MapSummary {
  const proofs = { proven: 0, failed: 0, missing: 0, doubtful: 0, 'not-executed': 0 }
  const nested = operations.flatMap((item) =>
    item.rules.flatMap((rule) =>
      rule.cases.flatMap((entry) => entry.steps.flatMap((group) => group.requirements)),
    ),
  )
  for (const { proof } of [...nested, ...semOperacao.requirements]) proofs[proof.state] += 1
  return {
    operations: operations.length,
    operationsInInventory: operations.filter((item) => item.inInventory).length,
    operationsWithoutRule: operations.filter((item) => !item.rules.length).length,
    rules: context.catalog.rules.length,
    rulesWithoutOperation: semOperacao.rules.length,
    requirements: context.requirements.requirements.length,
    requirementsWithoutOperation: semOperacao.requirements.length,
    proofs,
    familyGaps: operations.flatMap((item) => item.families).filter((cell) => cell.status === 'gap')
      .length,
    queue: parts.impact.queue.length,
    notAssessedCells: operations
      .flatMap((item) => item.families)
      .filter((cell) => cell.status === 'not-assessed').length,
    operationsWithoutPlan: operations.filter((item) => !planned(context, item)).length,
    requirementsWithoutCase: operations.flatMap((item) => item.links.missingFromInventory).length,
    presence: presenceCounts(operations),
  }
}

const planned = (context: MaintenanceContext, node: OperationNode) =>
  context.operations.some(({ id }) => node.ids.includes(id))

function roundsOf(operations: OperationNode[], parts: MapParts) {
  const rows = operations.map((node) => ({
    ...node.classification,
    endpoint: node.endpoint,
    ids: node.ids,
    approval: 'not-granted' as const,
  }))
  return {
    comparisons: parts.comparisons ?? null,
    risks: countRisks(rows),
    tasks: parts.tasks ?? null,
  }
}

function efficacyOf({ status, rules, transitions, trials }: MapParts['efficacy']) {
  return { status, rules, transitions, trials }
}

/** Serialize the model with every input string redacted. */
export function serializeApiMap(map: ApiMap) {
  const safe = (_key: string, value: unknown) => (typeof value === 'string' ? redact(value) : value)
  return JSON.stringify(map, safe, 2) + '\n'
}

/** Compose the reports into one deterministic model. Pure: no clock, file or recomputation. */
export function buildApiMap(context: MaintenanceContext, parts: MapParts): ApiMap {
  const { proofs, efficacy, impact, discovery } = parts
  const index = indexParts(context, parts)
  const { operations, columns, orphans, rules } = buildOperations(index)
  const semOperacao = {
    rules: rules.map((rule) => ruleNode(index, rule, [])),
    requirements: [...orphans]
      .sort((left, right) => compareText(left.id, right.id))
      .map((item) => requirementNode(index, item)),
  }
  const findings = findingsOf(context, parts)
  const families = columns.map((id) => ({ id, label: FAMILIES[id][0] }))
  const gaps = gapQueue(operations, families, (node) => planned(context, node))
  const coverage = buildCoverage(context, proofs)
  return {
    schema: 1,
    kind: 'automation-api-map',
    project:
      context.request.project
        .split(/[\\/]+/u)
        .filter(Boolean)
        .at(-1) ?? 'projeto',
    status: statusOf(parts, findings, gaps, coverage),
    acceptance: proofs.acceptance,
    delivery: {
      evidence: proofs.evidence,
      runs: [...new Set(context.current?.batch.expected.map(({ run }) => run))].sort(compareText),
      inventory: discovery?.delivery ?? null,
    },
    summary: summaryOf(operations, semOperacao, context, parts),
    families,
    operations,
    semOperacao,
    comparison: proofs.comparison,
    history: impact.history,
    queue: impact.queue,
    impact: {
      status: impact.status,
      scope: impact.scope,
      changes: impact.changes,
      retest: impact.retest,
    },
    efficacy: efficacyOf(efficacy),
    findings,
    limitations: limitationsOf(context, parts),
    gaps,
    rounds: roundsOf(operations, parts),
    coverage,
  }
}
