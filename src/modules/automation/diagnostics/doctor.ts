import { reconcile } from './attempts.js'
import type { Entity, EvaluatedComparison, Evidence } from './evidence.js'
import { confirmsEntity, confirmsInitialState, observationsFor } from './evidence.js'
import { challengeKey, scopeKey, subjectKey } from './identity.js'
import type { Checkpoint, DoctorInput, Observation, Scalar, Trace } from './types.js'

type MatchedTrace = ReturnType<typeof reconcile>['matched'][number]

interface Proof {
  baselineTraceIndex: number
  contrastTraceIndex: number
  baselineValue: Observation
  contrastValue: Observation
}

function directLiteral({ comparisons }: Evidence, observation: Observation, effect: Checkpoint) {
  return comparisons.find(
    ({ comparison }) =>
      comparison.actual === observation.sequence &&
      comparison.expected.kind === 'literal' &&
      comparison.expected.value === effect.expected,
  )
}

function weakenedComparison(
  { comparisons }: Evidence,
  contrastValue: Observation,
  effect: Checkpoint,
) {
  const copied = comparisons.find(
    ({ comparison }) =>
      comparison.actual === contrastValue.sequence && comparison.expected.kind === 'observed',
  )
  if (copied) return { reason: 'observed-expectation', comparison: copied }
  const onlyHttpStatus =
    comparisons.length > 0 &&
    comparisons.every(
      ({ actual }) => actual.subject.stage === 'api' && actual.subject.field === 'httpStatus',
    )
  if (onlyHttpStatus) return { reason: 'transport-only', comparisons }
  const wrongExpected = comparisons.find(({ actual }) => actual.sequence === contrastValue.sequence)
  if (wrongExpected) return { reason: 'wrong-expected-value', comparison: wrongExpected }
  const wrongTarget = comparisons.find(
    ({ actual }) => subjectKey(actual.subject) !== subjectKey(effect.subject),
  )
  if (wrongTarget) return { reason: 'wrong-target', comparison: wrongTarget, comparisons }
  return { reason: 'missing-effect-comparison', comparisons }
}

function stoppedAt(
  trace: Trace,
  evaluated: EvaluatedComparison | undefined,
): evaluated is EvaluatedComparison {
  return (
    evaluated !== undefined &&
    evaluated.outcome === 'mismatch' &&
    trace.terminal.kind === 'failed' &&
    trace.terminal.sequence === evaluated.comparison.sequence
  )
}

function incidentalFailure(baseline: MatchedTrace, contrast: MatchedTrace, effect: Checkpoint) {
  const failure = contrast.evidence.comparisons.at(-1)
  if (!stoppedAt(contrast.trace, failure)) return
  const subject = subjectKey(failure.actual.subject)
  if (subject === subjectKey(effect.subject) || failure.comparison.expected.kind !== 'literal')
    return
  const control = baseline.evidence.comparisons.find(
    (entry) =>
      subjectKey(entry.actual.subject) === subject &&
      entry.comparison.expected.kind === 'literal' &&
      entry.expected === failure.expected,
  )
  return control ? { failure, control } : undefined
}

function reversedControl(baseline: MatchedTrace, contrast: MatchedTrace, effect: Checkpoint) {
  if (contrast.trace.terminal.kind !== 'passed') return false
  const first = observationsFor(baseline.evidence, effect.subject)
  const second = observationsFor(contrast.evidence, effect.subject)
  if (first.length !== 1 || second.length !== 1 || !first[0] || !second[0]) return false
  return (
    stoppedAt(baseline.trace, directLiteral(baseline.evidence, first[0], effect)) &&
    directLiteral(contrast.evidence, second[0], effect)?.outcome === 'match'
  )
}

function missingTarget(trace: MatchedTrace, effect: Checkpoint) {
  if (observationsFor(trace.evidence, effect.subject).length) return
  const compared = trace.evidence.comparisons.map(({ actual }) => actual.subject)
  if (!compared.length) return
  return { detail: 'wrong-target', expectedSubject: effect.subject, compared }
}

function targetGaps(baseline: MatchedTrace, contrast: MatchedTrace, effect: Checkpoint) {
  const control = missingTarget(baseline, effect)
  const challenge = missingTarget(contrast, effect)
  return control || challenge ? { targets: { baseline: control, contrast: challenge } } : {}
}

function comparePair(baseline: MatchedTrace, contrast: MatchedTrace, effect: Checkpoint) {
  const references = {
    baselineTraceIndex: baseline.traceIndex,
    contrastTraceIndex: contrast.traceIndex,
  }
  if (reversedControl(baseline, contrast, effect))
    return { verdict: 'inconclusive' as const, reason: 'reversed-control', ...references }
  const good = observationsFor(baseline.evidence, effect.subject)
  const bad = observationsFor(contrast.evidence, effect.subject)
  const [baselineValue] = good
  const [contrastValue] = bad
  if (
    baseline.trace.terminal.kind !== 'passed' ||
    good.length !== 1 ||
    bad.length !== 1 ||
    !baselineValue ||
    !contrastValue ||
    baselineValue.value !== effect.expected ||
    contrastValue.value === effect.expected
  )
    return {
      verdict: 'inconclusive' as const,
      reason: 'effect-contrast-unproven',
      ...references,
      ...targetGaps(baseline, contrast, effect),
    }
  const proof: Proof = { ...references, baselineValue, contrastValue }
  if (contrast.trace.terminal.kind === 'passed')
    return {
      verdict: 'weakened' as const,
      ...proof,
      ...weakenedComparison(contrast.evidence, contrastValue, effect),
    }
  return evaluateFailure(baseline, contrast, effect, proof)
}

function evaluateFailure(
  baseline: MatchedTrace,
  contrast: MatchedTrace,
  effect: Checkpoint,
  proof: Proof,
) {
  const { baselineValue, contrastValue } = proof
  const baselineComparison = directLiteral(baseline.evidence, baselineValue, effect)
  const contrastComparison = directLiteral(contrast.evidence, contrastValue, effect)
  if (baselineComparison?.outcome === 'match' && stoppedAt(contrast.trace, contrastComparison))
    return { verdict: 'demonstrated' as const, ...proof, baselineComparison, contrastComparison }
  if (!baselineComparison && !contrastComparison) {
    const incidental = incidentalFailure(baseline, contrast, effect)
    if (incidental)
      return {
        verdict: 'weakened' as const,
        reason: 'wrong-target',
        detail: 'failed-outside-effect',
        ...proof,
        ...incidental,
      }
  }
  const reason = failureReason(contrast, effect)
  return { verdict: 'inconclusive' as const, reason, ...proof }
}

function failureReason(contrast: MatchedTrace, effect: Checkpoint) {
  if (contrast.trace.terminal.kind === 'interrupted') return 'interrupted-before-comparison'
  const failed = contrast.evidence.comparisons.at(-1)
  if (failed && subjectKey(failed.actual.subject) === subjectKey(effect.subject))
    return 'inconsistent-effect-comparison'
  return 'failed-outside-effect'
}

function pairAttempts(baseline: MatchedTrace[], contrast: MatchedTrace[]) {
  const grouped = Map.groupBy(contrast, ({ trace }) => challengeKey(trace.attempt))
  const pairs: [MatchedTrace, MatchedTrace][] = []
  const seen = new Set<string>()
  for (const trace of baseline) {
    const key = challengeKey(trace.trace.attempt)
    const [other, additional] = grouped.get(key) ?? []
    if (!other || additional || seen.has(key)) return []
    pairs.push([trace, other])
    seen.add(key)
  }
  return pairs.length === contrast.length ? pairs : []
}

function missingPrecondition(
  paired: ReturnType<typeof pairAttempts>,
  effect: Checkpoint,
  initial?: Scalar,
  entity?: Entity,
) {
  if (
    initial !== undefined &&
    paired.some((pair) =>
      pair.some((side) => !confirmsInitialState(side.evidence, effect.subject, initial)),
    )
  )
    return 'initial-state-unproven' as const
  if (
    entity &&
    paired.some((pair) =>
      pair.some(
        ({ evidence, trace }) =>
          trace.terminal.kind !== 'interrupted' &&
          !confirmsEntity(evidence, effect.subject, entity),
      ),
    )
  )
    return 'entity-unproven' as const
  return undefined
}

/** Diagnose efficacy using paired versions and the same declared user-visible or API effect. */
export function diagnoseDoctor(
  { reference, effect, baseline, contrast }: DoctorInput,
  initial?: Scalar,
  entity?: Entity,
) {
  const good = reconcile(baseline)
  const bad = reconcile(contrast)
  const report = { reference, effect, baseline: good.report, contrast: bad.report }
  if (good.report.verdict !== 'complete' || bad.report.verdict !== 'complete')
    return {
      ...report,
      verdict: 'inconclusive' as const,
      reason: 'attempts-unreconciled',
      pairs: [],
    }
  if (
    scopeKey(baseline.scope) !== scopeKey(contrast.scope) ||
    baseline.delivery === contrast.delivery
  )
    return {
      ...report,
      verdict: 'inconclusive' as const,
      reason: 'incompatible-versions',
      pairs: [],
    }
  const paired = pairAttempts(good.matched, bad.matched)
  if (paired.length === 0)
    return { ...report, verdict: 'inconclusive' as const, reason: 'unpaired-attempts', pairs: [] }
  const missing = missingPrecondition(paired, effect, initial, entity)
  if (missing) return { ...report, verdict: 'inconclusive' as const, reason: missing, pairs: [] }
  const pairs = paired.map(([left, right]) => comparePair(left, right, effect))
  if (pairs.some(({ verdict }) => verdict === 'weakened'))
    return { ...report, verdict: 'weakened' as const, pairs }
  if (pairs.every(({ verdict }) => verdict === 'demonstrated'))
    return { ...report, verdict: 'demonstrated' as const, pairs }
  return { ...report, verdict: 'inconclusive' as const, reason: 'effect-not-demonstrated', pairs }
}
