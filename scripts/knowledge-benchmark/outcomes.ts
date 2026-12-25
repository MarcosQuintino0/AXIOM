import { types } from 'node:util'

import { isRecord, requireThat } from '../../src/core/shared/assertions.js'
import { checkedBatch } from './seal.js'

const targets = ['correct', 'defect', 'missing', 'conflict'] as const
const inputKeys = ['batch', 'digest', 'judgments']
const judgmentKeys = [
  'attempt',
  'delivery',
  'target',
  'decision',
  'action',
  'initial',
  'final',
  'cited',
  'reason',
]

type Target = (typeof targets)[number]
type Stage = 'delivery' | 'action' | 'retrieval' | 'decision' | 'citation' | 'reason'

type Batch = ReturnType<typeof checkedBatch>
type Receipt = Batch['receipts'][number]

interface Judgment {
  attempt: string
  delivery: string
  target: Target
  decision: Target | 'none'
  action: boolean
  initial: boolean
  final: boolean
  cited: boolean
  reason: boolean
}
interface Pair {
  control: Judgment
  candidate: Judgment
}

function isTarget(value: unknown): value is Target {
  return targets.some((target) => target === value)
}

/** Only these targets have evidence to retrieve. The others are about its absence or conflict. */
function isDecidable(target: Target) {
  return target === 'correct' || target === 'defect'
}

/** Inspect descriptors, so a getter or a hole is refused without running any code. */
function hasPlainData(source: object, keys: string[]) {
  return keys.every((key) => {
    const field = Object.getOwnPropertyDescriptor(source, key)
    return field?.enumerable === true && 'value' in field
  })
}

function hasExactFields(value: unknown, keys: string[]): value is Record<string, unknown> {
  if (types.isProxy(value) || !isRecord(value)) return false
  return Reflect.ownKeys(value).length === keys.length && hasPlainData(value, keys)
}

/** Copy by index, because the list could carry its own iterator or methods. */
function readJudgments(value: unknown, length: number): unknown[] {
  const message = 'Invalid outcomes judgments'
  requireThat(!types.isProxy(value) && Array.isArray(value), message)
  requireThat(value.length === length && Reflect.ownKeys(value).length === length + 1, message)
  const indexes = Array.from({ length }, (_, index) => String(index))
  requireThat(hasPlainData(value, indexes), message)
  return Array.from({ length }, (_, index): unknown => value[index])
}

function parseJudgment(value: unknown): Judgment {
  const message = 'Invalid outcomes judgment'
  requireThat(hasExactFields(value, judgmentKeys), message)
  const { attempt, delivery, target, decision, action, initial, final, cited, reason } = value
  requireThat(typeof attempt === 'string' && typeof delivery === 'string', message)
  requireThat(isTarget(target), message)
  requireThat(decision === 'none' || isTarget(decision), message)
  requireThat(typeof action === 'boolean' && typeof initial === 'boolean', message)
  requireThat(typeof final === 'boolean' && typeof cited === 'boolean', message)
  requireThat(typeof reason === 'boolean', message)
  return { attempt, delivery, target, decision, action, initial, final, cited, reason }
}

function checkJudgment(judgment: Judgment, receipt: Receipt | undefined) {
  const { delivery, target, decision, initial, final, cited, reason } = judgment
  requireThat(receipt && receipt.delivery === delivery, 'Mismatched outcomes delivery')
  const failed = receipt.status === 'failed'
  requireThat(failed === (decision === 'none'), 'Mismatched outcomes status')
  requireThat(!failed || (!cited && !reason), 'Invalid outcomes failure')
  requireThat(final || !initial, 'Invalid outcomes evidence')
  requireThat(isDecidable(target) || !final, 'Invalid outcomes evidence')
}

/** Equal sizes and unique known attempts leave no way to omit a failed attempt. */
function matchJudgments(judgments: Judgment[], receipts: Receipt[]) {
  const index = new Map(judgments.map((judgment) => [judgment.attempt, judgment]))
  requireThat(index.size === receipts.length, 'Repeated outcomes judgment')
  const receiptIndex = new Map(receipts.map((receipt) => [receipt.attempt, receipt]))
  for (const judgment of judgments) checkJudgment(judgment, receiptIndex.get(judgment.attempt))
  return index
}

function pairJudgments(assignments: Batch['assignments'], judgments: Map<string, Judgment>) {
  const candidates = new Map(
    assignments
      .filter(({ side }) => side === 'candidate')
      .map(({ pair, attempt }) => [pair, judgments.get(attempt)]),
  )
  return assignments
    .filter(({ side }) => side === 'control')
    .map(({ pair, attempt }): Pair => {
      const control = judgments.get(attempt)
      const candidate = candidates.get(pair)
      requireThat(control && candidate, 'Incomplete outcomes pair')
      requireThat(control.target === candidate.target, 'Mismatched outcomes target')
      return { control, candidate }
    })
}

function parseOutcomes(input: unknown): Pair[] {
  requireThat(hasExactFields(input, inputKeys), 'Invalid outcomes input')
  const { batch, digest } = input
  const { assignments, receipts, seal } = checkedBatch(batch)
  requireThat(digest === seal.digest, 'Mismatched outcomes digest')
  const judgments = readJudgments(input.judgments, seal.sessions).map(parseJudgment)
  return pairJudgments(assignments, matchJudgments(judgments, receipts))
}

/** Return the first unmet requirement, so each attempt is either proved or counted once. */
function findFailure(judgment: Judgment): Stage | undefined {
  const { target, decision, action, final, cited, reason } = judgment
  const checks: [Stage, boolean][] = [
    ['delivery', decision !== 'none'],
    ['action', action],
    ['retrieval', final || !isDecidable(target)],
    ['decision', decision === target],
    ['citation', cited],
    ['reason', reason],
  ]
  return checks.find(([, passed]) => !passed)?.[0]
}

function isProved(judgment: Judgment) {
  return findFailure(judgment) === undefined
}

function isTruePositive(judgment: Judgment) {
  return judgment.target === 'defect' && isProved(judgment)
}

/** A wrong accusation counts even without the action or the evidence. */
function isFalseAlarm({ target, decision }: Judgment) {
  return decision === 'defect' && target !== 'defect'
}

function summarizeSide(judgments: Judgment[]) {
  const count = (matches: (judgment: Judgment) => boolean) => judgments.filter(matches).length
  const countFailure = (stage: Stage) => count((judgment) => findFailure(judgment) === stage)
  return {
    initial: count(({ initial }) => initial),
    final: count(({ final }) => final),
    actions: count(({ action }) => action),
    failed: count(({ decision }) => decision === 'none'),
    proved: count(isProved),
    truePositives: count(isTruePositive),
    falseAlarms: count(isFalseAlarm),
    failures: {
      delivery: countFailure('delivery'),
      action: countFailure('action'),
      retrieval: countFailure('retrieval'),
      decision: countFailure('decision'),
      citation: countFailure('citation'),
      reason: countFailure('reason'),
    },
  }
}

/** Compare each pair before adding, so a gain in one pair cannot hide a loss in another. */
function comparePairs(pairs: Pair[], matches: (judgment: Judgment) => boolean) {
  const count = (inControl: boolean, inCandidate: boolean) =>
    pairs.filter(
      ({ control, candidate }) =>
        matches(control) === inControl && matches(candidate) === inCandidate,
    ).length
  return {
    both: count(true, true),
    onlyControl: count(true, false),
    onlyCandidate: count(false, true),
    neither: count(false, false),
  }
}

/**
 * Add up independent judgments of a sealed paired batch, with every failed attempt included.
 * Only proved defects count as true positives. The signals ask for a review of the pairs. Their
 * absence proves neither gain nor equivalence and does not approve the candidate.
 */
export function summarizeOutcomes(input: unknown) {
  const pairs = parseOutcomes(input)
  const control = summarizeSide(pairs.map((pair) => pair.control))
  const candidate = summarizeSide(pairs.map((pair) => pair.candidate))
  const defects = comparePairs(pairs, isTruePositive)
  const newFalseAlarms = comparePairs(pairs, isFalseAlarm).onlyCandidate
  const checks: [string, number][] = [
    ['LOST_DEFECT', defects.onlyControl],
    ['NEW_FALSE_ALARM', newFalseAlarms],
    ['INCOMPLETE_DELIVERY', control.failed + candidate.failed],
  ]
  return {
    protocol: 'knowledge-outcomes/1',
    n: pairs.length,
    decidable: pairs.filter((pair) => isDecidable(pair.control.target)).length,
    defects: pairs.filter((pair) => pair.control.target === 'defect').length,
    control,
    candidate,
    pairs: comparePairs(pairs, isProved),
    lostDefects: defects.onlyControl,
    gainedDefects: defects.onlyCandidate,
    newFalseAlarms,
    signals: checks.filter(([, count]) => count > 0).map(([code]) => code),
  }
}
