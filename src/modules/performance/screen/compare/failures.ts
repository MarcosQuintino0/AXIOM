import type { ParDeTela, RodadaDeTela } from '../../../../contracts/screen-compare.js'
import type { ChamadaDaTela, VisitaMedida } from '../../../../contracts/screen-measure.js'
import { routeOf } from '../../shared/routes.js'

const failed = (call: ChamadaDaTela) =>
  call.tipo === 'dados' && (call.falhou === true || (call.status !== null && call.status >= 400))

/** In how many visits of a round each data route answered with an error or lost the connection. */
export function failedRoutes(visits: readonly VisitaMedida[]): Record<string, number> {
  const count: Record<string, number> = {}
  for (const { chamadas } of visits)
    for (const route of new Set(
      chamadas.filter(failed).map((call) => routeOf(call.metodo, call.caminho)),
    ))
      count[route] = (count[route] ?? 0) + 1
  return Object.fromEntries(Object.entries(count).sort(([a], [b]) => (a < b ? -1 : 1)))
}

const visitsWithFailure = (rounds: readonly RodadaDeTela[], route: string) =>
  rounds.reduce((sum, round) => sum + (round.falhas?.[route] ?? 0), 0)

/**
 * Routes that failed in more visits of the altered version than of the original. A screen without
 * part of its data is ready sooner, so those numbers would be a false gain.
 */
export function newFailures(pares: readonly ParDeTela[]): string[] {
  const altered = pares.map((pair) => pair.alterada)
  const original = pares.map((pair) => pair.original)
  const routes = new Set(altered.flatMap((round) => Object.keys(round.falhas ?? {})))
  return [...routes].filter(
    (route) => visitsWithFailure(altered, route) > visitsWithFailure(original, route),
  )
}
