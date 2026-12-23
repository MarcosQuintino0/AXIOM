import { isDeepStrictEqual } from 'node:util'

import type { Reading } from '../../api/capture/runner/api-capture-model.js'
import { attemptKey } from '../../diagnostics/identity.js'
import type { Attempt, Scalar } from '../../diagnostics/types.js'
import type {
  AttemptEvidence,
  EvidenceRun,
  MaintenanceContext,
  TransitionRequirement,
} from '../model.js'
import { phaseState, unplannedAttempts } from '../proof.js'
import type { TransitionView } from '../reports.js'

type State = TransitionView['state']
type AttemptView = TransitionView['attempts'][number]
type Progress = Pick<AttemptView, 'state' | 'reached'>
type Judge = (evidence: AttemptEvidence) => Progress
type Observation = Exclude<Reading, { outcome: 'entity-mismatch' }>

/** The first state found in this order speaks for the whole transition. */
const WORST: State[] = ['out-of-order', 'incomplete', 'not-executed', 'observed']

/** Comparisons of the followed field of the followed entity alias, in captured order. */
function followed(item: TransitionRequirement, criteria: Set<string>, readings: Reading[]) {
  return readings.filter(
    (reading): reading is Observation =>
      reading.outcome !== 'entity-mismatch' &&
      criteria.has(reading.criterion) &&
      reading.subject.target === item.target &&
      reading.subject.field === item.field &&
      reading.entity?.alias === item.entity,
  )
}

/** All readings must carry one confirmed identity: states of two entities are never joined. */
function singleEntity(readings: Observation[]) {
  const identities = new Set(readings.map(({ entity }) => entity?.actual))
  return identities.size <= 1 && readings.every(({ entity }) => entity?.actual === entity?.expected)
}

function collapse(readings: Observation[]) {
  const states = readings.map(({ actual }) => actual)
  return states.filter((state, index) => !index || !isDeepStrictEqual(state, states[index - 1]))
}

function compare(sequence: TransitionRequirement['sequence'], readings: Observation[]): Progress {
  if (!singleEntity(readings)) return { state: 'incomplete', reached: 0 }
  const states = collapse(readings)
  const differs = states.findIndex((state, index) => state !== sequence[index])
  if (differs >= 0) return { state: 'out-of-order', reached: differs }
  const state = states.length === sequence.length ? 'observed' : 'incomplete'
  return { state, reached: states.length }
}

/** Like `singleEntity`, over every reading that claims the alias, whatever its outcome. */
function sameIdentity(alias: string, readings: Reading[]) {
  const claimed = readings.flatMap(({ entity }) => (entity?.alias === alias ? [entity] : []))
  const identities = new Set(claimed.map(({ field, actual }) => JSON.stringify([field, actual])))
  return identities.size <= 1 && claimed.every(({ actual, expected }) => actual === expected)
}

/** Why a reading cannot be the step expected at its position. */
function rejection(
  reading: Reading,
  step: { target: string | undefined; state: Scalar | undefined; alias: string },
  criteria: Set<string>,
): State | undefined {
  // Past the last step there is no expected target, so an extra reading also stops here.
  if (reading.subject.target !== step.target) return 'out-of-order'
  if (reading.outcome === 'entity-mismatch') return 'incomplete'
  if (reading.actual !== step.state) return 'out-of-order'
  const credited =
    reading.outcome === 'match' &&
    criteria.has(reading.criterion) &&
    reading.entity?.alias === step.alias
  return credited ? undefined : 'incomplete'
}

/** Match one persistence reading to each declared step. Nothing is collapsed or filtered away. */
function stepwise(
  item: TransitionRequirement,
  targets: string[],
  criteria: Set<string>,
  evidence: AttemptEvidence,
): Progress {
  // Criterion and alias do not select readings, otherwise a duplicated step could hide.
  const readings = evidence.readings.filter(
    ({ subject }) =>
      subject.stage === 'persistence' &&
      subject.field === item.field &&
      targets.includes(subject.target),
  )
  if (!sameIdentity(item.entity, readings)) return { state: 'incomplete', reached: 0 }
  for (const [index, reading] of readings.entries()) {
    const step = { target: targets[index], state: item.sequence[index], alias: item.entity }
    const state = rejection(reading, step, criteria)
    if (state) return { state, reached: index }
  }
  const finished =
    readings.length === item.sequence.length &&
    evidence.terminal.kind === 'passed' &&
    phaseState(evidence, 'readback') === 'passed'
  return { state: finished ? 'observed' : 'incomplete', reached: readings.length }
}

/** Criterion labels that the rule may use, optionally only those of one case. */
function criteriaOf({ requirements }: MaintenanceContext, rule: string, caseId?: string) {
  const own = requirements.requirements.filter(
    (entry) => entry.rule === rule && (caseId === undefined || entry.case === caseId),
  )
  return new Set([rule, ...own.map(({ criterion }) => criterion)])
}

/** How to read one attempt. A step-by-step transition of a stale rule is not judged at all. */
function judgeOf(context: MaintenanceContext, item: TransitionRequirement): Judge | undefined {
  const { targets } = item
  if (!targets) {
    const criteria = criteriaOf(context, item.rule)
    return ({ readings }) => compare(item.sequence, followed(item, criteria, readings))
  }
  const current = context.catalog.rules.some(
    ({ code, source }) => code === item.rule && source.revision === item.revision,
  )
  if (!current) return undefined
  const criteria = criteriaOf(context, item.rule, item.case)
  return (evidence) => stepwise(item, targets, criteria, evidence)
}

function assessAttempt(judge: Judge | undefined, run: EvidenceRun, attempt: Attempt): AttemptView {
  const key = attemptKey(attempt)
  const [evidence, repeated] = run.attempts.filter((entry) => attemptKey(entry.attempt) === key)
  const kind = evidence?.terminal.kind
  if (
    !judge ||
    !evidence ||
    repeated ||
    kind === 'skipped' ||
    kind === 'interrupted' ||
    run.freshness === 'other-revision'
  )
    return { attempt, state: 'not-executed', reached: 0 }
  return { attempt, ...judge(evidence) }
}

/** Follow one declared transition inside each planned attempt of its case in the current run. */
export function assessTransition(
  context: MaintenanceContext,
  item: TransitionRequirement,
): TransitionView {
  const { current } = context
  const judge = judgeOf(context, item)
  const planned = current?.batch.expected.filter(({ caseId }) => caseId === item.case) ?? []
  const attempts: AttemptView[] = []
  if (current) {
    for (const attempt of planned) attempts.push(assessAttempt(judge, current, attempt))
    for (const attempt of unplannedAttempts(item.case, planned, current)) {
      attempts.push({ attempt, state: 'incomplete', reached: 0 })
    }
  }
  const states = new Set(attempts.map(({ state }) => state))
  return {
    id: item.id,
    rule: item.rule,
    case: item.case,
    target: item.target,
    field: item.field,
    entity: item.entity,
    steps: item.sequence.length,
    state: WORST.find((state) => states.has(state)) ?? 'not-executed',
    attempts,
  }
}
