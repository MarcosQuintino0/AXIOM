import { forensicsReasons, mapCreditReasons, population } from './cohorts.js'
import { families, tag } from './sample.js'
import type { MetricInput, Opportunity, Sample } from './types.js'

interface Link {
  source: string
  key: string
  subset?: true
  sameRisk?: true
  sourceRequired?: true
}

const LINKS: Readonly<Record<string, readonly Link[]>> = {
  B04: [{ source: 'B02', key: 'family', sameRisk: true }],
  B06: [{ source: 'B02', key: 'family', sameRisk: true }],
  B09: [{ source: 'B02', key: 'system' }],
  B10: [{ source: 'B02', key: 'family' }],
  D02: [{ source: 'D01', key: 'pair' }],
  D06: [{ source: 'D01', key: 'pair', subset: true }],
  E05: [{ source: 'E04', key: 'revision', sourceRequired: true }],
}

function keys(metric: MetricInput, key: string) {
  return new Set(
    population(metric, 'main').flatMap((row) => {
      const identity = tag(row, key)
      return identity === undefined ? [] : [identity]
    }),
  )
}

/** Ensure related metrics use the same frozen cohort when both inputs are present. */
export function linkReasons(id: string, metrics: Map<string, MetricInput>) {
  const metric = metrics.get(id)
  if (!metric) return []
  if (id === 'F02') return mapCreditReasons(metric, metrics.get('F01'))
  if (['D03', 'D04', 'D05'].includes(id)) return forensicsReasons(id, metrics)
  return (LINKS[id] ?? []).flatMap((link) => {
    const source = metrics.get(link.source)
    if (!source) return link.sourceRequired ? ['cohort-not-submitted:' + link.source] : []
    const targets = keys(metric, link.key)
    const sources = keys(source, link.key)
    const mismatch =
      (!link.subset && targets.size !== sources.size) ||
      [...targets].some((name) => !sources.has(name))
    const failures = mismatch ? ['cohort-mismatch:' + link.source + ':main'] : []
    if (link.sameRisk && differingRisk(metric, source, link.key)) {
      failures.push('risk-mismatch:' + link.source)
    }
    return failures
  })
}

function differingRisk(metric: MetricInput, source: MetricInput, key: string) {
  const groups = families(
    source.opportunities.filter((row) => !row.exclusion),
    (row) => tag(row, key),
  )
  return metric.opportunities.some((row) => {
    if (row.exclusion) return false
    const peers = groups.get(tag(row, key) ?? '') ?? []
    const risk = tag(row, 'risk')
    return peers.some((peer) => tag(peer, 'risk') !== risk)
  })
}

function cases(rows: Opportunity[]) {
  return rows
    .filter((row) => !row.exclusion)
    .flatMap((row) => {
      const caseId = tag(row, 'case')
      const family = tag(row, 'family')
      const system = tag(row, 'system')
      return [
        ...(caseId ? [JSON.stringify(['case', caseId])] : []),
        ...(family ? [JSON.stringify(['family', system ?? '', family])] : []),
      ]
    })
}

/** Flag reuse of declared development cases in any purported blind reserve. */
export function contaminated(samples: Sample[]) {
  const development = new Set(
    samples
      .filter(({ tranche }) => tranche === 'development')
      .flatMap(({ metrics }) => metrics.flatMap(({ opportunities }) => cases(opportunities))),
  )
  return new Set(
    samples.filter(
      ({ tranche, metrics }) =>
        tranche === 'reserve' &&
        metrics.some(({ opportunities }) =>
          cases(opportunities).some((key) => development.has(key)),
        ),
    ),
  )
}
