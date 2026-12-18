import { lstatSync, readFileSync, realpathSync } from 'node:fs'
import { basename, isAbsolute, join, relative, sep } from 'node:path'

import type { ReviewEvidenceHost } from '../contracts/review-evidence.js'
import { isRecord } from '../core/shared/assertions.js'
import { digest } from '../core/shared/hash.js'
import {
  assessReviewContinuity,
  findingContinuity,
  latestAcceptedReview,
  readReviewCheckpoint,
} from './review-continuity.js'
import { currentReview } from './review-verification.js'

/**
 * How far a stored rule's credited evidence is proven by its sealed originals.
 *
 * - `current`: the report, the finding's run and replay artifacts, and every field of the
 *   latest review match what was credited.
 * - `unproven`: everything verifiable still matches, but the record predates review
 *   fingerprints, so in-place edits to the review text cannot be excluded.
 * - `altered`: sealed bytes or the credited review content changed.
 * - `superseded`: a later review replaced the credited one; storing the rule again is required.
 * - `revoked`: the latest review no longer confirms the credited report revision.
 * - `unavailable`: the origin or its evidence cannot be read safely or is malformed.
 */
export type EvidenceStatus =
  'current' | 'unproven' | 'altered' | 'superseded' | 'revoked' | 'unavailable'

/** The evidence a stored rule claims. Records written before fingerprints omit `reviewFingerprint`. */
export interface EvidenceClaim {
  finding: string
  reportHash: string
  reviewedAt: string
  reviewFingerprint?: string
}

type Fault = Exclude<EvidenceStatus, 'current' | 'unproven'>

class EvidenceFault extends Error {
  readonly status: Fault
  constructor(status: Fault) {
    super('Library evidence ' + status)
    this.status = status
  }
}

const hashPattern = /^[a-f0-9]{64}$/
const findingPattern = /^F[1-9]\d*$/
const runPattern = /^E[1-9]\d*$/
const originDirectory = '.qa'
const maxBytes = 32 * 1024 * 1024

function fail(status: Fault): never {
  throw new EvidenceFault(status)
}

function originRoot(origin: string) {
  if (!isAbsolute(origin) || basename(origin) !== originDirectory) fail('unavailable')
  return realpathSync(origin)
}

/** Read a regular file only when its resolved path stays inside the origin directory. */
function sealedBytes(root: string, ...parts: string[]) {
  const real = realpathSync(join(root, ...parts))
  const inside = relative(root, real)
  if (!inside || inside === '..' || inside.startsWith('..' + sep) || isAbsolute(inside))
    fail('unavailable')
  const info = lstatSync(real)
  if (!info.isFile() || info.size > maxBytes) fail('unavailable')
  return readFileSync(real)
}

function decode(bytes: Buffer): unknown {
  return JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, ''))
}

function sealedFinding(root: string, reportHash: string, finding: string) {
  if (!hashPattern.test(reportHash) || !findingPattern.test(finding)) fail('unavailable')
  const bytes = sealedBytes(root, 'report.json')
  if (digest(bytes) !== reportHash) fail('altered')
  const report = decode(bytes)
  if (!isRecord(report) || !Array.isArray(report.findings)) fail('unavailable')
  const entry: unknown = report.findings.find(
    (item: unknown) => isRecord(item) && item.id === finding,
  )
  if (!isRecord(entry)) fail('unavailable')
  return { entry, runs: report.runs, report }
}

/** Compare a cited run's plan and result bytes with the digests sealed in the report. */
function verifyRun(root: string, runs: Map<string, Record<string, unknown>>, id: unknown) {
  if (typeof id !== 'string' || !runPattern.test(id)) fail('unavailable')
  const run = runs.get(id)
  if (!run) fail('unavailable')
  const { planHash, resultHash } = run
  if (
    typeof planHash !== 'string' ||
    typeof resultHash !== 'string' ||
    !hashPattern.test(planHash) ||
    !hashPattern.test(resultHash)
  )
    fail('unavailable')
  if (
    digest(sealedBytes(root, id, 'plan.json')) !== planHash ||
    digest(sealedBytes(root, id, 'result.json')) !== resultHash
  )
    fail('altered')
}

function latestReview(root: string, finding: string) {
  const history = decode(sealedBytes(root, 'reviews.json'))
  if (
    !Array.isArray(history) ||
    !history.every(
      (row): row is Record<string, unknown> & { finding: string } =>
        isRecord(row) && typeof row.finding === 'string',
    )
  )
    fail('unavailable')
  const view = assessReviewContinuity(history, readReviewCheckpoint(root))
  const status = findingContinuity(view, finding)
  if (status === 'altered' || status === 'superseded') fail(status)
  if (status === 'pending' || status === 'unverifiable') fail('unavailable')
  return latestAcceptedReview(view, finding)
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']'
  if (isRecord(value))
    return (
      '{' +
      Object.keys(value)
        .sort()
        .map((key) => JSON.stringify(key) + ':' + canonical(value[key]))
        .join(',') +
      '}'
    )
  return JSON.stringify(value) ?? 'null'
}

/** Digest every field of a review record, independent of key order, without retaining its text. */
function reviewFingerprint(record: Record<string, unknown>): string {
  return digest('qa-library-review-v1\n' + canonical(record))
}

function indexRuns(rows: unknown) {
  const runs = new Map<string, Record<string, unknown>>()
  if (Array.isArray(rows))
    for (const row of rows) {
      if (!isRecord(row) || typeof row.id !== 'string' || runs.has(row.id)) fail('unavailable')
      runs.set(row.id, row)
    }
  return runs
}

function verifyReferences(root: string, entry: Record<string, unknown>, rows: unknown) {
  const runs = indexRuns(rows)
  const replay = typeof entry.replay === 'string' ? runs.get(entry.replay) : undefined
  if (replay?.replayOf !== undefined && replay.replayOf !== entry.run) fail('altered')
  const cited = [entry.steps, entry.observed, entry.source].join(' ').match(/\bE\d+\b/g) ?? []
  const references = new Set([entry.run, entry.replay, ...cited.filter((id) => runs.has(id))])
  for (const id of references) if (id !== undefined) verifyRun(root, runs, id)
}

/**
 * Recheck references of a finding from an already authenticated report.
 * Legacy declarations without cited executions retain their original scope.
 */
export function intactReferences(origin: string, entry: unknown, runs: unknown) {
  if (!isRecord(entry)) return false
  if (entry.run === undefined && entry.replay === undefined && !Array.isArray(runs)) return true
  try {
    verifyReferences(originRoot(origin), entry, runs)
    return true
  } catch {
    return false
  }
}

/** Verify the sealed finding, its run and replay, and return the latest confirming review. */
function confirmedReview(
  origin: string,
  finding: string,
  reportHash: string,
  host?: ReviewEvidenceHost,
) {
  const root = originRoot(origin)
  const { entry, runs, report } = sealedFinding(root, reportHash, finding)
  verifyReferences(root, entry, runs)
  const latest = latestReview(root, finding)
  if (
    latest?.verdict !== 'confirmed' ||
    latest.reportHash !== reportHash ||
    typeof latest.at !== 'string'
  )
    fail('revoked')
  if (!currentReview(host, report, latest)) fail('unavailable')
  return { at: latest.at, fingerprint: reviewFingerprint(latest) }
}

function classify(error: unknown): Fault {
  return error instanceof EvidenceFault ? error.status : 'unavailable'
}

/** Classify a stored claim against its sealed originals and the full current review. */
export function verifyEvidence(
  origin: string,
  claim: EvidenceClaim,
  host?: ReviewEvidenceHost,
): EvidenceStatus {
  try {
    const review = confirmedReview(origin, claim.finding, claim.reportHash, host)
    if (review.at !== claim.reviewedAt) return 'superseded'
    if (claim.reviewFingerprint === undefined) return 'unproven'
    return review.fingerprint === claim.reviewFingerprint ? 'current' : 'altered'
  } catch (error) {
    return classify(error)
  }
}

/** Prove a confirmation before storage and return the review fingerprint to persist with it. */
export function attestEvidence(
  origin: string,
  claim: Omit<EvidenceClaim, 'reviewFingerprint'>,
  host?: ReviewEvidenceHost,
): { status: 'current'; fingerprint: string } | { status: Fault } {
  try {
    const review = confirmedReview(origin, claim.finding, claim.reportHash, host)
    if (review.at !== claim.reviewedAt) return { status: 'superseded' }
    return { status: 'current', fingerprint: review.fingerprint }
  } catch (error) {
    return { status: classify(error) }
  }
}
