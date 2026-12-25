import { types } from 'node:util'

import { isRecord, requireThat } from '../../src/core/shared/assertions.js'

const maxTotal = 1_000_000
const minRate = 0.001
const zAlpha = 1.959964
const zPower = 0.841621
const zUpper = 1.645
const inputKeys = ['pairs', 'minGain', 'effect', 'maxFamilies']
const pairKeys = ['both', 'onlyControl', 'onlyCandidate', 'neither']

interface PairCounts {
  both: number
  onlyControl: number
  onlyCandidate: number
  neither: number
}
interface AuditInput {
  pairs: PairCounts
  minGain: number
  effect: number
  maxFamilies: number
}
interface Estimates {
  n: number
  headroom: number
  discordance: number
  discordanceUpper: number
  requiredObserved: number | null
  requiredUpper: number | null
}

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function isRate(value: unknown): value is number {
  return typeof value === 'number' && value >= minRate && value <= 1
}

function hasOnlyKeys(value: unknown, allowed: string[]): value is Record<string, unknown> {
  if (types.isProxy(value) || !isRecord(value)) return false
  const prototype: unknown = Object.getPrototypeOf(value)
  if (prototype !== null && prototype !== Object.prototype) return false
  return Reflect.ownKeys(value).every((key) => {
    if (typeof key !== 'string' || !allowed.includes(key)) return false
    const field = Object.getOwnPropertyDescriptor(value, key)
    return field?.enumerable === true && 'value' in field
  })
}

function total({ both, onlyControl, onlyCandidate, neither }: PairCounts) {
  return both + onlyControl + onlyCandidate + neither
}

function parsePairs(value: unknown): PairCounts {
  requireThat(hasOnlyKeys(value, pairKeys), 'Invalid audit pairs')
  const { both, onlyControl, onlyCandidate, neither } = value
  requireThat(isCount(both) && isCount(onlyControl), 'Invalid audit pairs')
  requireThat(isCount(onlyCandidate) && isCount(neither), 'Invalid audit pairs')
  const pairs = { both, onlyControl, onlyCandidate, neither }
  const familyCount = total(pairs)
  requireThat(familyCount > 0 && familyCount <= maxTotal, 'Invalid audit total')
  return pairs
}

function parseAudit(input: unknown): AuditInput {
  requireThat(hasOnlyKeys(input, inputKeys), 'Invalid audit input')
  const { minGain = 0.05, effect = 0.1, maxFamilies = 240 } = input
  requireThat(isRate(minGain) && isRate(effect), 'Invalid audit rate')
  requireThat(minGain <= effect, 'Audit gain exceeds effect')
  requireThat(isCount(maxFamilies) && maxFamilies > 0, 'Invalid audit limit')
  return { pairs: parsePairs(input.pairs), minGain, effect, maxFamilies }
}

/** One-sided 95% Wilson bound, clamped so rounding cannot push it below the estimate or above 1. */
function wilsonUpper(rate: number, familyCount: number) {
  const z2 = zUpper ** 2
  const spread =
    zUpper * Math.sqrt((rate * (1 - rate)) / familyCount + z2 / (4 * familyCount * familyCount))
  const upper = (rate + z2 / (2 * familyCount) + spread) / (1 + z2 / familyCount)
  return Math.min(1, Math.max(rate, upper))
}

/** Paired sample size. A net effect larger than the discordance is impossible, so it has no size. */
function requiredFamilies(discordance: number, effect: number) {
  if (discordance < effect) return null
  const variance = discordance - effect * effect
  const root = zAlpha * Math.sqrt(discordance) + zPower * Math.sqrt(variance)
  return Math.ceil((root * root) / (effect * effect))
}

/** Add integers first and divide once, so 1/20 is the same double as the literal 0.05. */
function estimate({ pairs, effect }: AuditInput): Estimates {
  const familyCount = total(pairs)
  const discordance = (pairs.onlyControl + pairs.onlyCandidate) / familyCount
  const discordanceUpper = wilsonUpper(discordance, familyCount)
  return {
    n: familyCount,
    headroom: (pairs.onlyCandidate + pairs.neither) / familyCount,
    discordance,
    discordanceUpper,
    requiredObserved: requiredFamilies(discordance, effect),
    requiredUpper: requiredFamilies(discordanceUpper, effect),
  }
}

function exceeds(required: number | null, limit: number) {
  return required !== null && required > limit
}

function findVetoes(input: AuditInput, found: Estimates) {
  const { pairs, minGain, effect, maxFamilies } = input
  const checks: [string, boolean][] = [
    ['HEADROOM_BELOW_GAIN', found.headroom < minGain],
    ['HEADROOM_BELOW_EFFECT', found.headroom < effect],
    ['ZERO_DISCORDANCE', found.discordance === 0],
    ['DISCORDANCE_BELOW_EFFECT', found.discordance < effect],
    ['DISCORDANCE_UPPER_BELOW_EFFECT', found.discordanceUpper < effect],
    ['SAMPLE_ABOVE_LIMIT', exceeds(found.requiredObserved, maxFamilies)],
    ['UPPER_SAMPLE_ABOVE_LIMIT', exceeds(found.requiredUpper, maxFamilies)],
    ['NO_SUCCESS', pairs.neither === found.n],
  ]
  return checks.filter(([, failed]) => failed).map(([code]) => code)
}

/**
 * Check whether a paired pilot leaves room to detect a gain with a feasible sample.
 * The effect and minimum gain are hypotheses about a future study. Headroom describes this pilot
 * only. The absence of vetoes proves neither gain nor equivalence.
 */
export function auditPilot(input: unknown) {
  const audit = parseAudit(input)
  const found = estimate(audit)
  return {
    protocol: 'knowledge-audit/1',
    n: found.n,
    pairs: audit.pairs,
    headroom: found.headroom,
    discordance: found.discordance,
    discordanceUpper: found.discordanceUpper,
    requiredObserved: found.requiredObserved,
    requiredUpper: found.requiredUpper,
    vetoes: findVetoes(audit, found),
    warnings: exceeds(found.requiredUpper, audit.maxFamilies) ? ['UPPER_SAMPLE_ABOVE_LIMIT'] : [],
  }
}
