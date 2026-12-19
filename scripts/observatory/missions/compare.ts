import { attribute } from './attribution.js'
import { armCost, latestAttempts, provenSuccess } from './cost.js'
import type { Store } from './ledger.js'
import type {
  Attribution,
  ComponentPoint,
  MissionRecord,
  MissionReport,
  SeriesReport,
  Stage,
  VersionReport,
} from './types.js'
import { stages } from './types.js'

const stageActions: Record<Stage, string> = {
  interpretation: 'review-request-interpretation',
  planning: 'review-plan',
  execution: 'review-execution',
  observation: 'review-observation',
  report: 'review-report',
  'judge-material': 'review-judge-material',
  'judge-decision': 'review-judge-criteria',
}

function components(attributions: Attribution[]): ComponentPoint[] {
  return stages.map((stage) => {
    const hits = attributions.filter((item) => item.first === stage)
    return {
      stage,
      firstFailures: hits.length,
      uncertain: hits.filter((item) => item.uncertain.length > 0).length,
      denominator: attributions.length,
    }
  })
}

/** Recommend one next step, putting measurement gaps and regressions before stage tuning. */
export function recommend(version: Omit<VersionReport, 'action'>): string {
  if (version.cost.reason === 'incomplete') return 'complete-measurements'
  const worst = [...version.components].sort((a, b) => b.firstFailures - a.firstFailures)[0]
  if (version.regressions.length) return 'investigate-regression'
  const judgeOnly = Object.values(version.attributions).some(
    (item) =>
      item.first === worst?.stage &&
      item.uncertain.length === 1 &&
      item.uncertain.includes('judge-only-divergence'),
  )
  if (worst && judgeOnly) return stageActions[worst.stage]
  if (worst && worst.firstFailures > 0 && worst.uncertain === worst.firstFailures)
    return 'reduce-uncertainty'
  if (worst && worst.firstFailures > 0) return stageActions[worst.stage]
  return 'keep-monitoring'
}

function versionReport(records: MissionRecord[]): Omit<VersionReport, 'action'> {
  const latest = latestAttempts(records)
  const attributions: Record<string, Attribution> = {}
  for (const [mission, attempt] of latest) attributions[mission] = attribute(attempt)
  const first = records[0]
  if (!first) throw new Error('Empty version group')
  return {
    version: first.package + '@' + first.sha,
    arm: first.arm,
    date: records.map((entry) => entry.date).sort()[0] ?? first.date,
    missions: [...latest.keys()].sort(),
    cost: armCost(records),
    components: components(Object.values(attributions)),
    attributions,
    regressions: [],
    gains: [],
  }
}

function successes(records: MissionRecord[]): Map<string, boolean | null> {
  return new Map([...latestAttempts(records)].map(([key, value]) => [key, provenSuccess(value)]))
}

function changes(previous: MissionRecord[], current: MissionRecord[]) {
  const before = successes(previous)
  const regressions: string[] = []
  const gains: string[] = []
  for (const [mission, passed] of successes(current)) {
    if (before.get(mission) === true && passed === false) regressions.push(mission)
    if (before.get(mission) === false && passed) gains.push(mission)
  }
  return { regressions, gains }
}

function cohort(entry: MissionRecord) {
  const { protocol, client, model, effort, configuration, product, delivery } = entry
  return [
    protocol,
    client,
    model,
    effort.requested,
    effort.observed,
    configuration,
    product,
    delivery,
  ]
}

function versionKey(entry: MissionRecord) {
  return JSON.stringify([...cohort(entry), entry.package, entry.sha, entry.arm])
}

function armRank(arm: string) {
  return arm === 'reference' || arm === 'A' ? 0 : 1
}

function buildSeries(groups: MissionRecord[][]): SeriesReport {
  const ordered = groups
    .map((records) => ({ records, report: versionReport(records) }))
    .sort(
      (a, b) =>
        a.report.date.localeCompare(b.report.date) ||
        armRank(a.report.arm) - armRank(b.report.arm) ||
        a.report.arm.localeCompare(b.report.arm, 'en') ||
        a.report.version.localeCompare(b.report.version, 'en'),
    )
  const versions = ordered.map(({ records, report }, index) => {
    const prior = ordered[index - 1]
    const delta = prior ? changes(prior.records, records) : { regressions: [], gains: [] }
    const merged = { ...report, ...delta }
    return { ...merged, action: recommend(merged) }
  })
  const head = ordered[0]
  if (!head) throw new Error('Empty series')
  const sample = head.records[0]
  const claimable = versions.every((item) => item.cost.reason === 'ok')
  return {
    protocol: sample?.protocol ?? '',
    client: sample?.client ?? '',
    context: [
      sample?.product,
      sample?.delivery,
      sample?.model,
      sample?.effort.requested,
      sample?.configuration,
    ].join(' · '),
    tasks: head.report.missions,
    versions,
    economy: claimable ? 'claimable' : 'not-claimable',
  }
}

/**
 * Compare versions only inside one series. A different protocol, client or task set opens
 * a separate series, so incompatible results are never placed on one trend line.
 */
export function buildReport(store: Store): MissionReport {
  const versions = [...Map.groupBy(store.records, versionKey).values()]
  const series = Map.groupBy(versions, (records) => {
    const missions = [
      ...new Set(records.map((entry) => JSON.stringify([entry.family, entry.mission, entry.pair]))),
    ].sort()
    const sample = records[0]
    if (!sample) throw new Error('Missing record')
    return JSON.stringify([...cohort(sample), missions])
  })
  return {
    series: [...series.values()].map(buildSeries),
    legacy: store.legacy,
    incompatible: store.incompatible,
  }
}
