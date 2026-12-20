import type {
  GoalCount,
  GoalDefinition,
  GoalEvidence,
  OrbitGoal,
  OrbitGoalObservation,
  OrbitGoalSource,
  OrbitGoalStatus,
  OrbitGoalTarget,
} from './types.js'

function observation(count: GoalCount): OrbitGoalObservation | null {
  const { numerator, denominator, plannedDenominator = null } = count
  if (
    ![numerator, denominator].every(Number.isSafeInteger) ||
    numerator < 0 ||
    numerator > denominator
  )
    throw new Error('Invalid goal observation counts: ' + count.label)
  if (
    plannedDenominator !== null &&
    (!Number.isSafeInteger(plannedDenominator) || plannedDenominator < denominator)
  )
    throw new Error('Invalid goal observation exposure: ' + count.label)
  if (denominator === 0) return null
  return { ...count, plannedDenominator, percent: (100 * numerator) / denominator }
}

function reaches({ numerator, denominator }: OrbitGoalObservation, target: OrbitGoalTarget) {
  const threshold = target.fraction ?? { numerator: target.percent, denominator: 100 }
  const left = BigInt(numerator) * BigInt(threshold.denominator)
  const right = BigInt(threshold.numerator) * BigInt(denominator)
  return target.direction === 'at-least' ? left >= right : left <= right
}

function outcome(measured: OrbitGoalObservation | null, target: OrbitGoalTarget) {
  if (!measured || (measured.plannedDenominator ?? measured.denominator) > measured.denominator)
    return null
  return reaches(measured, target) ? 'met' : 'missed'
}

function comparable(current: OrbitGoalObservation, previous: OrbitGoalObservation) {
  return (
    current.scope === previous.scope &&
    current.unit === previous.unit &&
    current.label !== previous.label &&
    (current.plannedDenominator ?? current.denominator) === current.denominator &&
    (previous.plannedDenominator ?? previous.denominator) === previous.denominator
  )
}

function compare(
  current: OrbitGoalObservation | null,
  pair: GoalEvidence['pair'],
  hasSource: (source: OrbitGoalSource) => boolean,
) {
  if (!current || !pair || !hasSource(pair.previous.source)) return null
  const previous = observation(pair.previous)
  if (!previous || !comparable(current, previous)) return null
  return { previous, deltaPoints: current.percent - previous.percent, note: pair.note }
}

function status(
  measured: OrbitGoalObservation | null,
  target: OrbitGoalTarget,
  qualification: GoalEvidence['qualification'] | undefined,
  result: OrbitGoal['thresholdResult'],
): OrbitGoalStatus {
  if (!measured) return 'unmeasured'
  if (qualification === 'blocked' || result === null) return 'blocked'
  if (qualification === 'scoped' || measured.denominator < (target.minimumSample ?? 1))
    return 'insufficient'
  return result
}

/** Retain scoped measurements while withholding verdicts for absent or incomplete evidence. */
export function assessGoal(
  definition: GoalDefinition,
  hasSource: (source: OrbitGoalSource) => boolean,
): OrbitGoal {
  const { evidence, sources, blockers, ...meta } = definition
  const availableSources = sources.filter(hasSource)
  const allReviewed = availableSources.length === sources.length
  const sourceAvailable =
    evidence &&
    hasSource(evidence.current.source) &&
    (meta.target.authority !== 'frozen' || allReviewed)
  const measured = sourceAvailable ? observation(evidence.current) : null
  const result = outcome(measured, meta.target)
  const reasons =
    (evidence && !sourceAvailable) || !allReviewed
      ? [
          'Fonte ausente ou divergente. Confira o protocolo e o relatório antes de avaliar o resultado.',
        ]
      : blockers
  return {
    ...meta,
    targetUnavailable: meta.target.authority === 'frozen' && !allReviewed,
    observation: measured,
    status: status(measured, meta.target, evidence?.qualification, result),
    thresholdResult: result,
    sources: availableSources,
    comparison: compare(measured, evidence?.pair, hasSource),
    blockers: [...reasons],
  }
}
