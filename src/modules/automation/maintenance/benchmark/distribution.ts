import { compareText } from '../view.js'
import type {
  DistributionView,
  Lane,
  LoadedLaboratory,
  NativeReport,
  NativeResult,
} from './model.js'
import { round, summarize } from './statistics.js'

/** A set of cases that the estimate never splits between lanes. */
export interface DistributionUnit {
  name: string
  weightMs: number
}

/** Units with a known duration, heaviest first, and the cases that have none. */
export interface PreparedUnits {
  units: DistributionUnit[]
  withoutHistory: string[]
}

interface Placement {
  file: string
  old: boolean
  startedAt: number
}

interface CaseFacts {
  durations: number[]
  placement: Placement | null
}

/** A skipped result, or one that never reached a worker, has no duration to learn from. */
const ran = ({ status, workerIndex }: NativeResult) => status !== 'skipped' && workerIndex >= 0

const sum = (values: number[]) =>
  [...values].sort((left, right) => left - right).reduce((total, value) => total + value, 0)

/** Current runs win over history, then the latest report, then the smallest path. */
function prefer(current: Placement | null, next: Placement) {
  if (!current) return next
  const order =
    Number(next.old) - Number(current.old) ||
    current.startedAt - next.startedAt ||
    compareText(next.file, current.file)
  return order < 0 ? next : current
}

function factsOf(cases: Map<string, CaseFacts>, caseId: string) {
  const facts = cases.get(caseId) ?? { durations: [], placement: null }
  cases.set(caseId, facts)
  return facts
}

function addReport(
  cases: Map<string, CaseFacts>,
  report: NativeReport,
  source: { old: boolean; measured: boolean },
) {
  const totals = new Map<string, number[]>()
  for (const result of report.results) {
    const facts = factsOf(cases, result.caseId)
    const placement = { file: result.file, old: source.old, startedAt: report.startedAt }
    facts.placement = prefer(facts.placement, placement)
    if (!source.measured || !ran(result)) continue
    const durations = totals.get(result.caseId) ?? []
    totals.set(result.caseId, [...durations, result.durationMs])
  }
  for (const [caseId, durations] of totals) factsOf(cases, caseId).durations.push(sum(durations))
}

/** Every case seen in a run, in history or in a declared group. */
function collectCases({ request, runs, history }: LoadedLaboratory) {
  const cases = new Map<string, CaseFacts>()
  for (const { request: run, native } of runs)
    addReport(cases, native, { old: false, measured: !run.warmup })
  for (const report of history) addReport(cases, report, { old: true, measured: true })
  for (const group of request.groups) for (const caseId of group.cases) factsOf(cases, caseId)
  return cases
}

function rootOf(parents: Map<string, string>, key: string): string {
  let root = key
  for (let next = parents.get(root); next !== undefined; next = parents.get(root)) root = next
  if (root !== key) parents.set(key, root)
  return root
}

/** Keys that bind a case to others: its declared groups and, without full parallelism, its file. */
function anchorsOf(groups: string[], facts: CaseFacts, fullyParallel: boolean) {
  const anchors = groups.map((id) => ({ key: `g:${id}`, label: id }))
  const file = facts.placement?.file
  if (!fullyParallel && file !== undefined) anchors.push({ key: `f:${file}`, label: file })
  return anchors
}

function groupIndex({ request }: LoadedLaboratory) {
  const index = new Map<string, string[]>()
  for (const { id, cases } of request.groups)
    for (const caseId of cases) index.set(caseId, [...(index.get(caseId) ?? []), id])
  return index
}

/** Cases merged transitively through shared anchors, with the labels and durations of each unit. */
function mergeCases(laboratory: LoadedLaboratory, fullyParallel: boolean) {
  const cases = [...collectCases(laboratory)].sort(([left], [right]) => compareText(left, right))
  const groups = groupIndex(laboratory)
  const parents = new Map<string, string>()
  const anchored = cases.map(([caseId, facts]) => {
    const found = anchorsOf(groups.get(caseId) ?? [], facts, fullyParallel)
    const anchors = found.length ? found : [{ key: `c:${caseId}`, label: caseId }]
    const [first, ...others] = anchors.map(({ key }) => key)
    for (const other of others) {
      const left = rootOf(parents, first ?? other)
      const right = rootOf(parents, other)
      if (left !== right) parents.set(right, left)
    }
    return { caseId, facts, anchors }
  })
  return { anchored, parents }
}

/** Build the indivisible units of the suite for one parallelism mode, heaviest first. */
export function prepareUnits(laboratory: LoadedLaboratory, fullyParallel: boolean): PreparedUnits {
  const { anchored, parents } = mergeCases(laboratory, fullyParallel)
  const merged = new Map<string, { labels: Set<string>; weights: number[] }>()
  const withoutHistory: string[] = []
  for (const { caseId, facts, anchors } of anchored) {
    const root = rootOf(parents, anchors[0]?.key ?? caseId)
    const unit = merged.get(root) ?? { labels: new Set<string>(), weights: [] }
    merged.set(root, unit)
    for (const { label } of anchors) unit.labels.add(label)
    const known = summarize(facts.durations)
    if (known) unit.weights.push(known.median)
    else withoutHistory.push(caseId)
  }
  const units = [...merged.values()]
    .filter(({ weights }) => weights.length)
    .map(({ labels, weights }) => ({
      name: [...labels].sort(compareText).join(' + '),
      weightMs: sum(weights),
    }))
    .sort((left, right) => right.weightMs - left.weightMs || compareText(left.name, right.name))
  return { units, withoutHistory }
}

const before = (left: Lane, right: Lane) =>
  left.estimatedMs < right.estimatedMs ||
  (left.estimatedMs === right.estimatedMs && left.lane < right.lane)

/** Restore the heap order after the load of the first lane grew. */
function sink(heap: Lane[]) {
  const moved = heap[0]
  if (!moved) return
  let index = 0
  for (let child = 1; child < heap.length; child = 2 * index + 1) {
    let next = heap[child]
    const sibling = heap[child + 1]
    if (next && sibling && before(sibling, next)) {
      next = sibling
      child += 1
    }
    if (!next || !before(next, moved)) break
    heap[index] = next
    index = child
  }
  heap[index] = moved
}

/**
 * Longest processing time first: each unit, in the given order, goes to the least loaded lane,
 * the lowest number on a tie. Lanes are returned by number with unrounded loads.
 */
export function assignUnits(units: DistributionUnit[], workers: number): Lane[] {
  const heap: Lane[] = Array.from({ length: workers }, (_, index) => ({
    lane: index + 1,
    estimatedMs: 0,
    groups: [],
  }))
  for (const { name, weightMs } of units) {
    const lane = heap[0]
    if (!lane) break
    lane.estimatedMs += weightMs
    lane.groups.push(name)
    sink(heap)
  }
  return heap.sort((left, right) => left.lane - right.lane)
}

/**
 * Estimate how the suite would spread over the workers of a profile. It reads only recorded
 * durations and declared groups; cases without a duration are listed and never placed as zero.
 */
export function planDistribution(
  laboratory: LoadedLaboratory,
  profile: { id: string; workers: number; fullyParallel: boolean },
): DistributionView {
  const { units, withoutHistory } = prepareUnits(laboratory, profile.fullyParallel)
  const lanes = assignUnits(units, profile.workers).map((lane) => ({
    ...lane,
    estimatedMs: round(lane.estimatedMs),
  }))
  const busiest = lanes.reduce((most, lane) => Math.max(most, lane.estimatedMs), 0)
  return {
    profile: profile.id,
    workers: profile.workers,
    basis: 'estimate',
    estimatedMs: units.length ? busiest : null,
    lanes,
    withoutHistory,
  }
}
