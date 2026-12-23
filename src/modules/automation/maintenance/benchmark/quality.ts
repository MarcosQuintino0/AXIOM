import { attemptKey, subjectKey } from '../../diagnostics/identity.js'
import type { Scope } from '../../diagnostics/types.js'
import type { AttemptEvidence, EvidenceRun } from '../model.js'
import { compareText } from '../view.js'
import { compareRuns, finalAttempts, sameBinding, sameExpected } from './equivalence.js'
import type {
  ControlView,
  DefectRequest,
  DefectView,
  LoadedLaboratory,
  LoadedRun,
  LoadedTrial,
  Verdict,
} from './model.js'
import { attemptGaps, referenceScope, sameWorkspace } from './reconcile.js'

/** One reason that keeps a criterion from being met. */
export interface Finding {
  verdict: Exclude<Verdict, 'met'>
  reason: string
}

/** Join findings into one verdict: any `not-met` wins over `pending`, and none means `met`. */
export function conclude(findings: Finding[]): { verdict: Verdict; reasons: string[] } {
  const reasons = [...new Set(findings.map(({ reason }) => reason))].sort()
  if (findings.some(({ verdict }) => verdict === 'not-met')) return { verdict: 'not-met', reasons }
  return { verdict: findings.length ? 'pending' : 'met', reasons }
}

/** What every trial of one candidate profile is judged against. */
interface Context {
  version: string
  /** Scope of the reference, which the baseline and every trial must share. */
  scope: Scope | undefined
  /** First non-warmup candidate execution that has evidence, by pair. */
  baseline: EvidenceRun | undefined
  /** Batch run names used by more than one trial of the laboratory. */
  repeated: Set<string>
  /** Deliveries declared both as correct, by a control, and as defective, by a defect. */
  conflicted: Set<string>
}

const deliveriesOf = (trials: LoadedTrial[]) =>
  new Set(trials.map(({ evidence }) => evidence.batch.delivery))

function contextOf(laboratory: LoadedLaboratory, candidate: string): Context {
  const { reference } = laboratory.request
  const [first] = laboratory.runs
    .filter(({ request }) => request.profile === candidate && !request.warmup)
    .flatMap(({ request, evidence }) => (evidence ? [{ pair: request.pair, evidence }] : []))
    .sort((left, right) => left.pair - right.pair)
  // Both evidence loaders require every planned attempt of one capture to name the same run.
  const names = [...laboratory.controls, ...laboratory.defects].flatMap(({ evidence }) => [
    ...new Set(evidence.batch.expected.map(({ run }) => run)),
  ])
  // Every profile counts: one delivery cannot be correct for one and defective for another.
  const correct = deliveriesOf(laboratory.controls)
  const defective = [...deliveriesOf(laboratory.defects)]
  return {
    version: laboratory.request.version,
    scope: referenceScope(reference, laboratory.runs),
    baseline: first?.evidence,
    repeated: new Set(names.filter((name, index) => names.indexOf(name) !== index)),
    conflicted: new Set(defective.filter((delivery) => correct.has(delivery))),
  }
}

/** How any of the executions departs from the scope that the laboratory must share. */
function scopeDifference(expected: Scope, runs: EvidenceRun[]) {
  const scopes = runs.map(({ batch }) => batch.scope)
  if (scopes.some(({ testRevision }) => testRevision !== expected.testRevision))
    return 'test-revision-differs'
  return scopes.every((scope) => sameWorkspace(expected, scope)) ? undefined : 'scope-differs'
}

const gapCodes = [
  ['missing', 'attempts-missing'],
  ['repeated', 'attempt-repeated'],
  ['unplanned', 'attempt-unplanned'],
  ['unplannedRetry', 'retry-unplanned'],
] as const

/** Why a trial cannot be judged at all, or the baseline that judges it. */
function validity(
  { version, scope, baseline, repeated, conflicted }: Context,
  trial: EvidenceRun,
): { invalid: string } | { baseline: EvidenceRun } {
  if (!scope || !baseline) return { invalid: 'baseline-missing' }
  const difference = scopeDifference(scope, [baseline, trial])
  if (difference) return { invalid: difference }
  if ((baseline.nativeProject ?? '') !== (trial.nativeProject ?? ''))
    return { invalid: 'project-differs' }
  if (trial.batch.delivery === version) return { invalid: 'same-delivery' }
  if (trial.batch.expected.some(({ run }) => repeated.has(run))) return { invalid: 'run-repeated' }
  if (conflicted.has(trial.batch.delivery)) return { invalid: 'delivery-role-conflict' }
  return { baseline }
}

/** Code of the first gap between planned and captured attempts. It never excuses a wrong result. */
function gapReason(trial: EvidenceRun) {
  const gaps = attemptGaps(trial)
  return gapCodes.find(([name]) => gaps[name])?.[1]
}

type ControlVerdict = Pick<ControlView, 'state' | 'reason'>

function judgeControl(context: Context, evidence: EvidenceRun): ControlVerdict {
  const open = (reason: string): ControlVerdict => ({ state: 'pending', reason })
  const valid = validity(context, evidence)
  if ('invalid' in valid) return open(valid.invalid)
  const kinds = evidence.attempts.map(({ terminal }) => terminal.kind)
  if (kinds.includes('failed')) return { state: 'false-positive', reason: 'control-failed' }
  const gap = gapReason(evidence)
  if (gap) return open(gap)
  if (kinds.includes('interrupted')) return open('control-interrupted')
  if (kinds.includes('skipped')) return open('control-skipped')
  const [difference] = compareRuns(valid.baseline, evidence)
  return difference ? open(difference) : { state: 'accepted', reason: 'confirmed' }
}

const byId = (left: { id: string }, right: { id: string }) => compareText(left.id, right.id)

const ofProfile = <T extends LoadedTrial>(trials: T[], candidate: string) =>
  trials.filter(({ request }) => request.profile === candidate)

/** Judge every other correct delivery declared for a candidate profile, sorted by ID. */
export function assessControls(laboratory: LoadedLaboratory, candidate: string): ControlView[] {
  const context = contextOf(laboratory, candidate)
  return ofProfile(laboratory.controls, candidate)
    .map(({ request, evidence }) => ({
      id: request.id,
      profile: candidate,
      ...judgeControl(context, evidence),
    }))
    .sort(byId)
}

type DefectVerdict = Pick<DefectView, 'state' | 'reason'>

/**
 * Whether the passing baseline matched, in the same order, every comparison that the defective
 * attempt made up to and including the one in which it failed.
 */
function proven(baseline: AttemptEvidence, failed: AttemptEvidence) {
  // An identity bound after the failure cannot be observed in the attempt that stopped there.
  const correct = { ...baseline, readings: baseline.readings.slice(0, failed.readings.length) }
  return failed.readings.every((observed, position) => {
    const reading = correct.readings[position]
    return (
      reading?.outcome === 'match' &&
      reading.criterion === observed.criterion &&
      subjectKey(reading.subject) === subjectKey(observed.subject) &&
      sameBinding(reading, observed) &&
      sameExpected({ reading, attempt: correct }, { reading: observed, attempt: failed })
    )
  })
}

const occurrences = ({ phases }: AttemptEvidence, name: string) =>
  phases.filter(({ phase }) => phase === name).length

/**
 * Whether the defective attempt kept the validation phases of the passing one. It may lack later
 * phases, because it stops at the failure, but it cannot add any. A failure on persisted state also
 * needs a readback, and every one of them when it failed in the last comparison.
 */
function phasesKept(correct: AttemptEvidence, failed: AttemptEvidence, stage: string) {
  const contained = failed.phases.every(
    ({ phase }) => occurrences(failed, phase) <= occurrences(correct, phase),
  )
  if (!contained) return false
  if (stage !== 'persistence') return true
  const required = occurrences(correct, 'readback')
  const last = failed.readings.length === correct.readings.length
  return occurrences(failed, 'readback') >= (last ? required : Math.min(required, 1))
}

function judgeFailure(
  defect: DefectRequest,
  baseline: EvidenceRun,
  attempt: AttemptEvidence,
): DefectVerdict {
  const failure = attempt.readings.at(-1)
  if (
    failure?.outcome !== 'mismatch' ||
    failure.criterion !== defect.criterion ||
    subjectKey(failure.subject) !== subjectKey(defect.subject)
  )
    return { state: 'not-detected', reason: 'failed-outside-effect' }
  const clean =
    attempt.readings.slice(0, -1).every(({ outcome }) => outcome === 'match') &&
    attempt.phases.every(({ status }) => status === 'passed')
  if (!clean) return { state: 'pending', reason: 'effect-comparison-unconfirmed' }
  const { caseId, repeat } = attempt.attempt
  const correct = finalAttempts(baseline).get(JSON.stringify([caseId, repeat]))
  if (correct?.terminal.kind !== 'passed' || !proven(correct, attempt))
    return { state: 'pending', reason: 'baseline-unproven' }
  return phasesKept(correct, attempt, failure.subject.stage)
    ? { state: 'detected', reason: 'confirmed' }
    : { state: 'pending', reason: 'phases-differ' }
}

function judgeAttempt(
  defect: DefectRequest,
  baseline: EvidenceRun,
  attempt: AttemptEvidence,
): DefectVerdict {
  const { terminal } = attempt
  if (terminal.kind === 'passed') return { state: 'not-detected', reason: 'defect-passed' }
  if (terminal.kind === 'interrupted') return { state: 'pending', reason: terminal.code }
  if (terminal.kind === 'skipped') return { state: 'pending', reason: 'attempt-skipped' }
  return judgeFailure(defect, baseline, attempt)
}

function judgeDefect(
  context: Context,
  { request, evidence }: LoadedTrial<DefectRequest>,
): DefectVerdict {
  const valid = validity(context, evidence)
  if ('invalid' in valid) return { state: 'pending', reason: valid.invalid }
  const planned = new Set(
    evidence.batch.expected.filter(({ caseId }) => caseId === request.case).map(attemptKey),
  )
  if (!planned.size) return { state: 'pending', reason: 'case-not-planned' }
  const verdicts = evidence.attempts
    .filter(({ attempt }) => planned.has(attemptKey(attempt)))
    .map((attempt) => judgeAttempt(request, valid.baseline, attempt))
  const missed = verdicts.find(({ state }) => state === 'not-detected')
  if (missed) return missed
  const gap = gapReason(evidence)
  if (gap) return { state: 'pending', reason: gap }
  return (
    verdicts.find(({ state }) => state === 'pending') ?? { state: 'detected', reason: 'confirmed' }
  )
}

/** Judge every defective delivery declared for a candidate profile, sorted by ID. */
export function assessDefects(laboratory: LoadedLaboratory, candidate: string): DefectView[] {
  const context = contextOf(laboratory, candidate)
  return ofProfile(laboratory.defects, candidate)
    .map((trial) => ({
      id: trial.request.id,
      profile: candidate,
      caseId: trial.request.case,
      ...judgeDefect(context, trial),
    }))
    .sort(byId)
}

function residueFindings({ request, evidence }: LoadedRun) {
  const findings: Finding[] = []
  const add = (verdict: Finding['verdict'], code: string) =>
    findings.push({ verdict, reason: code + ': ' + request.id })
  const cleanupFailed = evidence?.attempts.some(({ phases }) =>
    phases.some(({ phase, status }) => phase === 'cleanup' && status !== 'passed'),
  )
  if (cleanupFailed) add('not-met', 'cleanup-failed')
  const { residue } = request
  if (!residue) add('pending', 'residue-unknown')
  else if (residue.remaining > 0) add('not-met', 'residue-found')
  else if (residue.checked === 0) add('pending', 'residue-unchecked')
  return findings
}

/** Judge whether the executions left synthetic resources behind, by count and cleanup phase. */
export function assessResidue(runs: LoadedRun[]): { verdict: Verdict; reasons: string[] } {
  if (!runs.length) return conclude([{ verdict: 'pending', reason: 'no-runs' }])
  return conclude(runs.flatMap(residueFindings))
}
