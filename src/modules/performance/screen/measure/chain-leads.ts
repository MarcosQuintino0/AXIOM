import type { ChamadaDaTela } from '../../../../contracts/screen-measure.js'
import { routeOf } from '../../shared/routes.js'
import type { CauseInput, Lead } from './lead.js'

const duration = (call: ChamadaDaTela) => (call.fim_ms ?? call.inicio_ms) - call.inicio_ms

/** Method and address of a call, as `depois_de` records it. */
export const address = (call: ChamadaDaTela) => `${call.metodo} ${call.caminho}${call.consulta}`

/** Address without the query values, which would make the line unreadable. */
const readable = (call: ChamadaDaTela) => `${call.metodo} ${call.caminho}`

/** Calls that started one after another, each waiting for the one before. */
function chains(calls: readonly ChamadaDaTela[]): ChamadaDaTela[][] {
  const data = calls.filter((call) => call.tipo === 'dados')
  const previous = new Map<ChamadaDaTela, ChamadaDaTela>()
  const followed = new Set<ChamadaDaTela>()
  data.forEach((call, index) => {
    const before = data
      .slice(0, index)
      .reverse()
      .find((other) => address(other) === call.depois_de && !followed.has(other))
    if (!before) return
    previous.set(call, before)
    followed.add(before)
  })
  return data
    .filter((call) => previous.has(call) && !followed.has(call))
    .map((last) => {
      const chain = [last]
      while (previous.has(chain[0]!)) chain.unshift(previous.get(chain[0]!)!)
      return chain
    })
}

const SHOWN = 6

/** Every call with its time; a long chain keeps the ends and the slowest ones. */
function names(chain: readonly ChamadaDaTela[]): string {
  const paths = chain.map((call) => call.caminho)
  const slowest = [...chain].sort((a, b) => duration(b) - duration(a)).slice(0, SHOWN - 2)
  const kept = chain.filter(
    (call, index) =>
      chain.length <= SHOWN || index === 0 || index === chain.length - 1 || slowest.includes(call),
  )
  const text = (call: ChamadaDaTela) => {
    // The query only when the path alone would not tell two calls apart.
    const repeats = paths.indexOf(call.caminho) !== paths.lastIndexOf(call.caminho)
    return `${readable(call)}${repeats ? call.consulta : ''} (${duration(call)} ms)`
  }
  const more = chain.length - kept.length
  return kept.map(text).join(' -> ') + (more ? ` (e mais ${more})` : '')
}

/** What to do with a queue: one call per row asks for a batch, not for all of them at once. */
function advice(chain: readonly ChamadaDaTela[], saving: number): string {
  const routes = chain.map((call) => routeOf(call.metodo, call.caminho))
  const perRow = routes.find((route) => routes.filter((other) => other === route).length > 2)
  if (perRow && perRow.includes('{id}'))
    return `É uma chamada por linha (${perRow}): busque todas em lote, em uma chamada só, até ${saving} ms a menos. Disparar todas juntas ajuda uma pessoa e pesa no servidor para as outras.`
  return `Em paralelo economizaria no máximo ${saving} ms; confirme se uma usa o resultado da outra.`
}

/** One line per chain, with the most that running it in parallel could save. */
export function queued(input: CauseInput): Lead[] {
  return chains(input.calls).flatMap((chain) => {
    const times = chain.map(duration)
    const total = times.reduce((sum, time) => sum + time, 0)
    const saving = total - Math.max(...times)
    if (saving < 50) return []
    return [
      {
        impact: saving,
        text: `Fila de ${chain.length} chamadas: ${names(chain)}. ${advice(chain, saving)}`,
      },
    ]
  })
}

/** Leads for the same call made more than once in one opening. */
export function repeated(input: CauseInput): Lead[] {
  const groups = new Map<string, ChamadaDaTela[]>()
  for (const call of input.calls.filter((item) => item.tipo === 'dados' && item.vezes > 1))
    groups.set(address(call), [...(groups.get(address(call)) ?? []), call])
  return [...groups].map(([name, calls]) => ({
    impact: calls.slice(1).reduce((sum, call) => sum + duration(call), 0),
    text: `Chamada repetida: ${name} foi feita ${calls.length} vezes na mesma abertura.`,
  }))
}
