import { requireThat } from '../../../core/shared/assertions.js'
import { digest } from '../../../core/shared/hash.js'
import {
  controlOrdered,
  type CoverageLedger,
  type CoverageLink,
  type CoverageResult,
  matrixOf,
  type ProofCheck,
  type ProofPointer,
  readProof,
  resolveCoverage,
} from './coverage.js'
import { requireCoverageLedger } from './coverage-validation.js'
import { type EvaluatedComparison, evaluateTrace, type Evidence } from './evidence.js'
import { subjectKey } from './identity.js'
import { label } from './playwright-observation.js'
import type { Checkpoint, ForensicsInput, Subject, Terminal, Trace } from './types.js'
import { requireForensicsInput } from './validation.js'

/** Suggestion, preventive test, demonstrated detection or withdrawn credit. */
type DetectionState = 'suggestion' | 'preventive' | 'demonstrated' | 'revoked'

/** Why one attempt failed or passed, recomputed from its own trace. */
type AttemptCause =
  | 'expected-failure'
  | 'preparation-failure'
  | 'wrong-reason'
  | 'passed-with-control'
  | 'passed-without-control'
  | 'not-executed'

/** One reported attempt bound to its product, version, execution and artifact. */
interface AttemptLink {
  role: ProofPointer['role']
  artifact: ProofPointer
  accepted: boolean
  product: string
  version: string
  run: string
  repeat: number
  retry: number
  terminal: Terminal['kind']
  cause: AttemptCause
}

export interface DetectionQuery {
  /** Coverage ledger received as unknown data and validated before any proof is read. */
  ledger: unknown
  /** Raw manifests available to this session, keyed by SHA-256. */
  store: ReadonlyMap<string, string>
  /** Delivery under evaluation. Credit holds only when it is the corrected delivery proven. */
  delivery: string
}

type StateReason =
  | 'detected-before-and-passed-after'
  | 'delivery-changed'
  | 'proof-withdrawn'
  | 'missing-contrast'
  | 'divergent-baseline'
  | 'contradictory-delivery'
  | 'planned-only'
  | 'no-valid-execution'

export interface DetectionAssessment {
  state: DetectionState
  reason: StateReason
  coverage: Pick<CoverageResult, 'verdict' | 'reason'>
  finding: CoverageLink['finding']
  rule: CoverageLink['criterion']
  test: CoverageLink['test']
  assertion: { effect: Checkpoint; control: Checkpoint }
  product: string
  delivery: string
  attempts: AttemptLink[]
}

const before = (subject: Subject): Subject => ({ ...subject, stage: 'api' })

/** The failing assertion reads the effect with the same literal the link declares. */
function equivalent(entry: EvaluatedComparison, checkpoint: Checkpoint) {
  return entry.comparison.expected.kind === 'literal' && entry.expected === checkpoint.expected
}

/** A failure on the baseline or the control read before the action is a preparation failure. */
function failureCause(link: CoverageLink, failure: EvaluatedComparison): AttemptCause {
  const key = subjectKey(failure.actual.subject)
  if (key === subjectKey(link.effect.subject))
    return equivalent(failure, link.effect) ? 'expected-failure' : 'wrong-reason'
  const preparation = [before(link.effect.subject), before(link.control.subject)].map(subjectKey)
  return preparation.includes(key) ? 'preparation-failure' : 'wrong-reason'
}

/** Same rows and order the corrected proof requires; only the label is decided here. */
function passedCause(link: CoverageLink, evidence: Evidence): AttemptCause {
  const matrix = Object.values(matrixOf(link, evidence))
  return matrix.every((cell) => cell === 'asserted-match') && controlOrdered(link, evidence)
    ? 'passed-with-control'
    : 'passed-without-control'
}

/**
 * A valid failed trace always ends on its first mismatch (`evaluateTrace` refuses the others),
 * so a failed attempt without an evaluable mismatch is `not-executed`.
 */
function causeOf(link: CoverageLink, trace: Trace): AttemptCause {
  const evidence = evaluateTrace(trace)
  const { kind } = trace.terminal
  const failure = evidence?.comparisons.find((entry) => entry.outcome === 'mismatch')
  if (kind === 'failed' && failure) return failureCause(link, failure)
  if (kind !== 'passed' || !evidence) return 'not-executed'
  return passedCause(link, evidence)
}

/** Every attempt of the linked case stays listed, so a green retry never hides a failure. */
function attemptsOf(link: CoverageLink, store: DetectionQuery['store'], checks: ProofCheck[]) {
  return checks.flatMap(({ pointer, accepted }) => {
    const { manifest } = readProof(store.get(pointer.sha256), pointer.sha256)
    const traces = manifest?.batch.traces ?? []
    return traces
      .filter((trace) => trace.attempt.caseId === link.test.caseId)
      .map((trace): AttemptLink => ({
        role: pointer.role,
        artifact: pointer,
        accepted,
        product: trace.scope.product,
        version: trace.delivery,
        run: trace.attempt.run,
        repeat: trace.attempt.repeat,
        retry: trace.attempt.retry,
        terminal: trace.terminal.kind,
        cause: causeOf(link, trace),
      }))
  })
}

/** Keep the defective proofs and only the corrected proofs of the delivery under evaluation. */
function creditFor(ledger: CoverageLedger, query: DetectionQuery, checks: ProofCheck[]) {
  const proofs = ledger.proofs.filter(
    (pointer, index) => pointer.role === 'defective' || checks[index]?.delivery === query.delivery,
  )
  return resolveCoverage({ ...ledger, proofs }, query.store)
}

/**
 * `delivery-changed` only when no accepted corrected proof is of the delivery under evaluation.
 * Otherwise the delivery was proven and the cycle, restricted to it, gives the reason.
 */
function coveredState(
  ledger: CoverageLedger,
  query: DetectionQuery,
  checks: ProofCheck[],
): { state: DetectionState; reason: StateReason } {
  const proven = checks.some(
    (entry) =>
      entry.accepted && entry.pointer.role === 'corrected' && entry.delivery === query.delivery,
  )
  if (!proven) return { state: 'revoked', reason: 'delivery-changed' }
  const credit = creditFor(ledger, query, checks)
  return credit.verdict === 'covered'
    ? { state: 'demonstrated', reason: credit.reason }
    : { state: 'preventive', reason: credit.reason }
}

function stateOf(
  ledger: CoverageLedger,
  query: DetectionQuery,
  coverage: CoverageResult,
): { state: DetectionState; reason: StateReason } {
  if (coverage.verdict === 'covered') return coveredState(ledger, query, coverage.proofs)
  const unrevoked = { ...ledger, revocations: [] }
  if (
    ledger.revocations.length > 0 &&
    resolveCoverage(unrevoked, query.store).verdict === 'covered'
  )
    return { state: 'revoked', reason: 'proof-withdrawn' }
  if (coverage.verdict === 'not-demonstrated')
    return { state: 'preventive', reason: coverage.reason }
  return {
    state: 'suggestion',
    reason: ledger.plan && ledger.proofs.length === 0 ? 'planned-only' : 'no-valid-execution',
  }
}

/**
 * Decide whether the linked test demonstrably detects the regression for the delivery under
 * evaluation. Reuses the coverage cycle; adds per-attempt causes and credit withdrawal when a
 * proof is revoked or the delivery changes. Throws on an invalid ledger or delivery label.
 */
export function assessDetection(query: DetectionQuery): DetectionAssessment {
  const { ledger, store, delivery } = query
  requireCoverageLedger(ledger)
  requireThat(label(delivery), 'Invalid delivery under evaluation')
  const coverage = resolveCoverage(ledger, store)
  const { link } = ledger
  return {
    ...stateOf(ledger, query, coverage),
    coverage: { verdict: coverage.verdict, reason: coverage.reason },
    finding: link.finding,
    rule: link.criterion,
    test: link.test,
    assertion: { effect: link.effect, control: link.control },
    product: link.scope.product,
    delivery,
    attempts: attemptsOf(link, store, coverage.proofs),
  }
}

function checkpointKeys(link: CoverageLink, manifest: ForensicsInput) {
  const linked = new Map(
    [link.effect, link.control].map((entry) => [subjectKey(entry.subject), entry.expected]),
  )
  const preparation = [before(link.effect.subject), before(link.control.subject)].map(subjectKey)
  const seen = new Set<string>()
  for (const checkpoint of manifest.checkpoints) {
    const key = subjectKey(checkpoint.subject)
    seen.add(key)
    if (linked.has(key))
      requireThat(
        linked.get(key) === checkpoint.expected,
        'Report assertion differs from the linked one',
      )
    else requireThat(preparation.includes(key), 'Report checkpoint is outside the linked assertion')
  }
  return seen
}

/**
 * Turn a manifest imported from a report (Playwright, CI or the Cypress sample) into a proof for
 * the link. Only the linked effect and control, with the same expected literals, and their reads
 * before the action may appear as checkpoints; the result keeps `[effect, control]`. A defective
 * run stops at the effect, so the control may appear only through its read before the action.
 */
export function detectionProof(link: CoverageLink, manifest: ForensicsInput) {
  requireCoverageLedger({ schema: 1, link, proofs: [], revocations: [] })
  requireForensicsInput(manifest)
  const seen = checkpointKeys(link, manifest)
  const control = [link.control.subject, before(link.control.subject)].map(subjectKey)
  requireThat(
    seen.has(subjectKey(link.effect.subject)) && control.some((key) => seen.has(key)),
    'Report does not assert the linked effect and control',
  )
  const proof: ForensicsInput = { ...manifest, checkpoints: [link.effect, link.control] }
  requireForensicsInput(proof)
  const raw = JSON.stringify(proof)
  return { raw, sha256: digest(raw) }
}
