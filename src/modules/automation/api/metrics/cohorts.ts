import { unique } from './read.js'
import { METRIC_RULES } from './rules.js'
import { tag } from './sample.js'
import type { MetricInput, Opportunity } from './types.js'

/** Select eligible opportunities in one independently reviewed population. */
export function population(metric: MetricInput, name: string) {
  return metric.opportunities.filter((row) => !row.exclusion && row.population === name)
}

function labelSet(entries: Opportunity[], key: string) {
  return new Set(
    entries.flatMap((row) => {
      const value = tag(row, key)
      return value === undefined ? [] : [value]
    }),
  )
}

function sameKeys(left: ReadonlySet<string>, right: ReadonlySet<string>) {
  return left.size === right.size && [...left].every((key) => right.has(key))
}

function disjoint(left: ReadonlySet<string>, right: ReadonlySet<string>, path: string) {
  const overlap = [...left].find((key) => right.has(key))
  if (overlap !== undefined)
    throw new Error(path + ' reuses a conclusive incident as ambiguous: ' + overlap)
}

/** Reconcile the conclusive and ambiguous Forensics decisions with their own cause audit. */
export function forensicsReasons(id: string, metrics: Map<string, MetricInput>) {
  const conclusive = metrics.get('D03')
  const ambiguous = metrics.get('D05')
  const clear = labelSet(conclusive ? population(conclusive, 'main') : [], 'incident')
  const uncertain = labelSet(ambiguous ? population(ambiguous, 'main') : [], 'incident')
  disjoint(clear, uncertain, 'D03/D05')
  const audit = metrics.get('D04')
  if (id !== 'D04' || !audit) return []
  const auditedClear = labelSet(population(audit, 'main'), 'incident')
  const auditedUncertain = labelSet(population(audit, 'ambiguous'), 'incident')
  disjoint(auditedClear, auditedUncertain, 'D04')
  return [
    ...incidentReasons(conclusive, clear, auditedClear, 'D03:main'),
    ...incidentReasons(ambiguous, uncertain, auditedUncertain, 'D05:ambiguous'),
  ]
}

function incidentReasons(
  source: MetricInput | undefined,
  expected: Set<string>,
  audited: Set<string>,
  scope: string,
) {
  if (!source) return ['cohort-not-submitted:' + scope]
  const entries = population(source, 'main')
  if (expected.size !== entries.length || !sameKeys(expected, audited)) {
    return ['cohort-mismatch:' + scope]
  }
  return fullyReviewed(source, entries) ? [] : ['unreviewed-exposure:' + scope]
}

function bindingDelivery(entries: Opportunity[]) {
  return entries.flatMap((row) => {
    const binding = tag(row, 'binding')
    const delivery = tag(row, 'delivery')
    return binding && delivery ? [JSON.stringify([binding, delivery])] : []
  })
}

function challengeIdentity(metric: MetricInput) {
  return new Set(
    population(metric, 'counterproof').flatMap((row) => {
      const challengeId = tag(row, 'challengeId')
      const challenge = tag(row, 'challenge')
      return challengeId && challenge ? [JSON.stringify([challengeId, challenge])] : []
    }),
  )
}

function fullyReviewed(metric: MetricInput, entries: Opportunity[]) {
  const reviewed = new Set(
    metric.observations.filter(({ status }) => status === 'evaluated').map(({ id }) => id),
  )
  return entries.every(({ id }) => reviewed.has(id))
}

function importReasons(imports: MetricInput, expectedKeys: string[]) {
  const rows = population(imports, 'main')
  const controls = population(imports, 'counterproof')
  const rule = METRIC_RULES.F01
  const minimumImports = rule?.minimums.total ?? 100
  const minimumControls =
    rule?.populations?.find(({ name }) => name === 'counterproof')?.minimums.total ?? 20
  const pending = []
  if (rows.length < minimumImports || controls.length < minimumControls)
    pending.push('incomplete-exposure:F01')
  if (expectedKeys.length !== rows.length) pending.push('missing-binding-delivery:F01')
  if (!fullyReviewed(imports, rows.concat(controls))) pending.push('unreviewed-exposure:F01')
  return pending
}

/** Reconcile one audit per decision and binding/delivery against the reviewed import ledger. */
export function mapCreditReasons(audit: MetricInput, imports: MetricInput | undefined) {
  const coverage = new Set(creditKeys(audit, 'main'))
  const approval = new Set(creditKeys(audit, 'approval'))
  if (!imports) return ['cohort-not-submitted:F01']
  const expectedKeys = bindingDelivery(population(imports, 'main'))
  const expected = new Set(expectedKeys)
  const reasons = importReasons(imports, expectedKeys)
  if (!sameKeys(coverage, expected)) reasons.push('cohort-mismatch:F01:coverage')
  if (!sameKeys(approval, expected)) reasons.push('cohort-mismatch:F01:approval')
  if (!sameKeys(challengeIdentity(audit), challengeIdentity(imports)))
    reasons.push('cohort-mismatch:F01:counterproof')
  return reasons
}

function creditKeys(audit: MetricInput, name: string) {
  const keys = bindingDelivery(population(audit, name))
  unique(keys, 'F02 ' + name + ' binding/delivery decisions')
  return keys
}
