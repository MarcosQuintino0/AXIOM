import { isDeepStrictEqual } from 'node:util'

import type { ExperimentPlan, RiskEvidence, RunRecord, TeamJob } from '../../contracts/planning.js'
import type { RunContext, TaskRequirement } from '../../core/types.js'
import { collectRiskEvidence, verified } from '../planning.js'
import { type GraphFailure, type RequirementGraph, requirementGraph } from './requirement-graph.js'

/** Safe reason codes. They never echo mission, plan, or product content. */
export type PrerequisiteReason =
  | GraphFailure
  | 'parent-active'
  | 'parent-unproven'
  | 'parent-not-passed'
  | 'evidence-unverified'
  | 'evidence-mismatch'
  | 'assertion-missing'
  | 'out-of-order'

/** The risk that must be resolved before the keyed child may be worked on, and why. */
export interface PrerequisiteBlock {
  id: string
  reason: PrerequisiteReason
}

interface SealedRun {
  plan: ExperimentPlan
  credits: RiskEvidence[]
  passed: boolean
}

interface Evaluation {
  runs: RunRecord[]
  latest: Map<string, number>
  busy: Set<string>
  sealed: Map<number, SealedRun | null>
  read: (run: RunRecord) => SealedRun | null
  proofs: Map<string, PrerequisiteBlock | null>
}

// The most recent run naming each risk, whatever its outcome. A later failure supersedes a pass.
function latestRuns(runs: RunRecord[]) {
  const latest = new Map<string, number>()
  for (const [index, run] of runs.entries())
    for (const risk of Array.isArray(run.risks) ? run.risks : [])
      if (typeof risk === 'string') latest.set(risk, index)
  return latest
}

function sealedReader(dir: string) {
  return (run: RunRecord): SealedRun | null => {
    if (!run.planHash || !run.resultHash) return null
    try {
      const plan = verified(dir, run, 'plan')
      const result = verified(dir, run, 'result')
      if (!isDeepStrictEqual(plan.risks, run.risks)) return null
      if (!isDeepStrictEqual(plan.riskChecks, run.riskChecks)) return null
      const links = (run.probes ?? []).map(({ risk, step }) => ({ risk, step }))
      const declared = (plan.probes ?? []).map(({ risk, step }) => ({ risk, step }))
      if (!isDeepStrictEqual(declared, links)) return null
      const credits = collectRiskEvidence(plan, result, run)
      return { plan, credits, passed: result.status === 'passed' }
    } catch {
      // Missing, altered, or malformed artifacts cannot prove a prerequisite.
      return null
    }
  }
}

function sealedAt(evaluation: Evaluation, index: number) {
  if (!evaluation.sealed.has(index)) {
    const run = evaluation.runs[index]
    evaluation.sealed.set(index, run ? evaluation.read(run) : null)
  }
  return evaluation.sealed.get(index) ?? null
}

function edgeFailure(
  evaluation: Evaluation,
  requirement: TaskRequirement,
): PrerequisiteReason | null {
  const { parent, source, steps, position } = requirement
  const index = evaluation.latest.get(parent)
  if (index === undefined) return 'parent-unproven'
  if (evaluation.runs[index]?.status !== 'passed') return 'parent-not-passed'
  const sealed = sealedAt(evaluation, index)
  if (!sealed) return 'evidence-unverified'
  if (!sealed.passed) return 'parent-not-passed'
  if (sealed.plan.source !== source || !isDeepStrictEqual(sealed.plan.steps, steps))
    return 'evidence-mismatch'
  const credited = sealed.credits.some(
    (item) => item.risk === parent && item.step === position && item.outcome === 'passed',
  )
  return credited ? null : 'assertion-missing'
}

// Why a node cannot be worked on now. Parents are evaluated first, so upstream causes propagate.
function gate(evaluation: Evaluation, incoming: TaskRequirement[]): PrerequisiteBlock | null {
  for (const requirement of incoming) {
    const { parent } = requirement
    if (evaluation.busy.has(parent)) return { id: parent, reason: 'parent-active' }
    const upstream = evaluation.proofs.get(parent)
    if (upstream) return upstream
    const reason = edgeFailure(evaluation, requirement)
    if (reason) return { id: parent, reason }
  }
  return null
}

// A node serving as a parent must have run after each of its own parents.
function ordering(
  evaluation: Evaluation,
  node: string,
  incoming: TaskRequirement[],
): PrerequisiteBlock | null {
  const own = evaluation.latest.get(node)
  if (own === undefined) return null
  const early = incoming.some(({ parent }) => (evaluation.latest.get(parent) ?? Infinity) >= own)
  return early ? { id: node, reason: 'out-of-order' } : null
}

function evaluate(ctx: RunContext, graph: RequirementGraph, activeJobs: TeamJob[]) {
  const { runs } = ctx.state
  const evaluation: Evaluation = {
    runs,
    latest: latestRuns(runs),
    busy: new Set(activeJobs.map((job) => job.risk)),
    sealed: new Map(),
    read: sealedReader(ctx.dir),
    proofs: new Map(),
  }
  const blocks = new Map<string, PrerequisiteBlock>()
  for (const node of graph.order) {
    const incoming = graph.incoming.get(node) ?? []
    const blocked = gate(evaluation, incoming)
    if (blocked) blocks.set(node, blocked)
    evaluation.proofs.set(node, blocked ?? ordering(evaluation, node, incoming))
  }
  return blocks
}

// An untrustworthy graph blocks every known risk, each keyed to itself.
function blockAll(known: ReadonlySet<string>, reason: GraphFailure) {
  return new Map([...known].map((id): [string, PrerequisiteBlock] => [id, { id, reason }]))
}

/**
 * Map each child risk that must wait to the prerequisite risk blocking it.
 * Without `mission.requirements` nothing is blocked. Invalid requirements block every
 * known risk. A parent must have no active job, and its latest linked run must have
 * passed with sealed artifacts, the exact source and steps, a passed assertion credited
 * at the declared position, and every ancestor proven by an earlier run.
 */
export function prerequisiteBlocks(
  ctx: RunContext,
  activeJobs: TeamJob[],
): Map<string, PrerequisiteBlock> {
  const declared: unknown = ctx.mission.requirements
  if (declared === undefined) return new Map()
  const known = new Set(
    (ctx.state.candidates ?? []).map((risk) => risk.id).filter((id) => typeof id === 'string'),
  )
  const graph = requirementGraph(declared, known)
  return typeof graph === 'string' ? blockAll(known, graph) : evaluate(ctx, graph, activeJobs)
}
