import type { AccessPlan } from '../../access/index.js'
import type { CandidatesReport } from '../../risk/candidates/index.js'
import type { MaintenanceContext } from '../model.js'
import type { ProofReport } from '../reports.js'
import { compareText } from '../view.js'
import { assessItem, lookupFor, type Planned } from './assess.js'
import {
  COVERAGE_STATES,
  type CoverageCounts,
  type CoverageItem,
  type CoverageKind,
  type CoverageView,
} from './model.js'

/** Proved by the shape of the `before` and `after` requirements, so nobody links them. */
const STRUCTURAL = ['same-entity', 'independent-read']

const CANDIDATE_OPEN = { candidate: null, conflict: 'conflict', gap: 'undecided' } as const

function fieldItems(report: CandidatesReport): Planned[] {
  return report.candidates.map((item) => ({
    kind: 'field',
    readback: item.technique === 'persistence',
    id: item.id,
    definition: item.definition,
    operation: item.operation,
    endpoint: item.endpoint ?? null,
    subject: item.field ? `${item.location} · ${item.field}` : item.location,
    aspect: `${item.technique} · ${item.variant}`,
    mandatory: item.mandatory,
    open: CANDIDATE_OPEN[item.status],
    requires: [],
  }))
}

function accessItems(plan: AccessPlan): Planned[] {
  const conflicts = new Set(plan.conflicts.map(({ id }) => id))
  return plan.cases.map((item) => ({
    kind: 'access',
    id: item.id,
    definition: item.definition,
    operation: item.operation,
    endpoint: item.endpoint ?? null,
    subject: [item.profile, item.ownership, item.session, item.csrf && 'csrf ' + item.csrf]
      .filter(Boolean)
      .join(' · '),
    aspect: item.decision ?? null,
    ...(item.expected?.status !== undefined && { expectedStatus: item.expected.status }),
    mandatory: true,
    open: accessOpen(item.status, conflicts.has(item.id)),
    requires: ['decision', ...item.requiresProof.filter((proof) => !STRUCTURAL.includes(proof))],
  }))
}

function accessOpen(status: AccessPlan['cases'][number]['status'], conflict: boolean) {
  if (conflict) return 'conflict'
  return status === 'planned' ? null : 'undecided'
}

function countsOf(items: CoverageItem[], kind: CoverageKind): CoverageCounts {
  const own = items.filter((item) => item.kind === kind)
  const counts = {
    total: own.length,
    conflict: 0,
    stale: 0,
    mismatch: 0,
    ambiguous: 0,
    failed: 0,
    doubtful: 0,
    partial: 0,
    unproven: 0,
    unlinked: 0,
    undecided: 0,
    proven: 0,
  }
  for (const { state } of own) counts[state] += 1
  return counts
}

function order(left: CoverageItem, right: CoverageItem) {
  return (
    COVERAGE_STATES.indexOf(left.state) - COVERAGE_STATES.indexOf(right.state) ||
    Number(right.mandatory) - Number(left.mandatory) ||
    compareText(left.id, right.id)
  )
}

function gaps(fields: CandidatesReport | null, access: AccessPlan | null) {
  return {
    blockers: {
      fields: fields?.budget.blockers.length ?? 0,
      access: access?.conflicts.length ?? 0,
    },
    accessQuestions:
      access?.operations.reduce((total, item) => total + item.questions.length, 0) ?? 0,
    dropped: fields?.budget.dropped.length ?? 0,
  }
}

/** Join the plans, the links and the proofs. Returns null when the request has no coverage file. */
export function buildCoverage(
  context: MaintenanceContext,
  proofs: ProofReport,
): CoverageView | null {
  const input = context.coverage
  if (!input) return null
  const { fields, access, links } = input
  const planned = [...(fields ? fieldItems(fields) : []), ...(access ? accessItems(access) : [])]
  const known = new Set(planned.map(({ kind, id }) => kind + ' ' + id))
  const lookup = lookupFor(context, proofs, links)
  const items = planned.map((item) => assessItem(item, lookup)).sort(order)
  return {
    counts: {
      fields: fields && countsOf(items, 'field'),
      access: access && countsOf(items, 'access'),
    },
    items,
    combinations: (fields?.combinations ?? []).map(({ operation, complete, cases, pairs }) => ({
      operation,
      complete,
      cases: cases.length,
      uncovered: pairs.uncovered + pairs.unresolved,
    })),
    unknownLinks: links
      .filter(({ kind, id }) => !known.has(kind + ' ' + id))
      .map(({ kind, id, requirement }) => ({ kind, id, requirement })),
    ...gaps(fields, access),
  }
}

/** Items that keep the map in review: every one without proof, except untouched optional ones. */
function openCoverage({ items }: CoverageView) {
  return items.filter(
    ({ state, mandatory }) => state !== 'proven' && (mandatory || state !== 'unlinked'),
  )
}

/** Whether something in the plans or links still asks for a person, even with every item proven. */
export function coverageNeedsReview(view: CoverageView) {
  return (
    openCoverage(view).length > 0 ||
    view.unknownLinks.length > 0 ||
    view.accessQuestions > 0 ||
    view.dropped > 0 ||
    view.combinations.length > 0
  )
}
