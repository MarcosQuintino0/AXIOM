import { lstatSync } from 'node:fs'
import { join } from 'node:path'

import { read } from '../core/persistence/json.js'
import { isRecord, requireThat as check } from '../core/shared/assertions.js'
import { digest } from '../core/shared/hash.js'

/**
 * Last-accepted review checkpoint, stored beside `reviews.json` in the run folder.
 *
 * The checkpoint detects a `reviews.json` replaced alone by an older or edited copy.
 * It holds counts, positions and SHA-256 digests only: no finding identifiers, reviewer
 * text or other recorded values. Limits:
 * - A coordinated rollback that restores `reviews.json` and this file from the same
 *   earlier snapshot is indistinguishable from that earlier state.
 * - Deleting the checkpoint makes the session look legacy (`unanchored`); the next
 *   append adopts the history found at that moment as its new baseline.
 * - Digests of short, guessable record values are not confidential.
 */
export const reviewCheckpointName = 'reviews.checkpoint.json'

/** Minimal shape of a recorded verdict. The whole decoded record is digested. */
export interface ReviewEntry {
  finding: string
}

/** Digest and zero-based history position of a finding's latest record. */
interface AnchoredFinding {
  digest: string
  index: number
}

/** Digest summary of a history prefix, keyed by `reviewFindingKey`. */
interface ReviewAnchor {
  count: number
  head: string
  findings: Record<string, AnchoredFinding>
}

/**
 * `accepted` is the last history known to be completely written. `pending` exists only
 * between announcing an append and confirming it, and is exactly one record ahead.
 */
export interface ReviewCheckpoint {
  schema: 1
  accepted: ReviewAnchor
  pending?: ReviewAnchor
}

/**
 * - `verified`: the history is exactly the accepted checkpoint.
 * - `pending`: an announced append was written but not yet confirmed; only the accepted
 *   prefix for other findings counts until the next append confirms it.
 * - `unanchored`: no checkpoint (legacy session or fresh run); the history is taken as is.
 * - `diverged`: the history is shorter, longer or different than the accepted checkpoint,
 *   for example after restoring an older `reviews.json`. Only unchanged findings count.
 * - `invalid`: the checkpoint is unreadable or malformed. Nothing counts.
 */
type ReviewContinuityStatus = 'verified' | 'pending' | 'unanchored' | 'diverged' | 'invalid'

/**
 * Per-finding outcome. Only `current` is proven; `unanchored` is legacy and unverifiable.
 * - `pending`: its newest record is written but unconfirmed; withhold both versions.
 * - `superseded`: the history lacks a later accepted verdict, as after a rollback.
 * - `altered`: the record at the accepted position changed, or was never accepted.
 * - `unverifiable`: the checkpoint is invalid.
 * - `unreviewed`: neither the history nor the checkpoint knows the finding.
 */
export type FindingContinuity =
  'current' | 'pending' | 'superseded' | 'altered' | 'unverifiable' | 'unanchored' | 'unreviewed'

/** Read-only view of a review history checked against its last accepted checkpoint. */
export interface ReviewContinuity<T extends ReviewEntry> {
  status: ReviewContinuityStatus
  /** Records consumers may use, in append order. Use `latestAcceptedReview` per finding. */
  accepted: T[]
  /** Outcome for each finding present in the history. */
  findings: ReadonlyMap<string, FindingContinuity>
  /** Number of checkpointed findings whose records are absent from the history. */
  missing: number
  /** Finding keys recorded in the accepted checkpoint. */
  anchored: ReadonlySet<string>
}

/** Two atomic checkpoint writes surrounding the `reviews.json` write. */
export interface ReviewAppendPlan {
  intent: ReviewCheckpoint
  accepted: ReviewCheckpoint
}

interface Digested<T extends ReviewEntry> {
  record: T
  digest: string
}

const hashPattern = /^[a-f0-9]{64}$/
const genesis = digest('qa-review-history:v1')

function byKey([left]: [string, unknown], [right]: [string, unknown]): number {
  if (left === right) return 0
  return left < right ? -1 : 1
}

/** Serialize with sorted keys so whitespace, key order and BOM changes keep the same digest. */
function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) =>
    isRecord(item) ? Object.fromEntries(Object.entries(item).sort(byKey)) : item,
  )
}

/** Digest a decoded review record independently of its JSON formatting. */
function reviewRecordDigest(record: unknown): string {
  return digest('qa-review-record:v1\n' + canonicalJson(record))
}

/** Key a finding in the checkpoint without storing its identifier. */
function reviewFindingKey(finding: string): string {
  return digest('qa-review-finding:v1\n' + finding)
}

function digested<T extends ReviewEntry>(history: readonly T[]): Digested<T>[] {
  return history.map((record) => ({ record, digest: reviewRecordDigest(record) }))
}

/** `heads[n]` is the chained digest of the first `n` records. */
function chainHeads(entries: readonly Digested<ReviewEntry>[]): string[] {
  const heads = [genesis]
  let head = genesis
  for (const entry of entries) {
    head = digest(head + '\n' + entry.digest)
    heads.push(head)
  }
  return heads
}

/** Latest record of each finding, by finding identifier. */
function latestByFinding(entries: readonly Digested<ReviewEntry>[]) {
  return new Map(
    entries.map((entry, index): [string, AnchoredFinding] => [
      entry.record.finding,
      { digest: entry.digest, index },
    ]),
  )
}

function anchorOf(entries: readonly Digested<ReviewEntry>[]): ReviewAnchor {
  const latest = [...latestByFinding(entries)]
  return {
    count: entries.length,
    head: chainHeads(entries).at(-1) ?? genesis,
    findings: Object.fromEntries(latest.map(([finding, at]) => [reviewFindingKey(finding), at])),
  }
}

function isDigest(value: unknown): value is string {
  return typeof value === 'string' && hashPattern.test(value)
}

function isIndex(value: unknown, below: number): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value < below
}

function isAnchoredFinding(value: unknown, count: number): value is AnchoredFinding {
  return isRecord(value) && isDigest(value.digest) && isIndex(value.index, count)
}

function isAnchor(value: unknown): value is ReviewAnchor {
  if (!isRecord(value) || !isIndex(value.count, Number.MAX_SAFE_INTEGER)) return false
  const count = value.count
  const findings = value.findings
  return (
    isDigest(value.head) &&
    isRecord(findings) &&
    Object.entries(findings).every(
      ([key, entry]) => isDigest(key) && isAnchoredFinding(entry, count),
    )
  )
}

/** Validate a decoded checkpoint. A pending anchor must be exactly one record ahead. */
function isReviewCheckpoint(value: unknown): value is ReviewCheckpoint {
  return (
    isRecord(value) &&
    value.schema === 1 &&
    isAnchor(value.accepted) &&
    (value.pending === undefined ||
      (isAnchor(value.pending) && value.pending.count === value.accepted.count + 1))
  )
}

function view<T extends ReviewEntry>(
  status: ReviewContinuityStatus,
  accepted: T[],
  findings: Map<string, FindingContinuity>,
  anchors: Partial<Pick<ReviewContinuity<T>, 'missing' | 'anchored'>> = {},
): ReviewContinuity<T> {
  return { status, accepted, findings, missing: 0, anchored: new Set(), ...anchors }
}

function uniform(history: readonly ReviewEntry[], state: FindingContinuity) {
  return new Map(history.map(({ finding }): [string, FindingContinuity] => [finding, state]))
}

function settled<T extends ReviewEntry>(
  entries: readonly Digested<T>[],
  accepted: ReviewAnchor,
): ReviewContinuity<T> {
  const records = entries.map((entry) => entry.record)
  const prefix = records.slice(0, accepted.count)
  const findings = uniform(prefix, 'current')
  for (const { finding } of records.slice(accepted.count)) findings.set(finding, 'pending')
  const status = records.length === accepted.count ? 'verified' : 'pending'
  const anchored = new Set(Object.keys(accepted.findings))
  const usable = prefix.filter(({ finding }) => findings.get(finding) === 'current')
  return view(status, usable, findings, { anchored })
}

/** Compare a finding's latest record in the history with the accepted one. */
function classify(found: AnchoredFinding, expected: AnchoredFinding | undefined) {
  if (expected && found.index < expected.index) return 'superseded'
  if (expected?.index === found.index && expected.digest === found.digest) return 'current'
  return 'altered'
}

function diverged<T extends ReviewEntry>(
  entries: readonly Digested<T>[],
  accepted: ReviewAnchor,
): ReviewContinuity<T> {
  const findings = new Map<string, FindingContinuity>()
  const latest = latestByFinding(entries)
  for (const [finding, found] of latest) {
    const key = reviewFindingKey(finding)
    const expected = Object.hasOwn(accepted.findings, key) ? accepted.findings[key] : undefined
    findings.set(finding, classify(found, expected))
  }
  const present = new Set([...findings.keys()].map(reviewFindingKey))
  const anchored = new Set(Object.keys(accepted.findings))
  const missing = [...anchored].filter((key) => !present.has(key)).length
  const records = entries
    .map((entry) => entry.record)
    .filter(
      ({ finding }, index) =>
        findings.get(finding) === 'current' && latest.get(finding)?.index === index,
    )
  return view('diverged', records, findings, { missing, anchored })
}

function extendsAccepted(heads: readonly string[], { accepted, pending }: ReviewCheckpoint) {
  const length = heads.length - 1
  if (heads[accepted.count] !== accepted.head) return false
  return (
    length === accepted.count ||
    (pending !== undefined && length === pending.count && heads.at(-1) === pending.head)
  )
}

/**
 * Compare a decoded review history with its checkpoint. Pure: performs no I/O.
 * Pass `undefined` when the checkpoint file is absent; any other non-checkpoint value
 * yields `invalid`.
 */
export function assessReviewContinuity<T extends ReviewEntry>(
  history: readonly T[],
  checkpoint: unknown,
): ReviewContinuity<T> {
  if (checkpoint === undefined)
    return view('unanchored', [...history], uniform(history, 'unanchored'))
  if (!isReviewCheckpoint(checkpoint)) return view('invalid', [], uniform(history, 'unverifiable'))
  const entries = digested(history)
  const { accepted } = checkpoint
  if (extendsAccepted(chainHeads(entries), checkpoint)) return settled(entries, accepted)
  return diverged(entries, accepted)
}

/** Classify one finding, including checkpointed findings whose records disappeared. */
export function findingContinuity<T extends ReviewEntry>(
  continuity: ReviewContinuity<T>,
  finding: string,
): FindingContinuity {
  const known = continuity.findings.get(finding)
  if (known) return known
  if (continuity.status === 'invalid') return 'unverifiable'
  return continuity.anchored.has(reviewFindingKey(finding)) ? 'superseded' : 'unreviewed'
}

/** Latest record of a finding that consumers may use, or `undefined` when none qualifies. */
export function latestAcceptedReview<T extends ReviewEntry>(
  continuity: ReviewContinuity<T>,
  finding: string,
): T | undefined {
  return continuity.accepted.findLast((record) => record.finding === finding)
}

/**
 * Read the checkpoint beside `reviews.json` without writing. Returns `undefined` when
 * absent and `null` when unreadable, which `assessReviewContinuity` reports as `invalid`.
 */
export function readReviewCheckpoint(dir: string): unknown {
  const file = join(dir, reviewCheckpointName)
  try {
    const info = lstatSync(file, { throwIfNoEntry: false })
    if (!info) return undefined
    if (!info.isFile() || info.size > 2 * 1024 * 1024) return null
    return read(file)
  } catch {
    return null
  }
}

/**
 * Plan an append. Rejects an invalid checkpoint and a missing or divergent history.
 * A legacy history is adopted as the baseline; a written but unconfirmed append is
 * confirmed. Write `intent`, then the new history, then `accepted`: a crash at any
 * point leaves a state that reads as `verified` or `pending` and the next append resumes.
 */
export function planReviewAppend(
  history: readonly ReviewEntry[],
  checkpoint: unknown,
  record: ReviewEntry,
): ReviewAppendPlan {
  const { status } = assessReviewContinuity(history, checkpoint)
  check(status !== 'invalid', 'Review checkpoint is invalid')
  check(status !== 'diverged', 'Review history differs from its last accepted checkpoint')
  const entries = digested([...history, record])
  const baseline = anchorOf(entries.slice(0, -1))
  const next = anchorOf(entries)
  return {
    intent: { schema: 1, accepted: baseline, pending: next },
    accepted: { schema: 1, accepted: next },
  }
}
