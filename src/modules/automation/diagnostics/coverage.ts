import { digest } from '../../../core/shared/hash.js'
import { strictJson } from '../json.js'
import { requireCoverageLedger } from './coverage-validation.js'
import type { EvaluatedComparison, Evidence } from './evidence.js'
import { evaluateTrace } from './evidence.js'
import { diagnoseForensics } from './forensics.js'
import { scopeKey, subjectKey } from './identity.js'
import type { Checkpoint, ForensicsInput, Reference, Scalar, Scope, Subject } from './types.js'
import { requireForensicsInput } from './validation.js'

/** Reviewed finding, acceptance criterion and regression test referenced by their originals. */
export interface CoverageLink {
  scope: Scope
  finding: Reference
  criterion: Reference
  test: { spec: Reference; caseId: string }
  /**
   * Business effect that must hold after the action, such as the removed record being absent.
   * Its target and field must also be asserted at stage `api` before the action with a literal
   * different from `expected` (baseline), and that literal must be equal across the pair.
   */
  effect: Checkpoint
  /** Unrelated record that must be asserted unchanged before (api) and after (persistence). */
  control: Checkpoint
}

export type ProofRole = 'defective' | 'corrected'

/** Pointer from a mission and session to one immutable Forensics manifest. */
export interface ProofPointer {
  role: ProofRole
  mission: string
  session: string
  sha256: string
}

export interface CoverageLedger {
  schema: 1
  link: CoverageLink
  /** A plan documents intent only and never counts as execution. */
  plan?: Reference
  proofs: ProofPointer[]
  revocations: { sha256: string; reason: string }[]
}

export type Cell = 'asserted-match' | 'asserted-mismatch' | 'observed-only' | 'absent'

type ProofProblem =
  | 'revoked'
  | 'unavailable'
  | 'digest-mismatch'
  | 'invalid-manifest'
  | 'foreign-test'
  | 'incomplete-execution'
  | 'not-executed'
  | 'interrupted'
  | 'unexpected-outcome'

export interface ProofCheck {
  pointer: ProofPointer
  accepted: boolean
  problem?: ProofProblem
  delivery?: string
  /** Literal initial value of the effect target, present only on accepted proofs. */
  baseline?: Scalar
  matrix: Record<string, Cell>
}

interface Row {
  key: string
  subject: Subject
}

const before = (subject: Subject): Subject => ({ ...subject, stage: 'api' })

function rows(link: CoverageLink): Row[] {
  return [
    { key: 'effect-before', subject: before(link.effect.subject) },
    { key: 'effect', subject: link.effect.subject },
    { key: 'control-before', subject: before(link.control.subject) },
    { key: 'control-after', subject: link.control.subject },
  ]
}

function cell(evidence: Evidence, subject: Subject): Cell {
  const key = subjectKey(subject)
  const asserted = evidence.comparisons.filter((entry) => subjectKey(entry.actual.subject) === key)
  if (asserted.some((entry) => entry.outcome === 'mismatch')) return 'asserted-mismatch'
  if (asserted.length > 0) return 'asserted-match'
  return evidence.observations.has(key) ? 'observed-only' : 'absent'
}

/** Criterion × assertion matrix of one evaluated attempt; every row is `absent` without evidence. */
export function matrixOf(link: CoverageLink, evidence: Evidence | undefined) {
  const matrix: Record<string, Cell> = {}
  for (const row of rows(link)) matrix[row.key] = evidence ? cell(evidence, row.subject) : 'absent'
  return matrix
}

export type ProofRead =
  { problem: ProofProblem; manifest?: never } | { manifest: ForensicsInput; problem?: never }

/** Read one proof from its raw bytes, checking the SHA-256 before validating the manifest. */
export function readProof(raw: string | undefined, sha256: string): ProofRead {
  if (raw === undefined) return { problem: 'unavailable' }
  if (digest(raw) !== sha256) return { problem: 'digest-mismatch' }
  try {
    const manifest = strictJson(raw)
    requireForensicsInput(manifest)
    return { manifest }
  } catch {
    return { problem: 'invalid-manifest' }
  }
}

function checkpointsKey(checkpoints: readonly Checkpoint[]) {
  return JSON.stringify(checkpoints.map((entry) => [subjectKey(entry.subject), entry.expected]))
}

function sameTest(link: CoverageLink, manifest: ForensicsInput) {
  const { batch } = manifest
  return (
    scopeKey(batch.scope) === scopeKey(link.scope) &&
    manifest.reference.source === link.criterion.source &&
    manifest.reference.revision === link.criterion.revision &&
    batch.scope.testRevision === link.test.spec.revision &&
    batch.expected.length > 0 &&
    batch.expected.every((attempt) => attempt.caseId === link.test.caseId) &&
    checkpointsKey(manifest.checkpoints) === checkpointsKey([link.effect, link.control])
  )
}

function failingComparison(evidence: Evidence): EvaluatedComparison | undefined {
  return evidence.comparisons.find((entry) => entry.outcome === 'mismatch')
}

type Attempted = ReturnType<typeof diagnoseForensics>['attempts'][number]

/** Defective build: the effect diverges first and the test fails on that same assertion. */
function failsForExpectedReason(link: CoverageLink, attempt: Attempted, evidence: Evidence) {
  const failure = failingComparison(evidence)
  return (
    attempt.verdict === 'divergence' &&
    subjectKey(attempt.checkpoint.subject) === subjectKey(link.effect.subject) &&
    failure !== undefined &&
    subjectKey(failure.actual.subject) === subjectKey(link.effect.subject) &&
    cell(evidence, before(link.control.subject)) === 'asserted-match'
  )
}

/** Corrected build: no divergence, and effect plus control were asserted, not only logged. */
function passesWithControl(link: CoverageLink, attempt: Attempted, evidence: Evidence) {
  const matrix = matrixOf(link, evidence)
  return (
    attempt.verdict === 'no-observed-divergence' &&
    failingComparison(evidence) === undefined &&
    Object.values(matrix).every((entry) => entry === 'asserted-match') &&
    controlOrdered(link, evidence)
  )
}

/** The control is asserted before the action, then the effect, then the control after it. */
export function controlOrdered(link: CoverageLink, evidence: Evidence) {
  const sequenceOf = (subject: Subject) =>
    evidence.comparisons.find((entry) => subjectKey(entry.actual.subject) === subjectKey(subject))
      ?.actual.sequence
  const first = sequenceOf(before(link.control.subject))
  const after = sequenceOf(link.control.subject)
  const effect = sequenceOf(link.effect.subject)
  if (first === undefined || after === undefined || effect === undefined) return false
  return first < effect && effect < after
}

type Judged =
  | { problem: ProofProblem; matrix: Record<string, Cell> }
  | { problem?: undefined; baseline: Scalar; matrix: Record<string, Cell> }

/** Only failed or passed runs count as execution; skipped or interrupted runs never do. */
function terminalProblem(manifest: ForensicsInput, executed: readonly Attempted[]) {
  const kinds = executed.map(({ traceIndex }) => manifest.batch.traces[traceIndex]?.terminal.kind)
  if (kinds.includes('interrupted')) return 'interrupted'
  if (kinds.includes('skipped')) return 'not-executed'
  return undefined
}

/**
 * Equivalent mass: the effect target is observed once and asserted once at stage `api` with an
 * independent literal, before the effect is read, and that literal differs from the expected
 * effect. Returns the literal so the pair can require the same initial value on both builds.
 */
function baselineOf(link: CoverageLink, evidence: Evidence, effect: EvaluatedComparison) {
  const key = subjectKey(before(link.effect.subject))
  const asserted = evidence.comparisons.filter((entry) => subjectKey(entry.actual.subject) === key)
  const [only, extra] = asserted
  const operand = only?.comparison.expected
  if (
    !only ||
    extra ||
    evidence.observations.get(key)?.length !== 1 ||
    operand?.kind !== 'literal' ||
    only.outcome !== 'match' ||
    only.comparison.sequence >= effect.actual.sequence ||
    operand.value === link.effect.expected
  )
    return undefined
  return { value: operand.value }
}

function independentChecks(link: CoverageLink, role: ProofRole, evidence: Evidence) {
  const find = (subject: Subject, expected: Checkpoint['expected']) =>
    evidence.comparisons.find(
      (entry) =>
        subjectKey(entry.actual.subject) === subjectKey(subject) &&
        entry.comparison.expected.kind === 'literal' &&
        entry.expected === expected,
    )
  const first = find(before(link.control.subject), link.control.expected)
  const effect = find(link.effect.subject, link.effect.expected)
  if (
    !first ||
    !effect ||
    first.outcome !== 'match' ||
    first.comparison.sequence >= effect.actual.sequence
  )
    return undefined
  const baseline = baselineOf(link, evidence, effect)
  if (!baseline) return undefined
  if (role === 'defective') return effect.outcome === 'mismatch' ? baseline : undefined
  const after = find(link.control.subject, link.control.expected)
  const ok =
    after !== undefined &&
    after.actual.sequence > effect.actual.sequence &&
    after.outcome === 'match'
  return ok ? baseline : undefined
}

function judgeExecution(link: CoverageLink, role: ProofRole, manifest: ForensicsInput): Judged {
  const forensic = diagnoseForensics(manifest)
  const executed = forensic.attempts.filter(({ attempt }) => attempt.caseId === link.test.caseId)
  const firstTrace = manifest.batch.traces[executed[0]?.traceIndex ?? -1]
  const matrix = matrixOf(link, firstTrace ? evaluateTrace(firstTrace) : undefined)
  if (executed.length === 0) return { problem: 'not-executed', matrix }
  const halted = terminalProblem(manifest, executed)
  if (halted) return { problem: halted, matrix }
  if (forensic.reconciliation.verdict !== 'complete' || forensic.unresolved.length > 0)
    return { problem: 'incomplete-execution', matrix }
  const judge = role === 'defective' ? failsForExpectedReason : passesWithControl
  const terminal = role === 'defective' ? 'failed' : 'passed'
  const baselines = executed.map((attempt) => {
    const trace = manifest.batch.traces[attempt.traceIndex]
    const evidence = trace ? evaluateTrace(trace) : undefined
    if (trace?.terminal.kind !== terminal || !evidence) return undefined
    const baseline = independentChecks(link, role, evidence)
    return baseline && judge(link, attempt, evidence) ? baseline : undefined
  })
  const [first] = baselines
  if (!first || baselines.some((entry) => entry === undefined || entry.value !== first.value))
    return { problem: 'unexpected-outcome', matrix }
  return { matrix, baseline: first.value }
}

/** Revalidate one proof from its raw bytes; revoked or unexecuted evidence is never accepted. */
export function checkProof(
  link: CoverageLink,
  pointer: ProofPointer,
  raw: string | undefined,
  revoked: ReadonlySet<string>,
): ProofCheck {
  requireCoverageLedger({ schema: 1, link, proofs: [pointer], revocations: [] })
  const empty = matrixOf(link, undefined)
  if (revoked.has(pointer.sha256))
    return { pointer, accepted: false, problem: 'revoked', matrix: empty }
  const read = readProof(raw, pointer.sha256)
  if (read.problem !== undefined)
    return { pointer, accepted: false, problem: read.problem, matrix: empty }
  const delivery = read.manifest.batch.delivery
  if (!sameTest(link, read.manifest))
    return { pointer, accepted: false, problem: 'foreign-test', delivery, matrix: empty }
  const judged = judgeExecution(link, pointer.role, read.manifest)
  if (judged.problem !== undefined)
    return { pointer, accepted: false, problem: judged.problem, delivery, matrix: judged.matrix }
  const { baseline, matrix } = judged
  return { pointer, accepted: true, delivery, baseline, matrix }
}

export type CoverageVerdict =
  | { verdict: 'covered'; reason: 'detected-before-and-passed-after' }
  | {
      verdict: 'not-demonstrated'
      reason: 'missing-contrast' | 'divergent-baseline' | 'contradictory-delivery'
    }
  | { verdict: 'unknown'; reason: 'no-valid-execution' }

export interface VerdictScope {
  /**
   * Restrict the pairs to corrected proofs of this delivery. Disputes are still computed from
   * every check, so a contradiction elsewhere is never hidden by the restriction.
   */
  correctedDelivery?: string
}

/**
 * A pair needs different deliveries and the same asserted initial value of the effect target.
 * Without a scope this is the general coverage verdict of `resolveCoverage`.
 */
export function verdictOf(
  checks: readonly ProofCheck[],
  scope: VerdictScope = {},
): CoverageVerdict {
  const accepted = (role: ProofRole) =>
    checks.filter((entry) => entry.accepted && entry.pointer.role === role)
  const defective = accepted('defective')
  const corrected = accepted('corrected')
  const { correctedDelivery } = scope
  const paired =
    correctedDelivery === undefined
      ? corrected
      : corrected.filter((entry) => entry.delivery === correctedDelivery)
  const contrasts = defective.flatMap((left) =>
    paired
      .filter((right) => right.delivery !== left.delivery)
      .map((right): [ProofCheck, ProofCheck] => [left, right]),
  )
  const matching = contrasts.filter(([left, right]) => left.baseline === right.baseline)
  if (matching.length > 0) {
    const disputed = new Set(
      checks
        .filter((entry) => entry.problem === 'unexpected-outcome')
        .map((entry) => entry.delivery),
    )
    const failed = new Set(defective.map((entry) => entry.delivery))
    for (const pass of corrected) if (failed.has(pass.delivery)) disputed.add(pass.delivery)
    if (
      matching.every(([left, right]) => disputed.has(left.delivery) || disputed.has(right.delivery))
    )
      return { verdict: 'not-demonstrated', reason: 'contradictory-delivery' }
    return { verdict: 'covered', reason: 'detected-before-and-passed-after' }
  }
  if (contrasts.length > 0) return { verdict: 'not-demonstrated', reason: 'divergent-baseline' }
  const executed = checks.some((entry) => entry.problem === 'unexpected-outcome' || entry.accepted)
  if (executed) return { verdict: 'not-demonstrated', reason: 'missing-contrast' }
  return { verdict: 'unknown', reason: 'no-valid-execution' }
}

export type CoverageResult = CoverageVerdict & {
  finding: Reference
  criterion: Reference
  test: CoverageLink['test']
  plan: { reference: Reference; countsAsExecution: false } | undefined
  proofs: ProofCheck[]
}

/**
 * Close the loop finding → criterion → test → attempt → proof. Each session supplies the raw
 * manifests it can read; the ledger is validated, pointers are revalidated by SHA-256 and the
 * result is recomputed. An invalid ledger throws before any proof is read.
 */
export function resolveCoverage(
  ledger: unknown,
  store: ReadonlyMap<string, string>,
): CoverageResult {
  requireCoverageLedger(ledger)
  const revoked = new Set(ledger.revocations.map((entry) => entry.sha256))
  const checks = ledger.proofs.map((pointer) =>
    checkProof(ledger.link, pointer, store.get(pointer.sha256), revoked),
  )
  return {
    finding: ledger.link.finding,
    criterion: ledger.link.criterion,
    test: ledger.link.test,
    plan: ledger.plan ? { reference: ledger.plan, countsAsExecution: false } : undefined,
    ...verdictOf(checks),
    proofs: checks,
  }
}
