import type { TipoDeVisita, VisitaMedida } from '../../../contracts/screen-measure.js'
import { type CallCounts, callCounts } from '../screen/measure/call-counts.js'
import { routeOf } from '../shared/routes.js'
import { median } from '../shared/statistics.js'

export interface NewLoad {
  api_precisa_de_nova_carga: boolean
  motivo_da_nova_carga: string | null
  rotas_para_nova_carga: string[]
}

/** Data calls to the API; a file fetched by the screen is not a route to load test. */
const isRouteCall = (call: VisitaMedida['chamadas'][number]) =>
  call.tipo === 'dados' && !/\.\w{1,5}$/.test(call.caminho)

/** Calls of each route in a typical visit of one kind. */
function perRoute(visits: readonly VisitaMedida[], kind: TipoDeVisita): Map<string, number> {
  const chosen = visits.filter((visit) => visit.tipo === kind)
  const counts = chosen.map((visit) => {
    const found = new Map<string, number>()
    for (const call of visit.chamadas.filter(isRouteCall)) {
      const route = routeOf(call.metodo, call.caminho)
      found.set(route, (found.get(route) ?? 0) + 1)
    }
    return found
  })
  const routes = new Set(counts.flatMap((item) => [...item.keys()]))
  return new Map(
    [...routes].map((route) => [
      route,
      Math.ceil(median(counts.map((item) => item.get(route) ?? 0))),
    ]),
  )
}

function reasonOf(before: CallCounts, after: CallCounts): string {
  const [old, changed] = [before.primeira, after.primeira]
  const parts = [
    changed.total > old.total ? `${changed.total} chamadas em vez de ${old.total}` : '',
    changed.simultaneas > old.simultaneas
      ? `${changed.simultaneas} ao mesmo tempo em vez de ${old.simultaneas}`
      : '',
  ].filter(Boolean)
  return `a tela nova pede mais do servidor ao abrir: ${parts.join(' e ') || 'mais chamadas ao voltar à tela'}`
}

/** Routes called more often than before in one kind of visit; null when it brings no new load. */
function newLoadIn(
  kind: TipoDeVisita,
  original: readonly VisitaMedida[],
  altered: readonly VisitaMedida[],
): string[] | null {
  const [before, after] = [callCounts(original)[kind], callCounts(altered)[kind]]
  const [old, changed] = [perRoute(original, kind), perRoute(altered, kind)]
  const grown = [...changed].filter(([route, count]) => count > (old.get(route) ?? 0))
  const routes = (grown.length ? grown : [...changed]).map(([route]) => route)
  if (after.total > before.total) return routes
  // As many calls as before, but to other routes and more of them side by side.
  const moved = after.total === before.total && after.simultaneas > before.simultaneas
  return moved && grown.length ? routes : null
}

/**
 * Whether the changed screen makes more calls than the original, and which routes to test again.
 * The same calls made side by side are not new load, nor are fewer calls to a new route: the ticket
 * tells the developer how many run at the same time, and a load test of each route would not.
 */
export function newLoadOf(
  original: readonly VisitaMedida[],
  altered: readonly VisitaMedida[],
): NewLoad {
  const found = (['primeira', 'retorno'] as const).flatMap(
    (kind) => newLoadIn(kind, original, altered) ?? [],
  )
  if (!found.length)
    return {
      api_precisa_de_nova_carga: false,
      motivo_da_nova_carga: null,
      rotas_para_nova_carga: [],
    }
  return {
    api_precisa_de_nova_carga: true,
    motivo_da_nova_carga: reasonOf(callCounts(original), callCounts(altered)),
    rotas_para_nova_carga: [...new Set(found)].sort(),
  }
}
