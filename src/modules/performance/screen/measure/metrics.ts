import type {
  DivisaoDoTempo,
  MedidasDeVisita,
  PesoPorTipo,
} from '../../../../contracts/screen-measure.js'
import { median } from '../../shared/statistics.js'
import { bytesByType } from './calls.js'
import type { NetRequest } from './netlog.js'
import type { Interval } from './split.js'

/** Mark written by the page when the data appeared and a frame was painted after it. */
export const READY_MARK = 'qa:dados-prontos'

/** The part of a Lighthouse report that is read here. */
export interface Report {
  finalDisplayedUrl: string
  runtimeError?: { code: string; message: string } | undefined
  audits: Record<string, Audit | undefined>
}

interface Audit {
  numericValue?: number | undefined
  details?: unknown
}

/** Rows of an audit that has a table. */
export function rows<T>(report: Report, id: string): T[] {
  // type rationale: the caller names the audit, and each row type only lists fields that audit writes.
  const details = report.audits[id]?.details as { items?: T[] } | undefined
  return details?.items ?? []
}

const value = (report: Report, id: string, digits: number): number | null => {
  const number = report.audits[id]?.numericValue
  return typeof number === 'number' && Number.isFinite(number)
    ? Number(number.toFixed(digits))
    : null
}

/** Time of the data-ready mark, or null when the page never wrote it. */
export function readyTime(report: Report): number | null {
  const mark = rows<{ name: string; startTime: number }>(report, 'user-timings').find(
    (item) => item.name === READY_MARK,
  )
  return mark ? Math.round(mark.startTime) : null
}

/** Main thread tasks as intervals. */
export function mainTasks(report: Report): Interval[] {
  return rows<{ startTime: number; duration: number }>(report, 'main-thread-tasks').map(
    (task): Interval => [task.startTime, task.startTime + task.duration],
  )
}

/** Time each long task blocked beyond 50 ms, after the first paint; null without that paint. */
function blockingTime(report: Report, firstPaint: number | null): number | null {
  if (firstPaint === null) return null
  const blocked = mainTasks(report).reduce(
    (sum, [start, end]) => sum + Math.max(0, end - Math.max(start, firstPaint) - 50),
    0,
  )
  return Math.round(blocked)
}

/** Numbers of one visit; an absent one is null. */
export function visitMetrics(report: Report, requests: readonly NetRequest[]): MedidasDeVisita {
  const paint = value(report, 'first-contentful-paint', 0)
  return {
    conteudo_principal_ms: value(report, 'largest-contentful-paint', 0),
    dados_prontos_ms: readyTime(report),
    primeira_pintura_ms: paint,
    // Lighthouse needs 5 s of silence for this one; a comparison waits less and adds it up here.
    tela_travada_ms: value(report, 'total-blocking-time', 0) ?? blockingTime(report, paint),
    tela_pulando: value(report, 'cumulative-layout-shift', 3),
    bytes: bytesByType(requests),
    requisicoes: requests.length,
  }
}

/** Median of the values that exist; null when none does. */
function medianOrNull(values: readonly (number | null)[], digits = 0): number | null {
  const present = values.filter((item): item is number => item !== null)
  return present.length ? Number(median(present).toFixed(digits)) : null
}

const worstOf = (values: readonly (number | null)[]) => {
  const present = values.filter((item): item is number => item !== null)
  return present.length ? Number(Math.max(...present).toFixed(3)) : null
}

/**
 * Median of every number across visits, except the layout shift, which takes the worst visit: it
 * often depends on the order answers arrive, and a median of that flips between two values.
 */
export function medianMetrics(visits: readonly MedidasDeVisita[]): MedidasDeVisita {
  const of = (key: Exclude<keyof MedidasDeVisita, 'bytes'>, digits = 0) =>
    medianOrNull(
      visits.map((visit) => visit[key]),
      digits,
    )
  // type rationale: the keys are copied from the weights of a visit, each one with its median.
  const bytes = Object.fromEntries(
    Object.keys(visits[0]!.bytes).map((kind) => [
      kind,
      // type rationale: Object.keys of a PesoPorTipo only returns its own kinds.
      Math.round(median(visits.map((visit) => visit.bytes[kind as keyof PesoPorTipo]))),
    ]),
  ) as unknown as PesoPorTipo
  return {
    conteudo_principal_ms: of('conteudo_principal_ms'),
    dados_prontos_ms: of('dados_prontos_ms'),
    primeira_pintura_ms: of('primeira_pintura_ms'),
    tela_travada_ms: of('tela_travada_ms'),
    tela_pulando: worstOf(visits.map((visit) => visit.tela_pulando)),
    bytes,
    requisicoes: Math.round(median(visits.map((visit) => visit.requisicoes))),
  }
}

/** Visit whose data time is closest to the median; its parts add up, unlike separate medians. */
export function medianSplit(splits: readonly (DivisaoDoTempo | null)[]): number {
  const present = splits.map((split) => split?.total_ms ?? null)
  const middle = medianOrNull(present)
  if (middle === null) return 0
  const distances = present.map((time) => (time === null ? Infinity : Math.abs(time - middle)))
  return distances.indexOf(Math.min(...distances))
}
