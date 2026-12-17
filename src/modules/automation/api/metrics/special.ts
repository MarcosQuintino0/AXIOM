import { decision, fields } from './read.js'
import { families, sampleReasons, tag } from './sample.js'
import type { Minimums, Opportunity, Row, TimedPair } from './types.js'
import { minutesGain, readRubric, readTime } from './values.js'

const RUBRIC_TARGET = 95
const DIMENSION_TARGET = 80

function rubricFor(row: Row) {
  const result = row.observation
  if (result?.status === 'lost') return [0, 0, 0, 0, 0]
  if (result?.status !== 'evaluated') return null
  const path = 'B01/' + row.opportunity.id + '.value'
  const value = fields(result.value, path, ['dimensions', 'reviewDisagreement'])
  const disagreement = decision(value.reviewDisagreement, path + '.reviewDisagreement')
  const dimensions = readRubric(value.dimensions, path + '.dimensions')
  return disagreement && result.reviewers.length < 3 ? null : dimensions
}

function groupRubric(name: string, rows: Row[], placement: 'core' | 'project') {
  const ratings = rows.map(rubricFor)
  const reviewed = ratings.filter((rating) => rating !== null)
  const unknown = ratings.length - reviewed.length
  const dimensions = [0, 1, 2, 3, 4].map((index) => ({
    numerator: reviewed.reduce((sum, items) => sum + (items[index] ?? 0), 0),
    denominator: 4 * rows.length,
  }))
  const numerator = dimensions.reduce((sum, dimension) => sum + dimension.numerator, 0)
  const denominator = 20 * rows.length
  const minimums: Minimums =
    placement === 'project'
      ? {
          total: 3,
          repetitions: { key: 'family', distinct: 1, generations: ['1', '2', '3'] },
        }
      : { total: 1, dimensions: [{ key: 'unit', each: 1, unique: true }] }
  const pending = sampleReasons(rows, minimums, 'B01/' + name)
  const completeManifest = pending.length === 0
  if (unknown) pending.push('incomplete-rubric:' + name)
  const violations = dimensions.flatMap(({ numerator, denominator }, index) =>
    completeManifest && (numerator + 4 * unknown) * 100 < DIMENSION_TARGET * denominator
      ? ['rubric-dimension:' + name + ':' + (index + 1)]
      : [],
  )
  if (completeManifest && (numerator + 20 * unknown) * 100 < RUBRIC_TARGET * denominator) {
    violations.push('rubric-total:' + name)
  }
  const result = (hits: number, total: number) => (reviewed.length ? (100 * hits) / total : null)
  return {
    name,
    numerator,
    denominator,
    pending,
    violations,
    unknown,
    value: result(numerator, denominator),
    dimensions: dimensions.map((item) => ({
      ...item,
      value: result(item.numerator, item.denominator),
    })),
  }
}

/** Use the lowest project or core score, with separate floors for every dimension. */
export function evaluateRubric(rows: Row[]) {
  const projects = rows.filter(({ opportunity }) => tag(opportunity, 'kind') === 'project')
  const core = rows.filter(({ opportunity }) => tag(opportunity, 'kind') === 'core')
  const groups = [...families(projects, ({ opportunity }) => tag(opportunity, 'project'))].map(
    ([project, members]) => groupRubric('project:' + project, members, 'project'),
  )
  const pending = []
  if (core.length === 0) pending.push('missing-rubric-core')
  else groups.push(groupRubric('core', core, 'core'))
  if (projects.length === 0) pending.push('missing-rubric-project')
  if (projects.some(({ opportunity }) => tag(opportunity, 'project') === undefined))
    pending.push('missing-project-id')
  if (rows.length !== projects.length + core.length) pending.push('invalid-or-missing-package-kind')
  const minimumScore = Math.min(...groups.flatMap(({ value }) => (value === null ? [] : [value])))
  return {
    groups,
    value: Number.isFinite(minimumScore) ? minimumScore : null,
    pending: [...pending, ...reviewReasons(rows), ...groups.flatMap((group) => group.pending)],
    violations: groups.flatMap((group) => group.violations),
  }
}

function reviewReasons(rows: Row[]) {
  const reasons: string[] = []
  const doubleReviewed = rows.filter(({ observation }) => (observation?.reviewers.length ?? 0) >= 2)
  if (rows.length && doubleReviewed.length * 5 < rows.length)
    reasons.push('minimum-double-review:20%')
  for (const { opportunity, observation } of rows) {
    const risk = tag(opportunity, 'risk')
    if (risk !== 'normal' && risk !== 'critical')
      reasons.push('missing-package-risk:' + opportunity.id)
    if (risk === 'critical' && (observation?.reviewers.length ?? 0) < 2) {
      reasons.push('missing-critical-double-review:' + opportunity.id)
    }
  }
  return reasons
}

function median(values: number[]) {
  if (values.length === 0) return null
  const sorted = values.toSorted((left, right) => left - right)
  const middle = Math.floor(sorted.length / 2)
  const upper = sorted[middle] ?? 0
  return sorted.length % 2 ? upper : (sorted[middle - 1] ?? 0) / 2 + upper / 2
}

function timePair(opportunity: Opportunity, value: unknown) {
  const limit = opportunity.timeLimit
  if (limit === null) throw new Error('F05 requires a predeclared time limit')
  const pair = readTime(value, limit, 'F05/' + opportunity.id + '.value')
  const gain = minutesGain(pair, limit)
  if (!Number.isFinite(gain)) throw new Error('F05 time gain exceeds numeric range')
  return { ...pair, gain }
}

function completeBy(pairs: TimedPair[], name: 'currentCompleted' | 'newCompleted') {
  return pairs.filter((pair) => pair[name]).length
}

function alternating(rows: Row[]) {
  const order = rows.map(({ opportunity }) => tag(opportunity, 'order'))
  return order.every(
    (item, index) =>
      (item === 'current-first' || item === 'new-first') &&
      (index === 0 || item !== order[index - 1]),
  )
}

/** Compare paired human times without granting credit for an incomplete replacement task. */
export function evaluateTime(rows: Row[], minimum: number, target: number) {
  const pairs = rows.flatMap(({ opportunity, observation }) =>
    observation?.status === 'evaluated' ? [timePair(opportunity, observation.value)] : [],
  )
  const pending = rows.length < minimum ? ['minimum-exposure:' + minimum] : []
  if (!alternating(rows)) pending.push('pair-order-must-alternate')
  if (pairs.length !== rows.length) pending.push('incomplete-pairs')
  const value = median(pairs.map((pair) => pair.gain))
  const completedPairs = pairs.filter((pair) => pair.currentCompleted && pair.newCompleted)
  const currentCompleted = completeBy(pairs, 'currentCompleted')
  const newCompleted = completeBy(pairs, 'newCompleted')
  const violations: string[] = []
  if (pending.length === 0 && value !== null && value < target) violations.push('median-human-time')
  if (pending.length === 0 && newCompleted < currentCompleted) violations.push('lower-completion')
  return {
    value,
    medianCompleted: median(completedPairs.map((pair) => pair.gain)),
    currentCompleted,
    newCompleted,
    completedBoth: completedPairs.length,
    denominator: rows.length,
    measured: pairs.length,
    pending,
    violations,
  }
}

/** Require deliveries for every declared system and each of its three generations. */
export function deliveryReasons(rows: Row[]) {
  const grouped = families(rows, ({ opportunity }) => tag(opportunity, 'system'))
  const reasons: string[] = []
  if ([...grouped.values()].flat().length !== rows.length) reasons.push('missing-system')
  for (const [system, members] of grouped) {
    const generations = new Set(members.map(({ opportunity }) => tag(opportunity, 'generation')))
    if (['1', '2', '3'].some((generation) => !generations.has(generation))) {
      reasons.push('incomplete-delivery-generations:' + system)
    }
  }
  return reasons
}

/** Require confirmation of each project's advertised mandatory commands. */
export function documentationReasons(rows: Row[]) {
  const main = rows.filter(({ opportunity }) => opportunity.population === 'main')
  const commands = rows.filter(({ opportunity }) => opportunity.population === 'mandatory-command')
  const bySystem = families(commands, ({ opportunity }) => tag(opportunity, 'system'))
  return main.some(({ opportunity }) => !bySystem.has(tag(opportunity, 'system') ?? ''))
    ? ['missing-project-command-evidence']
    : []
}
