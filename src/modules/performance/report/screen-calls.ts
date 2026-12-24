/** How many calls to the server the screen makes when it opens, and how many at the same time. */
import type { TipoDeVisita, VisitaMedida } from '../../../contracts/screen-measure.js'
import { maxConcurrent } from '../screen/measure/calls.js'
import { median } from '../shared/statistics.js'

export interface CallCount {
  total: number
  simultaneas: number
}

export type CallCounts = Record<TipoDeVisita, CallCount>

const kinds: readonly TipoDeVisita[] = ['primeira', 'retorno']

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
  return Object.fromEntries(
    kinds.map((kind) => [kind, countOf(visits.filter((visit) => visit.tipo === kind))]),
  ) as CallCounts
}

export interface Calls {
  original: CallCounts
  alterada: CallCounts
}

/** True when the server receives more calls, in total or at the same time. */
export const callsIncreased = ({ original, alterada }: Calls): boolean =>
  kinds.some(
    (kind) =>
      alterada[kind].total > original[kind].total ||
      alterada[kind].simultaneas > original[kind].simultaneas,
  )

const calls = (total: number) => `${total} ${total === 1 ? 'chamada' : 'chamadas'}`

/** What the developer has to judge when the server gets more work; empty when it does not. */
export function moreCalls({ original, alterada }: Calls): string[] {
  const found = (
    field: keyof CallCount,
    text: (after: number, before: number) => string,
  ): string[] => {
    const kind = kinds.find((item) => alterada[item][field] > original[item][field])
    return kind ? [text(alterada[kind][field], original[kind][field])] : []
  }
  return [
    ...found(
      'total',
      (after, before) =>
        `A tela passa a fazer ${calls(after)} ao servidor, antes ${before === 1 ? 'era' : 'eram'} ${before}.`,
    ),
    ...found(
      'simultaneas',
      (after, before) =>
        `A tela passa a fazer ${calls(after)} ao mesmo tempo, antes ${before === 1 ? 'era' : 'eram'} ${before}.`,
    ),
  ]
}

/** Told when the screen asks the server less than before; null otherwise. */
export function fewerCalls(found: Calls): string | null {
  if (callsIncreased(found)) return null
  const { original, alterada } = found
  const kind = kinds.find((item) => alterada[item].total < original[item].total)
  if (!kind) return null
  return `A tela passou a fazer ${calls(alterada[kind].total)} ao servidor em vez de ${original[kind].total}.`
}
