import type { Comparacao } from '../../../contracts/performance.js'
import { sameRoute } from '../shared/routes.js'
import { median } from '../shared/statistics.js'
import type { Problems } from './shape.js'

/** An API load test made with the calls of the changed screen. */
export interface LoadTest {
  id: string
  api: string
  /** Calls per second in the rounds of the changed version. */
  chamadas_por_segundo: number
}

/** The load test that a comparison of the API stands for. */
export const loadTestOf = (comparison: Comparacao): LoadTest => ({
  id: comparison.id,
  api: comparison.api,
  chamadas_por_segundo: median(
    comparison.pares.map((pair) => pair.alterada.requisicoes_por_segundo),
  ),
})

export interface Demand {
  /** ID of the screen finding. */
  achado: string
  /** Routes the changed screen asks more of. */
  rotas: readonly string[]
  cited: readonly string[]
}

export interface Coverage {
  tests: LoadTest[]
  /** Routes without a load test that holds. */
  untested: string[]
}

/**
 * Which of the routes that receive more calls were tested again. A cited comparison must exist and
 * must not have refused its change.
 */
export function coverageOf(
  demand: Demand,
  comparisons: ReadonlyMap<string, Comparacao>,
  problems: Problems,
): Coverage {
  const found = demand.cited.flatMap((id) => {
    const comparison = comparisons.get(id)
    if (!comparison) return []
    if (comparison.veredito.situacao !== 'descartado') return [loadTestOf(comparison)]
    problems.add(demand.achado, `"comparacao_api" cita "${id}", que foi descartada`)
    return []
  })
  const untested = demand.rotas.filter((route) => !found.some((test) => sameRoute(route, test.api)))
  return { tests: found, untested }
}
