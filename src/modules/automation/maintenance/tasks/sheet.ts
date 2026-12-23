import type { MaintenanceContext, MaintenanceFinding, TransitionRequirement } from '../model.js'
import type { ImpactReport, MaintenanceItem } from '../reports.js'
import { compareText, viewRequirement } from '../view.js'
import { BUDGETS, omission, utf8Bytes } from './budgets.js'
import { fileMeter, type Measure, planFiles } from './files.js'
import { nextSteps } from './steps.js'

/** Everything shared by the sheets of one queue, so that nothing is read or indexed twice. */
export interface Desk {
  context: MaintenanceContext
  impact: ImpactReport
  measure: Measure
  requirements: Map<string, MaintenanceContext['requirements']['requirements'][number]>
  transitions: Map<string, TransitionRequirement>
}

/** Index the context once and share one size reader between the sheets. */
export function openDesk(context: MaintenanceContext, impact: ImpactReport): Desk {
  const { requirements, transitions } = context.requirements
  return {
    context,
    impact,
    measure: fileMeter(context.inventory.selection.project),
    requirements: new Map(requirements.map((item) => [item.id, item])),
    transitions: new Map(transitions.map((item) => [item.id, item])),
  }
}

/** Whether a finding names a requirement, rule or file of the item. */
export function belongs(item: MaintenanceItem, finding: MaintenanceFinding) {
  return (
    (finding.requirement !== undefined && item.requirements.includes(finding.requirement)) ||
    (finding.rule !== undefined && item.rules.some(({ code }) => code === finding.rule)) ||
    (finding.file !== undefined && item.files.includes(finding.file))
  )
}

/** What the complete run is for, kept apart from the affected subset. */
export function acceptanceScope({ impact }: Desk) {
  return {
    scope: 'complete-suite' as const,
    cases: impact.retest.onAcceptance.length,
    command: 'qa automation maintenance impact PEDIDO.json',
    field: 'retest.onAcceptance',
    note: 'A aceitação exige a suíte completa. O subconjunto afetado não autoriza aceitar nada.',
  }
}

interface Limits {
  cases: number
  requirements: number
  files: number | undefined
}

/** On an ambiguous item nothing about cases or requirements is optional. */
function casesOf(item: MaintenanceItem, limit: number) {
  const optional = item.certainty === 'ambiguous' ? [] : item.cases.filter(isTransitive)
  const cut = optional.slice(limit)
  const hidden = new Set(cut)
  return {
    cases: item.cases.filter((entry) => !hidden.has(entry)),
    omitted: cut.map(({ id }) => id),
  }
}

const isTransitive = ({ reach }: { reach: string }) => reach === 'transitive'

function requirementsOf(desk: Desk, item: MaintenanceItem, limit: number) {
  const found = item.requirements.flatMap((id) => desk.requirements.get(id) ?? [])
  const optional =
    item.certainty === 'ambiguous'
      ? []
      : found.filter((entry) => !entry.protects && !entry.critical)
  const hidden = new Set(optional.slice(limit))
  return {
    requirements: found.filter((entry) => !hidden.has(entry)).map(viewRequirement),
    omitted: [...hidden].map(({ id }) => id),
  }
}

/** Ordered states are shown by their count, never by their values. */
function transitionsOf(desk: Desk, item: MaintenanceItem) {
  return item.requirements
    .flatMap((id) => desk.transitions.get(id) ?? [])
    .map(({ id, rule, revision, case: caseId, target, field, entity, sequence }) => ({
      id,
      rule,
      revision,
      case: caseId,
      target,
      field,
      entity,
      states: sequence.length,
    }))
}

function sourcesOf({ context }: Desk, item: MaintenanceItem) {
  return item.rules.map(({ code, revision, title }) => ({
    rule: code,
    revision,
    title,
    path: context.catalog.rules.find((rule) => rule.code === code)?.source.path ?? null,
  }))
}

function warningsOf(item: MaintenanceItem, blockers: number) {
  return [
    ...(item.certainty === 'ambiguous'
      ? [
          'ESCOPO AMPLIADO: o alcance não é conhecido. "files" não basta: considere todos os casos de "cases".',
        ]
      : []),
    ...(blockers ? ['Há bloqueios neste item.'] : []),
  ]
}

function blockersOf({ impact }: Desk, item: MaintenanceItem) {
  return impact.findings
    .filter((finding) => finding.severity === 'blocker' && belongs(item, finding))
    .sort((a, b) => compareText(JSON.stringify(a), JSON.stringify(b)))
}

function scopesOf(desk: Desk, item: MaintenanceItem) {
  return {
    iteration: {
      itemCases: item.cases.length,
      queueCases: desk.impact.retest.affected.length,
      field: 'retest.affected',
      note: 'Serve para iterar durante a manutenção.',
    },
    acceptance: acceptanceScope(desk),
  }
}

function bodyOf(desk: Desk, item: MaintenanceItem, limits: Limits) {
  const blockers = blockersOf(desk, item)
  const cases = casesOf(item, limits.cases)
  const requirements = requirementsOf(desk, item, limits.requirements)
  const plan = planFiles(desk.context, item, desk.measure, limits.files)
  const omitted = [
    ...omission('cases', cases.omitted, 'list-budget'),
    ...omission('requirements', requirements.omitted, 'list-budget'),
    ...plan.omitted,
  ]
  const explanation = plan.needsSplit
    ? [
        'Os arquivos obrigatórios não cabem no limite de contexto. Nada obrigatório foi cortado: divida o trabalho.',
      ]
    : []
  const partial = omitted.length || plan.unavailable.length || item.certainty === 'ambiguous'
  const body = {
    schema: 1 as const,
    kind: 'automation-task' as const,
    acceptance: 'not-granted' as const,
    status: statusOf(plan.needsSplit, Boolean(partial)),
    warnings: warningsOf(item, blockers.length),
    explanation,
    item: {
      id: item.id,
      position: item.position,
      risk: item.risk,
      certainty: item.certainty,
      operation: item.operation,
    },
    changes: item.changes,
    questions: item.questions,
    exceptions: item.exceptions,
    blockers,
    sources: sourcesOf(desk, item),
    requirements: requirements.requirements,
    transitions: transitionsOf(desk, item),
    cases: cases.cases,
    files: plan.files,
    unavailable: plan.unavailable,
    steps: nextSteps(desk.context, item, blockers.length),
    scopes: scopesOf(desk, item),
    omitted,
  }
  return { body, plan }
}

function statusOf(needsSplit: boolean, partial: boolean): 'ready' | 'partial' | 'needs-split' {
  if (needsSplit) return 'needs-split'
  return partial ? 'partial' : 'ready'
}

type Body = ReturnType<typeof bodyOf>['body']

const measureBody = (body: Body) => utf8Bytes(JSON.stringify(body))

/**
 * Build the sheet of one item. When it is too large, optional content is removed first; what is
 * mandatory stays, and the sheet says that the item must be split.
 */
export function buildSheet(desk: Desk, item: MaintenanceItem) {
  let { body, plan } = bodyOf(desk, item, {
    cases: BUDGETS.transitiveCases,
    requirements: BUDGETS.plainRequirements,
    files: undefined,
  })
  if (measureBody(body) > BUDGETS.sheetBytes) {
    ;({ body, plan } = bodyOf(desk, item, { cases: 0, requirements: 0, files: 0 }))
    body.omitted = body.omitted.map((entry) => ({ ...entry, reason: 'sheet-budget' }))
    if (measureBody(body) > BUDGETS.sheetBytes) {
      body.status = 'needs-split'
      body.explanation.push(
        'A parte obrigatória da ficha passa do limite. Nada obrigatório foi cortado: divida o trabalho.',
      )
    }
  }
  return {
    ...body,
    size: {
      sheetBytes: measureBody(body),
      contextBytes: plan.contextBytes,
      largestFileBytes: plan.largestFileBytes,
      budgets: BUDGETS,
    },
  }
}
