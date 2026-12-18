import type { AttestedReviewRun, ReviewSessionAttestation } from '../contracts/review-evidence.js'
import { arrayOf, isRecord, requireThat as check } from '../core/shared/assertions.js'
import { digest } from '../core/shared/hash.js'
import type { RunContext } from '../core/types.js'

/**
 * Trust scope of a verified review: the host attested a separate, sealed session
 * linked to the exact finding revision, with distinct control and source runs.
 * Reviewer names and prose are never used to infer human independence.
 */
const verificationScope = 'host-attested-session'

/** Identifiers a reviewer submits to request verification. Contents are never accepted. */
interface VerificationRequest {
  session: string
  control: string
  source: string
}

/** Immutable receipt stored with a verified review. Holds identifiers and digests only. */
export interface ReviewVerification {
  schema: 1
  scope: typeof verificationScope
  humanIndependence: 'not-verified'
  session: string
  finding: string
  verdict: ReviewSessionAttestation['verdict']
  reportHash: string
  sealedAt: string
  control: AttestedReviewRun
  source: AttestedReviewRun
  receipt: string
}

/** How much a recorded verdict can be trusted. Legacy records are declarative. */
export type ReviewAssurance =
  { level: 'declarative' } | { level: 'verified'; scope: typeof verificationScope; receipt: string }

/** The origin finding revision a verification must be bound to. */
interface VerificationLink {
  finding: string
  verdict: ReviewSessionAttestation['verdict']
  reportHash: string
  originRuns: readonly { planHash?: string | undefined; resultHash?: string | undefined }[]
}

const sessionPattern = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,119}$/
const runPattern = /^E[1-9]\d*$/
const hashPattern = /^[a-f0-9]{64}$/

function matches(pattern: RegExp, value: unknown): value is string {
  return typeof value === 'string' && pattern.test(value)
}

function isVerdict(value: unknown): value is ReviewSessionAttestation['verdict'] {
  return value === 'confirmed' || value === 'refuted' || value === 'inconclusive'
}

function isTimestamp(value: unknown): value is string {
  return typeof value === 'string' && !Number.isNaN(Date.parse(value))
}

function isAttestedRun(value: unknown): value is AttestedReviewRun {
  return (
    isRecord(value) &&
    matches(runPattern, value.id) &&
    matches(hashPattern, value.planHash) &&
    matches(hashPattern, value.resultHash)
  )
}

function isTarget(value: unknown): value is ReviewSessionAttestation['target'] {
  return (
    isRecord(value) &&
    typeof value.session === 'string' &&
    typeof value.reportHash === 'string' &&
    typeof value.finding === 'string'
  )
}

function isAttestation(value: unknown): value is ReviewSessionAttestation {
  return (
    isRecord(value) &&
    typeof value.session === 'string' &&
    matches(runPattern, value.control) &&
    matches(runPattern, value.source) &&
    isTarget(value.target) &&
    isVerdict(value.verdict) &&
    isTimestamp(value.sealedAt) &&
    arrayOf(value.runs, isAttestedRun)
  )
}

/** Accept exactly the three identifiers, rejecting extra fields and reused runs. */
function parseVerificationRequest(value: unknown): VerificationRequest {
  check(isRecord(value) && Object.keys(value).length === 3, 'Invalid verification request')
  const { session, control, source } = value
  check(
    matches(sessionPattern, session) &&
      matches(runPattern, control) &&
      matches(runPattern, source) &&
      control !== source,
    'Invalid verification request',
  )
  return { session, control, source }
}

function attestation(
  ctx: Pick<RunContext, 'reviewEvidence'>,
  session: string,
): ReviewSessionAttestation {
  check(ctx.reviewEvidence, 'Review evidence host unavailable')
  const value: unknown = ctx.reviewEvidence.reviewSession(session)
  check(isAttestation(value) && value.session === session, 'Review session attestation missing')
  return value
}

function checkLinkage(ctx: RunContext, facts: ReviewSessionAttestation, link: VerificationLink) {
  const { target } = facts
  check(facts.verdict === link.verdict, 'Review verdict differs from attestation')
  check(facts.session !== ctx.state.id, 'Review session must be separate from the origin session')
  check(
    target.session === ctx.state.id &&
      target.reportHash === link.reportHash &&
      target.finding === link.finding,
    'Review session is not linked to this finding revision',
  )
  const sealed = Date.parse(facts.sealedAt)
  const closed = Date.parse(ctx.state.closed ?? '')
  check(sealed > closed && sealed <= Date.now(), 'Review session seal is stale or invalid')
}

function attestedRun(facts: ReviewSessionAttestation, id: string): AttestedReviewRun {
  const [found, ...conflicts] = facts.runs.filter((run) => run.id === id)
  check(found && conflicts.length === 0, `Review run missing or contradictory: ${id}`)
  const { planHash, resultHash } = found
  return Object.freeze({ id, planHash, resultHash })
}

function originHashes(ctx: RunContext, link: VerificationLink): Set<string> {
  const hashes = [...ctx.state.runs, ...link.originRuns].flatMap((run) => [
    run.planHash,
    run.resultHash,
  ])
  return new Set(hashes.filter((hash): hash is string => typeof hash === 'string'))
}

function checkDistinct(control: AttestedReviewRun, source: AttestedReviewRun, origin: Set<string>) {
  check(
    control.planHash !== source.planHash && control.resultHash !== source.resultHash,
    'Control and source evidence must be distinct',
  )
  const reused = [control, source].some(
    (run) => origin.has(run.planHash) || origin.has(run.resultHash),
  )
  check(!reused, 'Review evidence reuses origin plans or results')
}

function receiptOf(body: Omit<ReviewVerification, 'receipt'>): string {
  const { control, source } = body
  return digest(
    JSON.stringify([
      body.schema,
      body.scope,
      body.humanIndependence,
      body.session,
      body.finding,
      body.verdict,
      body.reportHash,
      body.sealedAt,
      [control.id, control.planHash, control.resultHash],
      [source.id, source.planHash, source.resultHash],
    ]),
  )
}

/**
 * Verify a review request against host-attested facts and return a frozen receipt.
 * Throws when the host, attestation, linkage, seal, or evidence distinctness fails.
 */
function verifyReview(
  ctx: RunContext,
  link: VerificationLink,
  request: VerificationRequest,
): ReviewVerification {
  const facts = attestation(ctx, request.session)
  checkLinkage(ctx, facts, link)
  check(
    facts.control === request.control && facts.source === request.source,
    'Review evidence roles differ',
  )
  const control = attestedRun(facts, request.control)
  const source = attestedRun(facts, request.source)
  checkDistinct(control, source, originHashes(ctx, link))
  const body: Omit<ReviewVerification, 'receipt'> = {
    schema: 1 as const,
    scope: verificationScope,
    humanIndependence: 'not-verified' as const,
    session: request.session,
    finding: link.finding,
    verdict: link.verdict,
    reportHash: link.reportHash,
    sealedAt: facts.sealedAt,
    control,
    source,
  }
  return Object.freeze({ ...body, receipt: receiptOf(body) })
}

/** Verify only when the reviewer explicitly asked for it; any request fails closed. */
export function requestedVerification(
  ctx: RunContext,
  input: unknown,
  link: VerificationLink,
): ReviewVerification | undefined {
  if (!isRecord(input) || !Object.hasOwn(input, 'verification')) return undefined
  return verifyReview(ctx, link, parseVerificationRequest(input.verification))
}

/** Structural check for a stored receipt. Trust still requires {@link revalidateVerification}. */
export function isReviewVerification(value: unknown): value is ReviewVerification {
  return isRecord(value) && hasReceiptScope(value) && hasReceiptEvidence(value)
}

function hasReceiptScope(value: Record<string, unknown>): boolean {
  return (
    value.schema === 1 &&
    value.scope === verificationScope &&
    value.humanIndependence === 'not-verified' &&
    matches(hashPattern, value.receipt)
  )
}

function hasReceiptEvidence(value: Record<string, unknown>): boolean {
  return (
    matches(sessionPattern, value.session) &&
    typeof value.finding === 'string' &&
    typeof value.reportHash === 'string' &&
    isVerdict(value.verdict) &&
    isTimestamp(value.sealedAt) &&
    isAttestedRun(value.control) &&
    isAttestedRun(value.source)
  )
}

/**
 * Re-query the host and rebuild the receipt before a stored verification is reused.
 * Throws when the receipt was altered or the host facts no longer match it.
 */
export function revalidateVerification(
  ctx: RunContext,
  stored: ReviewVerification,
  link: VerificationLink,
): ReviewAssurance {
  check(
    stored.verdict === link.verdict &&
      stored.finding === link.finding &&
      stored.reportHash === link.reportHash &&
      receiptOf(stored) === stored.receipt,
    'Review verification receipt does not match',
  )
  const { session, control, source } = stored
  const fresh = verifyReview(ctx, link, { session, control: control.id, source: source.id })
  check(fresh.receipt === stored.receipt, 'Review verification receipt does not match')
  return { level: 'verified', scope: verificationScope, receipt: stored.receipt }
}

/** Recheck previously credited evidence outside the original mission without trusting file paths. */
export function currentReview(
  host: RunContext['reviewEvidence'],
  origin: unknown,
  decision: Record<string, unknown>,
): boolean {
  const item = decision.verification
  if (item === undefined) return true
  if (!isReviewVerification(item) || !host || typeof origin !== 'string') return false
  try {
    const facts = attestation({ reviewEvidence: host }, item.session)
    return matchesAttestation(facts, origin, decision, item)
  } catch {
    return false
  }
}

function matchesAttestation(
  facts: ReviewSessionAttestation,
  origin: string,
  decision: Record<string, unknown>,
  stored: ReviewVerification,
) {
  if (
    !sameTarget(facts, origin, decision) ||
    facts.control !== stored.control.id ||
    facts.source !== stored.source.id
  )
    return false
  const control = attestedRun(facts, facts.control)
  const source = attestedRun(facts, facts.source)
  checkDistinct(control, source, new Set())
  const live = {
    ...stored,
    control,
    source,
    verdict: facts.verdict,
    reportHash: facts.target.reportHash,
    finding: facts.target.finding,
    sealedAt: facts.sealedAt,
  }
  return receiptOf(stored) === stored.receipt && receiptOf(live) === stored.receipt
}

function sameTarget(
  facts: ReviewSessionAttestation,
  origin: string,
  decision: Record<string, unknown>,
) {
  const { target } = facts
  return (
    target.session === origin &&
    origin !== facts.session &&
    target.finding === decision.finding &&
    target.reportHash === decision.reportHash &&
    facts.verdict === decision.verdict &&
    Date.parse(facts.sealedAt) <= Date.now()
  )
}
