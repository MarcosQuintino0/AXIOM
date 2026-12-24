import type { ChamadaDaTela, MedidaDeTela } from '../../../contracts/screen-measure.js'
import { type Interval, union } from '../screen/measure/split.js'
import { routeOf } from '../shared/routes.js'

/** A gain below this cannot be proven, so the user would hardly feel it. */
const FELT_SHARE = 0.1
const FELT_MS = 100

export interface RouteUse {
  rota: string
  chamadas: number
  /** Time with at least one call of this route in flight, until the data was ready. */
  esperando_ms: number
  /** The most that answering this route instantly could take off the time until the data. */
  ganho_maximo_ms: number
  parcela_percentual: number
  /** Most calls of any route in flight while this one was. */
  simultaneas: number
  repetidas: number
  depois_de: string | null
  bytes: number
  sentida: boolean
}

export interface ScreenDemand {
  nome: string
  pronto_ms: number
  esperando_servidor_ms: number
  /** Ordered by how much the user would feel a faster answer. */
  rotas: RouteUse[]
}

const waited = (calls: readonly ChamadaDaTela[], limit: number): number =>
  union(
    calls.map((call): Interval => [call.inicio_ms, call.fim_ms ?? limit]),
    limit,
  ).reduce((sum, [start, end]) => sum + end - start, 0)

function concurrentWith(call: ChamadaDaTela, all: readonly ChamadaDaTela[]): number {
  const end = call.fim_ms ?? Number.POSITIVE_INFINITY
  return all.filter(
    (other) => other.inicio_ms < end && (other.fim_ms ?? Number.POSITIVE_INFINITY) > call.inicio_ms,
  ).length
}

function useOf(
  rota: string,
  calls: readonly ChamadaDaTela[],
  all: readonly ChamadaDaTela[],
  ready: number,
): RouteUse {
  const bound = Math.round(waited(calls, ready))
  const queued = calls.find((call) => call.depois_de)
  return {
    rota,
    chamadas: calls.length,
    esperando_ms: bound,
    ganho_maximo_ms: bound,
    parcela_percentual: ready > 0 ? Math.round((bound / ready) * 100) : 0,
    simultaneas: Math.max(...calls.map((call) => concurrentWith(call, all))),
    repetidas: Math.max(...calls.map((call) => call.vezes)),
    depois_de: queued?.depois_de ?? null,
    bytes: calls.reduce((sum, call) => sum + call.bytes, 0),
    sentida: bound >= Math.max(FELT_MS, ready * FELT_SHARE),
  }
}

/** What the screen asks of each route, in the typical first visit of a screen measure. */
export function screenDemand(record: MedidaDeTela): ScreenDemand {
  const visit = record.visitas.find(
    (item) => item.tipo === 'primeira' && item.numero === record.mapa.visita,
  )
  const ready = visit?.medidas.dados_prontos_ms
  if (!ready) throw new Error(`A medida "${record.id}" não tem o tempo até os dados prontos`)
  const calls = record.mapa.chamadas
  const routes = new Map<string, ChamadaDaTela[]>()
  for (const call of calls) {
    const route = routeOf(call.metodo, call.caminho)
    routes.set(route, [...(routes.get(route) ?? []), call])
  }
  const rotas = [...routes]
    .map(([rota, own]) => useOf(rota, own, calls, ready))
    .sort((a, b) => b.ganho_maximo_ms - a.ganho_maximo_ms)
  return {
    nome: record.nome,
    pronto_ms: Math.round(ready),
    esperando_servidor_ms: Math.round(waited(calls, ready)),
    rotas,
  }
}
