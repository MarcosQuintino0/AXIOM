import { existsSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

import type { EngineeringSnapshot, Measurement, Series, SkillDetail } from './types.js'
import { checked, closed, count, loadData, textValue } from './validation.js'

const date = { type: 'string', pattern: '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' }
const source = { type: 'string', pattern: '^(docs|evals/results)/[a-z0-9_/-]+[.]md$' }
const measurement = closed(
  {
    round: { ...count, minimum: 1 },
    cohort: { type: 'string', pattern: '^[0-9a-f]{64}$' },
    skill: textValue,
    metric: textValue,
    kind: { enum: ['contract', 'behavior', 'outcome'] },
    date,
    version: textValue,
    protocol: textValue,
    model: textValue,
    passed: count,
    total: { ...count, minimum: 1 },
    source,
    note: textValue,
  },
  ['round', 'cohort'],
)
const engineering = closed({
  date,
  version: textValue,
  source: {
    type: 'string',
    pattern: '^https://github[.]com/MarcosQuintino0/(?:AXIOM|QA-inteligence)/pull/[1-9][0-9]*$',
  },
  tests: count,
  unsafe: count,
  complexity: count,
  depth: count,
  longFunctions: count,
  longFiles: count,
})

function validateDate(value: string) {
  const stamp = new Date(value + 'T00:00:00Z')
  if (!Number.isFinite(stamp.getTime()) || stamp.toISOString().slice(0, 10) !== value) {
    throw new Error('Invalid calendar date: ' + value)
  }
}

/** Parse a reviewed ledger, verifying denominators, skill identities and local evidence paths. */
export function parseLedger(root: string, data: unknown, names: Set<string>): Measurement[] {
  const entries = checked<Measurement[]>(
    data,
    { type: 'array', items: measurement, minItems: 1 },
    'Measurement ledger',
  )
  for (const entry of entries) {
    validateDate(entry.date)
    if (entry.passed > entry.total) throw new Error('More successes than trials for ' + entry.skill)
    if (!names.has(entry.skill)) throw new Error('Unregistered skill: ' + entry.skill)
    const file = join(root, entry.source)
    if (!existsSync(file) || !statSync(file).isFile())
      throw new Error('Missing evidence: ' + entry.source)
  }
  return entries
}

function groupKey(point: Measurement) {
  return JSON.stringify([
    point.skill,
    point.kind,
    point.metric,
    point.protocol,
    point.model,
    point.total,
    point.cohort,
    point.round !== undefined,
  ])
}

function series(points: Measurement[]): Series {
  points.sort((left, right) =>
    left.round !== undefined && right.round !== undefined
      ? left.round - right.round
      : left.date.localeCompare(right.date),
  )
  for (const [index, point] of points.entries()) {
    const prior = points[index - 1]
    if (!prior || point.round === undefined) continue
    if (point.round === prior.round) throw new Error('Duplicate round for ' + point.skill)
    if (point.date < prior.date) throw new Error('Round dates go backwards for ' + point.skill)
  }
  const first = points.at(0)
  const last = points.at(-1)
  if (!first || !last) throw new Error('Missing measurements')
  const { metric, kind, protocol, model } = first
  const delta = points.length < 2 ? null : (100 * (last.passed - first.passed)) / first.total
  return { metric, kind, protocol, model, points, delta }
}

// A batch containing alternatives on more than one date cannot form one chronological line.
function splitAlternatives(points: Measurement[]): Series[] {
  const dates = new Set(points.map((point) => point.date))
  if (points[0]?.round !== undefined || dates.size === 1 || dates.size === points.length)
    return [series(points)]
  const alternatives = Map.groupBy(points, (point) => point.version)
  return Array.from(alternatives, ([variant, entries]) => ({ ...series(entries), variant }))
}

/** Separate cohorts, sample sizes and protocols before computing percentage-point changes. */
export function groupHistory(records: Measurement[]): Series[] {
  const groups = new Map<string, Measurement[]>()
  const seen = new Set<string>()
  for (const point of records) {
    const key = groupKey(point)
    if (point.round !== undefined && (!Number.isSafeInteger(point.round) || point.round < 1))
      throw new Error('Invalid round')
    const id = JSON.stringify([key, point.date, point.version, point.round])
    if (seen.has(id)) throw new Error('Duplicate measurement: ' + id)
    seen.add(id)
    const points = groups.get(key) ?? []
    points.push(point)
    groups.set(key, points)
  }
  return [...groups.values()].flatMap(splitAlternatives)
}

/** Load dated engineering snapshots separately from observations about skills. */
export function readEngineering(root: string): EngineeringSnapshot[] {
  const data = loadData(join(root, 'evals/observatory/engineering.json'))
  const entries = checked<EngineeringSnapshot[]>(
    data,
    { type: 'array', items: engineering },
    'Engineering history',
  )
  for (const entry of entries) validateDate(entry.date)
  if (new Set(entries.map((entry) => entry.version)).size !== entries.length)
    throw new Error('Duplicate engineering snapshot')
  return entries.sort((left, right) => left.date.localeCompare(right.date))
}

/** Only reviewed aggregate JSON belongs here. Raw session logs are never embedded into the page. */
export function loadMeasurements(root: string, catalog: SkillDetail[]): Measurement[] {
  const folder = join(root, 'evals/observatory/history')
  const names = new Set(catalog.map((skill) => skill.name))
  return readdirSync(folder)
    .filter((file) => file.endsWith('.json'))
    .sort()
    .flatMap((file) => parseLedger(root, loadData(join(folder, file)), names))
}
