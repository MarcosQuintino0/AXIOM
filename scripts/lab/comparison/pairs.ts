import { checks, type Dimension, groups, success } from './metrics.js'
import {
  identity,
  type IndexedBatch,
  type LabBatch,
  type LabTarget,
  sameDefinition,
} from './sample.js'

/** Explain a mismatch before calculating any net change. */
export function mismatch(
  baseline: LabBatch,
  candidate: LabBatch,
  left: IndexedBatch,
  right: IndexedBatch,
) {
  if (left.issues.length || right.issues.length) return 'Incomplete or ambiguous sample'
  for (const field of ['stage', 'model', 'protocol', 'sample'] as const) {
    if (baseline[field] !== candidate[field]) return 'Incompatible ' + field
  }
  if (left.plan.size !== right.plan.size) return 'Different planned sample sizes'
  for (const [key, item] of left.plan) {
    const other = right.plan.get(key)
    if (!other || !sameDefinition(item, other)) return 'Incompatible target ' + key
  }
  return null
}

function pair(target: LabTarget, left: IndexedBatch, right: IndexedBatch) {
  const key = identity(target)
  const before = left.observations.get(key)
  const after = right.observations.get(key)
  if (!before || !after) throw new Error('Missing matched observation ' + key)
  return {
    ...target,
    before: success(before),
    after: success(after),
    regressedChecks: checks.filter((check) => before[check] && !after[check]),
    recoveredChecks: checks.filter((check) => !before[check] && after[check]),
  }
}
type Pair = ReturnType<typeof pair>

function balance(pairs: Pair[]) {
  const gains = pairs.filter((entry) => !entry.before && entry.after)
  const losses = pairs.filter((entry) => entry.before && !entry.after)
  const criticalLosses = pairs.filter((entry) => entry.critical && entry.regressedChecks.length > 0)
  const changePp = (100 * (gains.length - losses.length)) / pairs.length
  return { gains, losses, criticalLosses, changePp }
}

function changes(pairs: Pair[], dimension: Dimension) {
  return groups(pairs, dimension).map(({ items, ...group }) => {
    const { gains, losses, criticalLosses, changePp } = balance(items)
    return {
      ...group,
      total: items.length,
      before: items.filter((item) => item.before).length,
      after: items.filter((item) => item.after).length,
      gains: gains.length,
      losses: losses.length,
      criticalLosses: criticalLosses.length,
      changePp,
    }
  })
}

function verdict(critical: number, delta: number) {
  if (critical) return { decision: 'regression', reason: 'Critical check regressed' } as const
  if (delta < 0) return { decision: 'regression', reason: 'More losses than gains' } as const
  if (delta > 0) return { decision: 'gain', reason: 'More gains than losses' } as const
  return { decision: 'unchanged', reason: 'No net change in successful observations' } as const
}

/** Classify every pair, including unchanged controls and failures, before aggregating. */
export function compareMatched(left: IndexedBatch, right: IndexedBatch) {
  const pairs = Array.from(left.plan.values(), (item) => pair(item, left, right))
  if (!pairs.length) throw new Error('Cannot compare empty samples')
  const result = balance(pairs)
  return {
    ...result,
    ...verdict(result.criticalLosses.length, result.changePp),
    maintained: pairs.filter((entry) => entry.before && entry.after),
    persistentFailures: pairs.filter((entry) => !entry.before && !entry.after),
    bySkill: changes(pairs, 'skill'),
    byCapability: changes(pairs, 'capability'),
    byKind: changes(pairs, 'kind'),
  }
}
