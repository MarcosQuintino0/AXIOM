import { attribute } from './attribution.js'
import { latestAttempts, provenSuccess, sumMetric } from './cost.js'
import type {
  AttemptCost,
  Metric,
  MissionChange,
  MissionDetail,
  MissionRecord,
  Stage,
  StageRecord,
} from './types.js'

const criticalPattern = /^\s*critical\b/i

function decisive(entries: MissionRecord[]): MissionRecord[] {
  return entries.filter((entry) => entry.role !== 'preparation')
}

/** Operator-only sum. A not-applicable operator counter is unknown, as in the arm cost. */
function measured(values: Metric[]): number | null {
  return values.includes('not-applicable') ? null : sumMetric(values)
}

function attemptCost(attempt: number, entries: MissionRecord[]): AttemptCost {
  const steps = entries.filter((entry) => entry.role === 'operator').flatMap((e) => e.stages)
  const counters = steps.flatMap(({ usage }) => [
    usage.input,
    usage.output,
    usage.cacheRead,
    usage.cacheWrite,
  ])
  return {
    attempt,
    verdicts: entries.map((entry) => entry.role + ': ' + entry.verdict),
    tokens: measured(counters),
    durationMs: measured(steps.map((step) => step.durationMs)),
  }
}

function attempts(entries: MissionRecord[]): AttemptCost[] {
  return [...Map.groupBy(entries, (entry) => entry.attempt)]
    .sort(([left], [right]) => left - right)
    .map(([attempt, group]) => attemptCost(attempt, group))
}

/** Decision of the latest attempt. Abandonment wins; missing verdicts stay unknown. */
function missionDecision(latest: MissionRecord[]): MissionDetail['decision'] {
  if (decisive(latest).some((entry) => entry.verdict === 'abandoned')) return 'abandoned'
  const success = provenSuccess(latest)
  if (success === null) return 'unknown'
  return success ? 'proven' : 'not-proven'
}

/** Classify a mission against its baseline. Missing data on either side is never compared. */
export function classify(
  before: boolean | null | undefined,
  after: boolean | null,
  compared: boolean,
): MissionChange {
  if (!compared || before === undefined || before === null || after === null) return 'not-compared'
  if (before === after) return 'unchanged'
  return after ? 'gain' : 'loss'
}

function divergentStep(latest: MissionRecord[], stage: Stage | null): StageRecord | undefined {
  return decisive(latest)
    .flatMap((entry) => entry.stages)
    .find(
      (step) =>
        step.stage === stage && (step.result === 'fail' || step.result === 'technical-failure'),
    )
}

function lastProof(latest: MissionRecord[], decision: MissionDetail['decision']) {
  if (decision !== 'proven') return undefined
  return latest
    .filter((entry) => entry.role === 'operator')
    .flatMap((entry) => entry.stages)
    .findLast((item) => item.proof !== null)
}

// Preserve preparation evidence without attributing it to the operator.
function preparationOnly(latest: MissionRecord[]) {
  if (!latest.every((entry) => entry.role === 'preparation')) return undefined
  return latest.flatMap((entry) => entry.stages).find((step) => step.result === 'technical-failure')
}

function detail(
  sample: MissionRecord,
  all: MissionRecord[],
  change: (latest: MissionRecord[]) => MissionChange,
): MissionDetail {
  const last = Math.max(...all.map((entry) => entry.attempt))
  const latest = all.filter((entry) => entry.attempt === last)
  const { first } = attribute(latest)
  const decision = missionDecision(latest)
  const step =
    divergentStep(latest, first) ?? lastProof(latest, decision) ?? preparationOnly(latest)
  const failures = decisive(latest).flatMap((entry) => entry.stages.flatMap((s) => s.failures))
  return {
    mission: sample.mission,
    family: sample.family,
    configuration: sample.configuration,
    product: sample.product,
    delivery: sample.delivery,
    client: sample.client,
    skill: sample.package,
    sha: sample.sha,
    arm: sample.arm,
    effort: { ...sample.effort },
    decision,
    divergence: first,
    expected: step?.objective ?? null,
    action: step?.action ?? null,
    observed: step?.failures ?? [],
    proof: step?.proof ?? null,
    failures,
    critical: failures.filter((text) => criticalPattern.test(text)),
    attempts: attempts(all),
    change: change(latest),
  }
}

/**
 * Describe every mission of one version, with earlier attempts and their operator costs.
 * `baseline` is the compared version, or null when no comparison applies; then every
 * mission is `not-compared`. No value is averaged across missions.
 */
export function missionDetails(
  records: MissionRecord[],
  baseline: MissionRecord[] | null,
): MissionDetail[] {
  const before = baseline ? latestAttempts(baseline) : new Map<string, MissionRecord[]>()
  const samples = Map.groupBy(records, (entry) => entry.mission)
  return [...samples]
    .sort(([left], [right]) => left.localeCompare(right, 'en'))
    .map(([mission, all]) => {
      const prior = before.get(mission)
      const sample = all[0]
      if (!sample) throw new Error('Empty mission group')
      return detail(sample, all, (latest) =>
        classify(prior && provenSuccess(prior), provenSuccess(latest), baseline !== null),
      )
    })
}
