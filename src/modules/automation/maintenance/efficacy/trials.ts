import type { Reading } from '../../api/capture/runner/api-capture-model.js'
import { diagnoseDoctor } from '../../diagnostics/doctor.js'
import { challengeKey, scopeKey, subjectKey } from '../../diagnostics/identity.js'
import type { Batch } from '../../diagnostics/types.js'
import type {
  AttemptEvidence,
  EvidenceRun,
  MaintenanceContext,
  Requirement,
  Trial,
} from '../model.js'
import { assessRequirement, identityDoubt, readingsFor } from '../proof.js'
import type { TrialView } from '../reports.js'
import { comparableSides } from './bound-entity.js'

type Judgement = Pick<TrialView, 'state' | 'reason' | 'falsePositiveControl'>
type Verdict = Pick<TrialView, 'state' | 'reason'>
type Control = Pick<TrialView, 'falsePositiveControl' | 'reason'>

/** The two runs of one trial and the requirement that they challenge. */
interface Pair {
  requirement: Requirement
  correct: EvidenceRun
  defective: EvidenceRun
}

const pending = (reason: string): Judgement => ({
  state: 'pending',
  reason,
  falsePositiveControl: 'pending',
})

const inCase = (run: EvidenceRun, caseId: string) =>
  run.attempts.filter(({ attempt }) => attempt.caseId === caseId)

/** Restrict a batch to one case, so that attempts of different cases never meet. */
function caseBatch({ batch }: EvidenceRun, caseId: string): Batch {
  return {
    ...batch,
    expected: batch.expected.filter((attempt) => attempt.caseId === caseId),
    traces: batch.traces.filter(({ attempt }) => attempt.caseId === caseId),
  }
}

const planned = (run: EvidenceRun, caseId: string) =>
  run.batch.expected.some((attempt) => attempt.caseId === caseId)

/** Why two runs cannot be compared as versions of the same test. */
function incompatibility(left: EvidenceRun, right: EvidenceRun) {
  if (left.batch.scope.testRevision !== right.batch.scope.testRevision)
    return 'test-revision-differs'
  if (scopeKey(left.batch.scope) !== scopeKey(right.batch.scope)) return 'scope-differs'
  return left.batch.delivery === right.batch.delivery ? 'same-delivery' : undefined
}

function unfinished({ requirement, correct, defective }: Pair) {
  const kinds = [correct, defective].flatMap((run) =>
    inCase(run, requirement.case).map(({ terminal }) => terminal.kind),
  )
  if (kinds.includes('interrupted')) return 'attempt-interrupted'
  return kinds.includes('skipped') ? 'attempt-skipped' : undefined
}

/** Whether any attempt compares the required subject more than once. */
function repeatedSubject({ requirement, correct, defective }: Pair) {
  const key = subjectKey(requirement.subject)
  return [correct, defective].some((run) =>
    inCase(run, requirement.case).some(
      ({ readings }) => readings.filter((item) => subjectKey(item.subject) === key).length > 1,
    ),
  )
}

function invalidity(pair: Pair): string | undefined {
  const { requirement, correct, defective } = pair
  if (![correct, defective].every((run) => planned(run, requirement.case)))
    return 'case-not-planned'
  const incompatible = incompatibility(correct, defective)
  if (incompatible) return incompatible
  if (correct.freshness === 'other-revision') return 'correct-evidence-not-current'
  return unfinished(pair) ?? (repeatedSubject(pair) ? 'repeated-subject' : undefined)
}

function doctorFor({ requirement, correct, defective }: Pair) {
  const side = (run: EvidenceRun) => ({ run, batch: caseBatch(run, requirement.case) })
  const { expected, baseline, contrast } = comparableSides(
    requirement,
    side(correct),
    side(defective),
  )
  return diagnoseDoctor(
    {
      schema: 1,
      reference: { source: requirement.rule, revision: requirement.revision },
      effect: { subject: requirement.subject, expected },
      baseline,
      contrast,
    },
    undefined,
    undefined,
  )
}

/** Read from the original comparisons why one defective attempt did or did not catch the defect. */
function detection(requirement: Requirement, { terminal, readings }: AttemptEvidence) {
  if (terminal.kind === 'passed') return 'defective-passed'
  const doubt = identityDoubt(requirement, readings)
  if (doubt) return doubt
  const confirmed: Reading[] = readingsFor(requirement, readings)
  const failure = readings.at(-1)
  const earlier = readings.slice(0, -1).every(({ outcome }) => outcome === 'match')
  if (failure?.outcome === 'mismatch' && earlier && confirmed.includes(failure)) return 'detected'
  const key = subjectKey(requirement.subject)
  const located = readings.filter((reading) => subjectKey(reading.subject) === key)
  return located.every(({ outcome }) => outcome === 'match')
    ? 'failed-outside-effect'
    : 'effect-comparison-unconfirmed'
}

const MISSED = ['defective-passed', 'failed-outside-effect']

/** Judge the correct and the defective sides, before the false positive control. */
function judgeDefect(pair: Pair): Verdict {
  const { requirement, correct, defective } = pair
  const doctor = doctorFor(pair)
  const reason = 'reason' in doctor ? doctor.reason : 'effect-not-demonstrated'
  if (reason === 'attempts-unreconciled' || reason === 'unpaired-attempts')
    return { state: 'pending', reason }
  if (assessRequirement(requirement, correct).state !== 'proven')
    return { state: 'pending', reason: 'correct-side-unproven' }
  const found = inCase(defective, requirement.case).map((item) => detection(requirement, item))
  const missed = found.find((item) => MISSED.includes(item))
  if (missed) return { state: 'not-detected', reason: missed }
  const unconfirmed = found.find((item) => item !== 'detected')
  if (unconfirmed) return { state: 'pending', reason: unconfirmed }
  return doctor.verdict === 'demonstrated'
    ? { state: 'demonstrated', reason: 'confirmed' }
    : { state: 'pending', reason }
}

function sameChallenges(pair: Pair, control: EvidenceRun) {
  const keys = (run: EvidenceRun) =>
    caseBatch(run, pair.requirement.case).expected.map(challengeKey).sort()
  const expected = keys(pair.correct)
  const actual = keys(control)
  return expected.length === actual.length && expected.every((key, i) => actual[i] === key)
}

/** The control is a correct but different delivery, run by the same tests in the same scope. */
function judgeControl(pair: Pair, control: EvidenceRun | undefined): Control {
  const open = (reason: string): Control => ({ falsePositiveControl: 'pending', reason })
  if (!control) return open('control-not-informed')
  const { requirement, correct, defective } = pair
  if (!planned(control, requirement.case)) return open('control-case-not-planned')
  const incompatible =
    incompatibility(correct, control) ??
    (control.batch.delivery === defective.batch.delivery ? 'same-delivery' : undefined)
  if (incompatible) return open('control-' + incompatible)
  if (!sameChallenges(pair, control)) return open('unpaired-attempts')
  const { state } = assessRequirement(requirement, control)
  if (state === 'failed') return { falsePositiveControl: 'failed', reason: 'control-failed' }
  return state === 'proven'
    ? { falsePositiveControl: 'passed', reason: 'confirmed' }
    : open('control-inconclusive')
}

function combine(defect: Verdict, control: Control): Judgement {
  const { falsePositiveControl } = control
  if (falsePositiveControl === 'failed')
    return { state: 'false-positive', reason: control.reason, falsePositiveControl }
  if (defect.state !== 'demonstrated') return { ...defect, falsePositiveControl }
  return falsePositiveControl === 'passed'
    ? { ...defect, falsePositiveControl }
    : { state: 'pending', reason: control.reason, falsePositiveControl }
}

function judge(context: MaintenanceContext, trial: Trial, requirement: Requirement): Judgement {
  const rule = context.catalog.rules.find(({ code }) => code === requirement.rule)
  if (rule?.source.revision !== requirement.revision) return pending('stale-requirement')
  const correct = context.evidence.get(trial.correct)
  const defective = context.evidence.get(trial.defective)
  if (!correct || !defective) return pending('evidence-not-loaded')
  const pair: Pair = { requirement, correct, defective }
  const invalid = invalidity(pair)
  if (invalid) return pending(invalid)
  const control = trial.control === undefined ? undefined : context.evidence.get(trial.control)
  return combine(judgeDefect(pair), judgeControl(pair, control))
}

/** Judge one declared trial of a requirement, exposing labels and reason codes only. */
export function assessTrial(context: MaintenanceContext, trial: Trial): TrialView {
  const requirement = context.requirements.requirements.find(({ id }) => id === trial.requirement)
  const { state, reason, falsePositiveControl } = requirement
    ? judge(context, trial, requirement)
    : pending('unknown-requirement')
  return {
    requirement: trial.requirement,
    rule: requirement?.rule ?? '',
    state,
    reason,
    evidence: {
      correct: trial.correct,
      defective: trial.defective,
      control: trial.control ?? null,
    },
    falsePositiveControl,
  }
}
