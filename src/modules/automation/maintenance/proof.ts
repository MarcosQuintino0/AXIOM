import type { Phase, Reading } from '../api/capture/runner/api-capture-model.js'
import { attemptKey, subjectKey } from '../diagnostics/identity.js'
import type { Attempt } from '../diagnostics/types.js'
import { comparesExpectation } from './expectation.js'
import type {
  AttemptEvidence,
  AttemptProof,
  EvidenceRun,
  ProofState,
  Requirement,
  RequirementProof,
  Step,
} from './model.js'

type Verdict = Omit<AttemptProof, 'attempt'>

const PHASE_OF = {
  preparation: 'preparation',
  action: 'transport',
  readback: 'readback',
  cleanup: 'cleanup',
} as const satisfies Record<Step, Phase>

/** Whether the phase that carries a step ran and every use of it finished. */
export function phaseState({ phases }: AttemptEvidence, step: Step) {
  const used = phases.filter(({ phase }) => phase === PHASE_OF[step])
  if (!used.length) return 'not-recorded'
  return used.every(({ status }) => status === 'passed') ? 'passed' : 'failed'
}

function verdict(state: ProofState, reason: string, matches = 0): Verdict {
  return { state, reason, matches }
}

function sameSubject(requirement: Requirement, readings: Reading[]) {
  const key = subjectKey(requirement.subject)
  return readings.filter((reading) => subjectKey(reading.subject) === key)
}

/** Explain why no reading of the attempt can prove the requirement, from the nearest miss. */
function nearestMiss(requirement: Requirement, readings: Reading[]): Verdict {
  const located = sameSubject(requirement, readings)
  if (!located.length) return verdict('missing', 'comparison-not-found')
  const criterion = located.filter((reading) => reading.criterion === requirement.criterion)
  if (!criterion.length) return verdict('doubtful', 'criterion-differs')
  const entity = criterion.filter((reading) => confirmsEntity(requirement, reading))
  if (!entity.length) return verdict('doubtful', 'entity-unproven')
  return verdict('doubtful', 'expectation-differs')
}

function confirmsEntity({ entity }: Requirement, reading: Reading) {
  return entity === undefined || reading.entity?.alias === entity
}

/** Readings that compare the required subject, entity and expectation, whatever their outcome. */
export function readingsFor(requirement: Requirement, readings: Reading[]) {
  return sameSubject(requirement, readings).filter(
    (reading) =>
      reading.criterion === requirement.criterion &&
      confirmsEntity(requirement, reading) &&
      comparesExpectation(requirement, reading),
  )
}

/**
 * Why the identities of one attempt cannot back a dynamic requirement: its alias holds two of
 * them, or a reading that is not a recorded mismatch observed another one. A literal requirement
 * has no such doubt.
 */
export function identityDoubt({ entity, expectedFrom }: Requirement, readings: Reading[]) {
  if (!expectedFrom) return undefined
  const claimed = readings.filter((reading) => reading.entity?.alias === entity)
  if (new Set(claimed.map((reading) => reading.entity?.expected)).size > 1)
    return 'entity-inconsistent'
  const unconfirmed = claimed.some(
    (reading) =>
      reading.outcome !== 'entity-mismatch' && reading.entity?.actual !== reading.entity?.expected,
  )
  return unconfirmed ? 'entity-unproven' : undefined
}

function assessReadings(requirement: Requirement, evidence: AttemptEvidence): Verdict {
  const doubt = identityDoubt(requirement, evidence.readings)
  if (doubt) return verdict('doubtful', doubt)
  const comparable = readingsFor(requirement, evidence.readings)
  if (comparable.some(({ outcome }) => outcome === 'entity-mismatch'))
    return verdict('doubtful', 'entity-mismatch')
  const matches = comparable.filter(({ outcome }) => outcome === 'match').length
  if (comparable.length > matches)
    return evidence.terminal.kind === 'failed'
      ? verdict('failed', 'comparison-failed', matches)
      : verdict('doubtful', 'unconfirmed-failure', matches)
  if (evidence.terminal.kind !== 'passed') return verdict('doubtful', 'stopped-elsewhere', matches)
  if (!matches) return nearestMiss(requirement, evidence.readings)
  if (matches < requirement.times) return verdict('missing', 'fewer-comparisons', matches)
  const phase = phaseState(evidence, requirement.step)
  return phase === 'passed'
    ? verdict('proven', 'confirmed', matches)
    : verdict('doubtful', 'phase-' + phase, matches)
}

function assessAttempt(requirement: Requirement, attempt: Attempt, run: EvidenceRun): AttemptProof {
  const key = attemptKey(attempt)
  const [evidence, repeated] = run.attempts.filter((item) => attemptKey(item.attempt) === key)
  if (!evidence) return { attempt, ...verdict('missing', 'attempt-not-reported') }
  if (repeated) return { attempt, ...verdict('doubtful', 'attempt-repeated') }
  if (evidence.terminal.kind === 'skipped')
    return { attempt, ...verdict('not-executed', 'attempt-skipped') }
  return { attempt, ...assessReadings(requirement, evidence) }
}

/** The first state found in this order speaks for the whole requirement. */
const WORST: ProofState[] = ['doubtful', 'missing', 'not-executed', 'failed', 'proven']

function combine(attempts: AttemptProof[]): Pick<RequirementProof, 'state' | 'reason'> {
  const states = new Set(attempts.map(({ state }) => state))
  if (states.has('proven') && states.has('failed'))
    return { state: 'doubtful', reason: 'unstable-attempts' }
  const state = WORST.find((item) => states.has(item)) ?? 'not-executed'
  return { state, reason: attempts.find((item) => item.state === state)?.reason ?? 'no-attempt' }
}

/** Attempts of the case that the run reports and its plan never listed, each shown once. */
export function unplannedAttempts(caseId: string, planned: Attempt[], run: EvidenceRun): Attempt[] {
  const known = new Set(planned.map(attemptKey))
  const extras = new Map(
    run.attempts
      .filter(({ attempt }) => attempt.caseId === caseId && !known.has(attemptKey(attempt)))
      .map(({ attempt }) => [attemptKey(attempt), attempt]),
  )
  return [...extras.values()]
}

/**
 * Decide whether one run proves a requirement in every planned attempt of its case. An attempt of
 * the case outside the plan leaves it unproven. A run of another revision keeps its attempts
 * visible and gives no current credit.
 */
export function assessRequirement(
  requirement: Requirement,
  run: EvidenceRun | undefined,
): RequirementProof {
  if (!run)
    return { requirement, state: 'not-executed', reason: 'no-evidence-informed', attempts: [] }
  const planned = run.batch.expected.filter(({ caseId }) => caseId === requirement.case)
  if (!planned.length)
    return { requirement, state: 'not-executed', reason: 'case-not-planned', attempts: [] }
  const attempts = [
    ...planned.map((attempt) => assessAttempt(requirement, attempt, run)),
    ...unplannedAttempts(requirement.case, planned, run).map((attempt) => ({
      attempt,
      ...verdict('doubtful', 'attempts-unreconciled'),
    })),
  ]
  return { requirement, ...combine(attempts), attempts }
}

/** Assess against the evidence under evaluation, refusing credit from another revision. */
export function assessCurrent(
  requirement: Requirement,
  run: EvidenceRun | undefined,
): RequirementProof {
  const result = assessRequirement(requirement, run)
  return run?.freshness === 'other-revision' && result.state !== 'not-executed'
    ? { ...result, state: 'doubtful', reason: 'evidence-of-other-revision' }
    : result
}
