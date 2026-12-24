import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

import type { MedidaDeTela } from '../../../contracts/screen-measure.js'
import { read } from '../../../core/persistence/json.js'
import type { RequestDiagnosis } from '../api/diagnose.js'
import { buildMap, type PerformanceMap } from '../api/map.js'
import { sameRoute } from '../shared/routes.js'
import type { LoadedScreenMission } from '../shared/screen-mission.js'
import { checkId } from '../shared/versions.js'
import { type RouteUse, type ScreenDemand, screenDemand } from './bridge.js'

const SHOWN_ROUTES = 6

/** What the API side already knows about the routes: code places and database counts. */
export interface ApiKnowledge {
  mapa: PerformanceMap | null
  diagnosticos: { versao: string; requisicoes: RequestDiagnosis[] }[]
}

function knownMap(loaded: LoadedScreenMission): PerformanceMap | null {
  const saved = join(loaded.dir, 'mapa.json')
  if (existsSync(saved)) return read<PerformanceMap>(saved)
  const map = buildMap(loaded.sources, undefined, loaded.cwd)
  return map.endpoints.length ? map : null
}

function diagnoses(loaded: LoadedScreenMission): ApiKnowledge['diagnosticos'] {
  const folder = join(loaded.dir, 'diagnosticos')
  if (!existsSync(folder)) return []
  return readdirSync(folder)
    .filter((name) => name.endsWith('.json'))
    .map((name) => read<ApiKnowledge['diagnosticos'][number]>(join(folder, name)))
}

/** What is already known about the API: its map and diagnoses. */
export function apiKnowledge(loaded: LoadedScreenMission): ApiKnowledge {
  return { mapa: knownMap(loaded), diagnosticos: diagnoses(loaded) }
}

const time = (ms: number) =>
  ms >= 1000 ? `${(ms / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} s` : `${ms} ms`

function facts(route: RouteUse): string {
  return [
    route.chamadas > 1 ? `${route.chamadas} chamadas` : '',
    route.repetidas > 1 ? `mesma consulta ${route.repetidas} vezes` : '',
    route.depois_de ? `em fila, depois de ${route.depois_de.split('?')[0]}` : '',
    route.simultaneas > 1 ? `${route.simultaneas} ao mesmo tempo` : '',
    `${Math.round(route.bytes / 1024)} KB`,
  ]
    .filter(Boolean)
    .join(' · ')
}

const endpointFor = (route: string, { mapa }: ApiKnowledge) =>
  mapa?.endpoints.find((item) => sameRoute(route, `${item.metodo} ${item.caminho}`))

function queriesFor(route: string, { diagnosticos }: ApiKnowledge): string {
  for (const diagnosis of diagnosticos) {
    const found = diagnosis.requisicoes.find((item) => sameRoute(route, item.requisicao))
    if (found)
      return `${found.consultas_por_requisicao} consultas no banco por pedido (diagnóstico de ${diagnosis.versao})`
  }
  return ''
}

function knownLine(route: string, knowledge: ApiKnowledge): string {
  const endpoint = endpointFor(route, knowledge)
  const clues = [...new Set((endpoint?.sinais ?? []).map((item) => item.tipo))].slice(0, 3)
  const parts = [
    endpoint?.arquivo ? `${endpoint.arquivo}:${endpoint.linha}` : '',
    clues.length ? `pistas: ${clues.join(', ')}` : '',
    queriesFor(route, knowledge),
  ].filter(Boolean)
  return parts.length ? `   ${parts.join(' · ')}` : '   sem informação do lado da API'
}

function routeLines(route: RouteUse, index: number, knowledge: ApiKnowledge): string[] {
  return [
    `${index + 1}. ${route.rota}: ganho máximo ${time(route.ganho_maximo_ms)} (${route.parcela_percentual}%) · ${facts(route)}`,
    knownLine(route.rota, knowledge),
  ]
}

function unfelt(demand: ScreenDemand, routes: readonly RouteUse[]): string[] {
  if (!routes.length) return []
  const list = routes
    .slice(0, 4)
    .map((item) => `${item.rota} (${time(item.ganho_maximo_ms)})`)
    .join(', ')
  const more = routes.length > 4 ? ` e mais ${routes.length - 4}` : ''
  return [
    `Mexer nestas não seria sentido nesta tela (menos de 10% de ${time(demand.pronto_ms)}): ${list}${more}.`,
  ]
}

function reading(routes: readonly RouteUse[], knowledge: ApiKnowledge): string {
  const files = routes
    .map((route) => endpointFor(route.rota, knowledge)?.arquivo)
    .filter((file): file is string => file !== undefined)
  const where = [...new Set(files)].slice(0, 3).join(', ') || 'os controladores dessas rotas'
  const paths = routes.map((route) => route.rota.split(' ')[1]).slice(0, 3)
  return `Campos que a tela recebe e não usa não dá para saber sozinho: leia ${where} e o código da tela que chama ${paths.join(', ') || 'a API'}.`
}

/** At most 25 lines: where the screen waits for the API and what would not be noticed. */
export function describeBridge(demand: ScreenDemand, knowledge: ApiKnowledge): string {
  const felt = demand.rotas.filter((route) => route.sentida).slice(0, SHOWN_ROUTES)
  const share = Math.round((demand.esperando_servidor_ms / demand.pronto_ms) * 100)
  return [
    `Ponte tela e API: ${demand.nome}. Dados prontos em ${time(demand.pronto_ms)} (primeira visita típica).`,
    `Mesmo que toda a API respondesse na hora, a tela ganharia no máximo ${time(demand.esperando_servidor_ms)} (${share}%).`,
    ...(felt.length
      ? ['Rotas que valem o trabalho na API para esta tela, da que mais pesa:']
      : ['Nenhuma rota pesa o bastante: o ganho para esta tela está no lado da tela.']),
    ...felt.flatMap((route, index) => routeLines(route, index, knowledge)),
    ...unfelt(
      demand,
      demand.rotas.filter((route) => !route.sentida),
    ),
    reading(felt, knowledge),
  ].join('\n')
}

/** Read one screen measure of the mission and say which API work this screen would feel. */
export function bridge(loaded: LoadedScreenMission, measureId: string): string {
  const file = join(loaded.dir, 'medidas-de-tela', checkId(measureId), 'medida.json')
  if (!existsSync(file))
    throw new Error(`Não há a medida de tela "${measureId}". Rode medir-tela antes.`)
  return describeBridge(screenDemand(read<MedidaDeTela>(file)), apiKnowledge(loaded))
}
