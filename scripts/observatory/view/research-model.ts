import type { Measurement, Observatory, Series } from '../types.js'
import { day, escapeHtml, numberLabel } from './format.js'
import { availableSeries, routing } from './trend.js'

const repository = 'https://github.com/MarcosQuintino0/QA-inteligence'
const publicPath = /^(?:docs|evals\/(?:results|experiments|baselines))\/[a-zA-Z0-9_/-]+\.md$/u

/** Link only tracked evidence paths at the report revision and known repository PRs. */
export function evidence(source: string, revision: string, label = source): string {
  const ref = /^[0-9a-f]{7,40}$/u.test(revision) ? revision : 'develop'
  const pr = /^https:\/\/github\.com\/MarcosQuintino0\/QA-inteligence\/pull\/[1-9][0-9]*$/u
  const href = pr.test(source)
    ? source
    : publicPath.test(source)
      ? `${repository}/blob/${ref}/${source}`
      : ''
  return href ? `<a href="${href}">${escapeHtml(label)}</a>` : escapeHtml(label)
}

interface ObservedSeries {
  skill: string
  index: number
  series: Series
}

/** Preserve the series indexes used by the skill directory. */
export function observedSeries(data: Observatory): ObservedSeries[] {
  return data.skills.flatMap((skill) =>
    availableSeries(skill.series).map((series, index) => ({ skill: skill.name, index, series })),
  )
}

/** Use the same selection category as the skill detail. */
export function evidenceKind(series: Series) {
  if (routing(series)) return 'Seleção de skill'
  return { contract: 'Contrato', behavior: 'Comportamento', outcome: 'Resultado' }[series.kind]
}

/** A round conveys documented order even when dates repeat. */
export function observationLabel(point: Measurement): string {
  return `${day(point.date)}${point.round === undefined ? '' : ` · Rodada ${point.round}`}`
}

/** Show both the rate and the number of observed opportunities. */
export function observedScore(point: Measurement): string {
  return `${numberLabel((100 * point.passed) / point.total)}% <small>${numberLabel(point.passed)}/${numberLabel(point.total)}</small>`
}

/** Keep the underlying source and the original interpretation note available inline. */
export function observationEvidence(point: Measurement, revision: string): string {
  return `<div class="orb-research-observation"><div><span>${observationLabel(point)}</span>
    <code>${escapeHtml(point.version)}</code></div><b>${observedScore(point)}</b>
    <p>${escapeHtml(point.note)}</p>${evidence(point.source, revision, 'Abrir fonte')}</div>`
}

function identity(point: Measurement): string {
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

/** Compare only points the ledger can put on the same scale under its declared protocol. */
export function comparable(points: Measurement[]): boolean {
  const first = points.at(0)
  return Boolean(
    first && points.length > 1 && points.every((point) => identity(point) === identity(first)),
  )
}

/** Distinguish ordered observations from alternatives assessed on one date. */
export function sequence(points: Measurement[]): 'chronology' | 'alternatives' | 'unpaired' {
  if (!comparable(points)) return 'unpaired'
  const dates = new Set(points.map((point) => point.date))
  if (points[0]?.round !== undefined || dates.size === points.length) return 'chronology'
  return dates.size === 1 ? 'alternatives' : 'unpaired'
}

interface ObservedPair {
  observed: ObservedSeries
  baseline: Measurement
  measured: Measurement
}

function candidatePairs(observed: ObservedSeries): ObservedPair[] {
  const points = observed.series.points
  const kind = sequence(points)
  if (kind === 'unpaired') return []
  return points.flatMap((measured, index) => {
    const baseline = points[0]
    const previous = points[index - 1]
    const references =
      kind === 'alternatives' || previous === baseline ? [baseline] : [previous, baseline]
    return references.flatMap((reference) =>
      reference && reference !== measured && reference.version !== measured.version
        ? [{ observed, baseline: reference, measured }]
        : [],
    )
  })
}

function pairKey({ baseline, measured }: ObservedPair): string {
  return JSON.stringify([
    baseline.version,
    measured.version,
    measured.protocol,
    measured.model,
    measured.cohort,
    baseline.date,
    measured.date,
    baseline.round,
    measured.round,
  ])
}

/** Collect separate metric rows for each pair of versions, retaining the sample of every row. */
export function versionPairs(data: Observatory): ObservedPair[][] {
  return [...Map.groupBy(observedSeries(data).flatMap(candidatePairs), pairKey).values()].sort(
    (a, b) => {
      const left = a[0]?.measured
      const right = b[0]?.measured
      if (!left || !right) return 0
      return right.date.localeCompare(left.date) || (right.round ?? 0) - (left.round ?? 0)
    },
  )
}
