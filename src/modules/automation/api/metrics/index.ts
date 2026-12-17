import { readSamples } from './input.js'
import { contaminated, linkReasons } from './links.js'
import { evaluateRate } from './rates.js'
import { METRIC_RULES } from './rules.js'
import { critical } from './sample.js'
import { deliveryReasons, documentationReasons, evaluateRubric, evaluateTime } from './special.js'
import type { MetricInput, MetricRule, Row, Sample, Verdict } from './types.js'

function verdict(violations: string[], pending: string[]): Verdict {
  if (violations.length) return 'failed'
  return pending.length ? 'pending' : 'passed'
}

function selectRows(metric: MetricInput | undefined, derived: boolean) {
  const observations = new Map(
    metric?.observations.map((observation) => [observation.id, observation]),
  )
  const rows = (metric?.opportunities ?? [])
    .map((opportunity) => ({ opportunity, observation: observations.get(opportunity.id) }))
    .filter((row) => !derived || critical(row))
  return {
    active: rows.filter(({ opportunity }) => !opportunity.exclusion),
    excluded: rows.flatMap(({ opportunity }) =>
      opportunity.exclusion ? [{ id: opportunity.id, ...opportunity.exclusion }] : [],
    ),
  }
}

function standard(id: string, rule: MetricRule, rows: Row[]) {
  const main = rows.filter(({ opportunity }) => opportunity.population === 'main')
  const populations = [
    evaluateRate(id, main, rule, { minimums: rule.minimums, name: 'main', method: rule.method }),
    ...(rule.populations ?? []).map(({ name, minimums, method }) =>
      evaluateRate(
        id,
        rows.filter(({ opportunity }) => opportunity.population === name),
        rule,
        { minimums, name, method: method ?? rule.method },
      ),
    ),
  ]
  return {
    populations,
    pending: [
      ...(id === 'B09' ? deliveryReasons(main) : []),
      ...(id === 'F03' ? documentationReasons(rows) : []),
      ...populations.flatMap((result) => result.pending),
    ],
    violations: populations.flatMap((result) => result.violations),
  }
}

function evaluateMetric(id: string, rule: MetricRule, metrics: Map<string, MetricInput>) {
  const source = metrics.get(rule.parent ?? id)
  const { active, excluded } = selectRows(source, rule.parent !== undefined)
  let details
  if (rule.method === 'rubric') details = evaluateRubric(active)
  else if (rule.method === 'time') details = evaluateTime(active, rule.minimums.total, rule.target)
  else details = standard(id, rule, active)
  const pending = [...details.pending, ...linkReasons(id, metrics)]
  if (!source) pending.unshift('metric-not-submitted')
  return {
    id,
    target: rule.target,
    method: rule.method,
    status: verdict(details.violations, pending),
    ...details,
    pending,
    excluded,
    observed: active.filter(({ observation }) => observation !== undefined).length,
    eligible: active.length,
  }
}

function evaluateSample(sample: Sample, reused: boolean) {
  const { metrics, ...identity } = sample
  const byId = new Map(metrics.map((item) => [item.id, item]))
  const results = Object.entries(METRIC_RULES).map(([id, rule]) => evaluateMetric(id, rule, byId))
  const failed = results.filter((result) => result.status === 'failed').map(({ id }) => id)
  const pending = results.filter((result) => result.status === 'pending').map(({ id }) => id)
  if (reused) pending.push('reserve-reuses-development-cases')
  return { ...identity, status: verdict(failed, pending), failed, pending, metrics: results }
}

/**
 * Assess the fixed API quality protocol using independently adjudicated observations.
 * Reject malformed ledgers, never pool samples or promote a product or a QA workflow.
 */
export function assessMetrics(input: unknown) {
  const samples = readSamples(input)
  const reused = contaminated(samples)
  return {
    schemaVersion: 1,
    samples: samples.map((sample) => evaluateSample(sample, reused.has(sample))),
  }
}
