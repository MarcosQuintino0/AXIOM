/**
 * The measures of the map, calculated by the same engine of the product map. Each case with a
 * rule counts once. Questions stay out and a failed test still is automation.
 */
import type {
  Binding,
  Criterion,
  MapCounts,
  ProductReport,
} from '../../../contracts/product-map.js'
import { buildProductReport } from '../../product-map/engine/index.js'
import { type Case, type CoverageMap, type Layer, pendingOf } from './model.js'
import { type CaseTest, credits, type TestIndex } from './tests.js'

export interface Measure {
  covered: number
  eligible: number
  /** Null when there is nothing to measure. It is not zero. */
  percent: number | null
  questions: number
}

const reviewers = {
  mark: 'Marca do caso no título do teste',
  person: 'Vínculo confirmado no AXIOM',
}

/** A rule under review keeps its confirmed revision, so its case still counts. */
function criterionOf(map: CoverageMap, item: Case): Criterion | undefined {
  const area = map.areas.find((entry) => entry.id === item.area)
  if (!area) return undefined
  const rule = map.rules.find((entry) => entry.id === item.rule)
  const defined = item.state === 'defined'
  return {
    id: item.id,
    revision: '1',
    layer: area.layer,
    module: area.module,
    area: area.id,
    expected: item.expected || item.title,
    source: rule?.title ?? area.detail,
    authority: defined ? 'approved' : 'candidate',
    ...(defined && { reviewer: rule?.title ?? 'Fonte do produto' }),
    mode: 'automated',
    risk: item.risk,
  }
}

function bindingsOf(index: TestIndex): Binding[] {
  return [...index].flatMap(([id, tests]) =>
    tests.map((entry, position) => ({
      id: `${id}:${position}`,
      criterion: id,
      revision: '1',
      test: entry.test.title,
      kind: 'automated' as const,
      status: credits(entry) ? ('reviewed' as const) : ('declared' as const),
      reviewer: reviewers[entry.by],
      assertion: entry.test.title,
      testRevision: entry.test.digest,
    })),
  )
}

/** Report of the whole version, by layer, module and area. */
export function reportOf(product: string, map: CoverageMap, index: TestIndex): ProductReport {
  return buildProductReport({
    schema: 1,
    delivery: {
      organization: 'local',
      product,
      version: map.version,
      environment: 'local',
      profile: 'axiom',
      components: {},
    },
    criteria: map.cases.flatMap((item) => criterionOf(map, item) ?? []),
    bindings: bindingsOf(index),
    observations: [],
  })
}

const nothing: Measure = { covered: 0, eligible: 0, percent: null, questions: 0 }

const measure = (counts: MapCounts | undefined): Measure =>
  counts
    ? {
        covered: counts.covered,
        eligible: counts.eligible,
        percent: counts.percent,
        questions: counts.pending,
      }
    : nothing

/** Both layers together: the cases are added before the division, never the percentages. */
export function productMeasure({ frontend, backend }: ProductReport): Measure {
  const covered = frontend.covered + backend.covered
  const eligible = frontend.eligible + backend.eligible
  const percent = eligible ? (covered / eligible) * 100 : null
  return { covered, eligible, percent, questions: frontend.pending + backend.pending }
}
/** Measure of the screens or of the API. */
export const layerMeasure = (report: ProductReport, layer: Layer) => measure(report[layer])

/** Measure of one module in one layer. */
export const moduleMeasure = (report: ProductReport, layer: Layer, name: string) =>
  measure(report[layer].modules.find((item) => item.name === name))

/** Measure of one screen or operation. */
export function areaMeasure(report: ProductReport, layer: Layer, id: string) {
  const areas = report[layer].modules.flatMap((item) => item.areas)
  return measure(areas.find((area) => area.name === id))
}

/** Whole percentage. Only complete coverage says 100%, and only no automation says 0%. */
export function percentText({ percent }: Pick<Measure, 'percent'>) {
  if (percent === null) return '—'
  if (percent > 0 && percent < 1) return '1%'
  return `${percent < 100 ? Math.min(99, Math.round(percent)) : 100}%`
}

export type CaseStatus =
  'failed' | 'passed' | 'automated' | 'review' | 'selected' | 'later' | 'suggestion' | 'question'

const isAutomated = (index: TestIndex, id: string) => !!index.get(id)?.some(credits)

/** A shortcut is only safe if exactly one credited result explains the displayed state. */
export function caseEvidence(index: TestIndex, id: string, status: CaseStatus): CaseTest['result'] {
  const matches = index
    .get(id)
    ?.filter((entry) => credits(entry) && entry.result?.status === status)
  return matches?.length === 1 ? matches[0]?.result : undefined
}

/** The one state that a list shows for a case. */
export function statusOf(map: CoverageMap, index: TestIndex, item: Case): CaseStatus {
  if (item.state === 'question') return 'question'
  if (isAutomated(index, item.id)) {
    const results = (index.get(item.id) ?? []).filter(credits).map((entry) => entry.result?.status)
    if (results.includes('failed')) return 'failed'
    return results.includes('passed') ? 'passed' : 'automated'
  }
  if (pendingOf(map, item)) return 'review'
  if (map.plan.includes(item.id)) return 'selected'
  return map.later.includes(item.id) ? 'later' : 'suggestion'
}

const free = new Set<CaseStatus>(['selected', 'later', 'suggestion'])
/** Only a case with a confirmed rule, no automation and no open decision can be selected. */
export const selectable = (status: CaseStatus) => free.has(status)
/** Whether a test checks the case, whatever its last result was. */
export const automated = (status: CaseStatus) =>
  status === 'failed' || status === 'passed' || status === 'automated'
