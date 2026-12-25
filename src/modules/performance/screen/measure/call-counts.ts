import type { TipoDeVisita, VisitaMedida } from '../../../../contracts/screen-measure.js'
import { median } from '../../shared/statistics.js'
import { maxConcurrent } from './calls.js'

/** Data calls of a typical visit: how many in total and at the same time. */
export interface CallCount {
  total: number
  simultaneas: number
}

export type CallCounts = Record<TipoDeVisita, CallCount>

export interface Calls {
  original: CallCounts
  alterada: CallCounts
}

const KINDS: readonly TipoDeVisita[] = ['primeira', 'retorno']

function countOf(visits: readonly VisitaMedida[]): CallCount {
  if (!visits.length) return { total: 0, simultaneas: 0 }
  const middle = (value: (visit: VisitaMedida) => number) => Math.ceil(median(visits.map(value)))
  return {
    total: middle((visit) => visit.chamadas.filter((call) => call.tipo === 'dados').length),
    simultaneas: middle((visit) => maxConcurrent(visit.chamadas)),
  }
}

/** Typical counts of the measured visits of one version. */
export function callCounts(visits: readonly VisitaMedida[]): CallCounts {
  // type rationale: there is one entry for each kind of KINDS, which lists every TipoDeVisita.
  return Object.fromEntries(
    KINDS.map((kind) => [kind, countOf(visits.filter((visit) => visit.tipo === kind))]),
  ) as CallCounts
}

/** True when the server receives more calls, in total or at the same time. */
export const callsIncreased = ({ original, alterada }: Calls): boolean =>
  KINDS.some(
    (kind) =>
      alterada[kind].total > original[kind].total ||
      alterada[kind].simultaneas > original[kind].simultaneas,
  )
