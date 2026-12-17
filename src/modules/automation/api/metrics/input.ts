import { amount, budget, choice, fields, label, list, record, unique } from './read.js'
import { METRIC_RULES } from './rules.js'
import type { MetricRule, Observation, Opportunity, Sample } from './types.js'

function readLabels(input: unknown, path: string) {
  if (input === undefined) return {}
  return Object.fromEntries(
    Object.entries(record(input, path)).map(([key, value]) => [
      key,
      label(value, path + '.' + key),
    ]),
  )
}

function readExclusion(input: unknown, path: string) {
  if (input === undefined) return null
  const value = fields(input, path, ['reason', 'evidence'])
  return {
    reason: label(value.reason, path + '.reason'),
    evidence: label(value.evidence, path + '.evidence'),
  }
}

function restrictedOption(input: unknown, expected: boolean, path: string) {
  if (expected && input === undefined) throw new Error(path + ' is required')
  if (!expected && input !== undefined) throw new Error(path + ' does not apply')
  return expected
}

function readTimeLimit(input: unknown, path: string) {
  const parsed = amount(input, path)
  if (parsed === 0) throw new Error(path + ' must be positive')
  return parsed
}

function readOpportunity(input: unknown, path: string, rule: MetricRule): Opportunity {
  const value = fields(input, path, [
    'id',
    'population',
    'labels',
    'exclusion',
    'limits',
    'timeLimit',
  ])
  const exclusion = readExclusion(value.exclusion, path + '.exclusion')
  const populations = ['main', ...(rule.populations ?? []).map((population) => population.name)]
  const hasBudget = restrictedOption(
    value.limits,
    !exclusion && rule.method === 'budget',
    path + '.limits',
  )
  const hasTime = restrictedOption(
    value.timeLimit,
    !exclusion && rule.method === 'time',
    path + '.timeLimit',
  )
  return {
    id: label(value.id, path + '.id'),
    population:
      value.population === undefined
        ? 'main'
        : choice(value.population, path + '.population', populations),
    labels: readLabels(value.labels, path + '.labels'),
    exclusion,
    limits: hasBudget ? budget(value.limits, path + '.limits') : null,
    timeLimit: hasTime ? readTimeLimit(value.timeLimit, path + '.timeLimit') : null,
  }
}

function readObservation(input: unknown, path: string): Observation {
  const value = fields(input, path, ['id', 'status', 'evidence', 'reviewers', 'value'])
  const status = choice(value.status, path + '.status', [
    'evaluated',
    'lost',
    'inconclusive',
    'refused',
  ])
  if ((status === 'evaluated') !== Object.hasOwn(value, 'value')) {
    throw new Error(path + '.value is required only for evaluated observations')
  }
  const reviewers = list(value.reviewers, path + '.reviewers').map((reviewer) =>
    label(reviewer, path + '.reviewers'),
  )
  unique(reviewers, path + '.reviewers')
  if (reviewers.length === 0) throw new Error(path + '.reviewers must contain a reviewer')
  return {
    id: label(value.id, path + '.id'),
    status,
    evidence: label(value.evidence, path + '.evidence'),
    reviewers,
    value: value.value,
  }
}

function reconcile(opportunities: Opportunity[], observations: Observation[], path: string) {
  unique(
    opportunities.map(({ id }) => id),
    path + '.opportunities',
  )
  unique(
    observations.map(({ id }) => id),
    path + '.observations',
  )
  const active = new Set(opportunities.filter(({ exclusion }) => !exclusion).map(({ id }) => id))
  for (const { id } of observations) {
    if (!active.has(id))
      throw new Error(path + '.observations contains an excluded or unplanned identity: ' + id)
  }
}

function readMetric(input: unknown, path: string) {
  const value = fields(input, path, ['id', 'opportunities', 'observations'])
  const id = label(value.id, path + '.id')
  const rule = Object.hasOwn(METRIC_RULES, id) ? METRIC_RULES[id] : undefined
  if (!rule || rule.parent) throw new Error(path + '.id must be a supported primary metric')
  const opportunities = list(value.opportunities, path + '.opportunities').map((entry, index) =>
    readOpportunity(entry, path + '.opportunities[' + index + ']', rule),
  )
  const observations = list(value.observations, path + '.observations').map((entry, index) =>
    readObservation(entry, path + '.observations[' + index + ']'),
  )
  reconcile(opportunities, observations, path)
  return { id, opportunities, observations }
}

function readSample(input: unknown, path: string): Sample {
  const value = fields(input, path, ['version', 'flow', 'tranche', 'track', 'manifest', 'metrics'])
  const metrics = list(value.metrics, path + '.metrics').map((entry, index) =>
    readMetric(entry, path + '.metrics[' + index + ']'),
  )
  unique(
    metrics.map(({ id }) => id),
    path + '.metrics',
  )
  return {
    version: label(value.version, path + '.version'),
    flow: label(value.flow, path + '.flow'),
    tranche: choice(value.tranche, path + '.tranche', ['reference', 'development', 'reserve']),
    track: choice(value.track, path + '.track', ['open', 'maintenance', 'guided']),
    manifest: label(value.manifest, path + '.manifest'),
    metrics,
  }
}

/** Parse the sample envelope and reconcile observations with frozen opportunity identities. */
export function readSamples(input: unknown) {
  const value = fields(input, 'metrics', ['schemaVersion', 'samples'])
  if (value.schemaVersion !== 1) throw new Error('metrics.schemaVersion must be 1')
  const samples = list(value.samples, 'metrics.samples').map((entry, index) =>
    readSample(entry, 'metrics.samples[' + index + ']'),
  )
  unique(
    samples.map(({ version, flow, tranche, track }) =>
      JSON.stringify([version, flow, tranche, track]),
    ),
    'metrics.samples',
  )
  if (samples.length === 0) throw new Error('metrics.samples must contain an explicit sample')
  return samples
}
