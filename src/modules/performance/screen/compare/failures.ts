import type { ParDeTela } from '../../../../contracts/screen-compare.js'
import type { VisitaMedida } from '../../../../contracts/screen-measure.js'
import { routeOf } from '../../shared/routes.js'

/** Routes that answered with an error in some visit of a round, in a stable order. */
export function failedRoutes(visits: readonly VisitaMedida[]): string[] {
  const failed = visits
    .flatMap((visit) => visit.chamadas)
    .filter((call) => call.tipo === 'dados' && call.status !== null && call.status >= 400)
    .map((call) => routeOf(call.metodo, call.caminho))
  return [...new Set(failed)].sort()
}

/**
 * Routes that failed only with the altered version. A screen without part of its data is ready
 * sooner, so those numbers would be a false gain.
 */
export function newFailures(pares: readonly ParDeTela[]): string[] {
  const known = new Set(pares.flatMap((pair) => pair.original.falhas ?? []))
  const altered = pares.flatMap((pair) => pair.alterada.falhas ?? [])
  return [...new Set(altered)].filter((route) => !known.has(route))
}
