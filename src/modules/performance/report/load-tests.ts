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
const loadTestOf = (comparison: Comparacao): LoadTest => ({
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
  erroMaximoPercentual: number
}

export interface Coverage {
  tests: LoadTest[]
  /** Routes without a load test that holds. */
  untested: string[]
}

/** Fewer pairs than this are a run that stopped before its end. */
const MIN_PAIRS = 5
const MIN_CHECKS_PERCENT = 99

/** Why a comparison does not show that the server takes the new number of calls; null when it does. */
function weakness(
  { pares, veredito, medida_principal: measure }: Comparacao,
  limit: number,
): string | null {
  if (measure === 'mediana') return 'é uma prova rápida, que não mede carga'
  if (veredito.situacao === 'descartado') return 'foi descartada'
  if (pares.length < MIN_PAIRS)
    return `está incompleta: ${pares.length} par(es) de ${MIN_PAIRS}; rode de novo até o fim`
  const rounds = pares.flatMap((pair) => [pair.original, pair.alterada])
  if (rounds.some((round) => round.descartadas > 0))
    return 'não entregou a carga planejada: há requisições descartadas'
  if (rounds.some((round) => round.conferencias_percentual === null))
    return 'não tem conferências: acrescente ao teste k6 a checagem do status e da resposta'
  const failed = rounds.some(
    (round) =>
      round.erros_percentual > limit || round.conferencias_percentual! < MIN_CHECKS_PERCENT,
  )
  return failed ? 'teve erros ou conferências falhando acima do limite da missão' : null
}

/**
 * Which of the routes that receive more calls were tested again. A cited comparison must exist, be
 * complete, have delivered its load within the error limit and not have refused its change.
 */
export function coverageOf(
  demand: Demand,
  comparisons: ReadonlyMap<string, Comparacao>,
  problems: Problems,
): Coverage {
  const found = demand.cited.flatMap((id) => {
    const comparison = comparisons.get(id)
    if (!comparison) return []
    const reason = weakness(comparison, demand.erroMaximoPercentual)
    if (!reason) return [loadTestOf(comparison)]
    problems.add(demand.achado, `"comparacao_api" cita "${id}", que ${reason}`)
    return []
  })
  const untested = demand.rotas.filter((route) => !found.some((test) => sameRoute(route, test.api)))
  return { tests: found, untested }
}
