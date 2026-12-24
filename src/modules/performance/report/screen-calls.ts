/** How many calls to the server the screen makes when it opens, and how many at the same time. */
import type { TipoDeVisita } from '../../../contracts/screen-measure.js'
import { type CallCount, type Calls, callsIncreased } from '../screen/measure/call-counts.js'

export {
  type CallCounts,
  callCounts,
  type Calls,
  callsIncreased,
} from '../screen/measure/call-counts.js'

const kinds: readonly TipoDeVisita[] = ['primeira', 'retorno']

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
