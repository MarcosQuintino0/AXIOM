import type { ChamadaDaTela } from '../../../../contracts/screen-measure.js'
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

/** Names of the chain, repeated neighbours counted once, the middle of a long one summarized. */
function names(chain: readonly ChamadaDaTela[]): string {
  const all = chain.map(readable)
  const shown = all.length > 4 ? [...all.slice(0, 2), `mais ${all.length - 3}`, all.at(-1)!] : all
  return shown.join(' -> ')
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
        text: `Fila de ${chain.length} chamadas: ${names(chain)}. Em paralelo economizaria no máximo ${saving} ms; confirme se uma usa o resultado da outra.`,
      },
    ]
  })
}

export function repeated(input: CauseInput): Lead[] {
  const groups = new Map<string, ChamadaDaTela[]>()
  for (const call of input.calls.filter((item) => item.tipo === 'dados' && item.vezes > 1))
    groups.set(address(call), [...(groups.get(address(call)) ?? []), call])
  return [...groups].map(([name, calls]) => ({
    impact: calls.slice(1).reduce((sum, call) => sum + duration(call), 0),
    text: `Chamada repetida: ${name} foi feita ${calls.length} vezes na mesma abertura.`,
  }))
}
