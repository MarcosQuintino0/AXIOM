import type { VisitaMedida } from '../../../contracts/screen-measure.js'
import { type CallCounts, callCounts, callsIncreased } from '../screen/measure/call-counts.js'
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

/** Calls of each route in a typical first visit. */
function perRoute(visits: readonly VisitaMedida[]): Map<string, number> {
  const first = visits.filter((visit) => visit.tipo === 'primeira')
  const counts = first.map((visit) => {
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

/**
 * Whether the changed screen asks more of the API than the original, and which routes to test again.
 * When only the number of simultaneous calls grew, every route of the changed screen is listed.
 */
export function newLoadOf(
  original: readonly VisitaMedida[],
  altered: readonly VisitaMedida[],
): NewLoad {
  const [before, after] = [callCounts(original), callCounts(altered)]
  if (!callsIncreased({ original: before, alterada: after }))
    return {
      api_precisa_de_nova_carga: false,
      motivo_da_nova_carga: null,
      rotas_para_nova_carga: [],
    }
  const [old, changed] = [perRoute(original), perRoute(altered)]
  const grown = [...changed].filter(([route, count]) => count > (old.get(route) ?? 0))
  const routes = grown.length ? grown.map(([route]) => route) : [...changed.keys()]
  return {
    api_precisa_de_nova_carga: true,
    motivo_da_nova_carga: reasonOf(before, after),
    rotas_para_nova_carga: routes.sort(),
  }
}
