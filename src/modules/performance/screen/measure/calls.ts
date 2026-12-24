import type { ChamadaDaTela, PesoPorTipo } from '../../../../contracts/screen-measure.js'
import type { NetRequest } from './netlog.js'

/** Types that bring data into the screen, whatever the path of the address. */
const DATA_TYPES = new Set(['XHR', 'Fetch', 'EventSource'])

/** A call that starts this soon after another ends may have been waiting for it. */
const QUEUE_GAP_MS = 100

/** True for a request that brings data into the screen. */
/** True for a request that brings data into the screen. */
export const isData = (request: NetRequest): boolean => DATA_TYPES.has(request.type)

/** The document of the page: the last hop of the first navigation. */
export function mainDocument(requests: readonly NetRequest[]): NetRequest | undefined {
  return requests.find(
    (request) => request.type === 'Document' && !(request.status! >= 300 && request.status! < 400),
  )
}

const identity = (request: NetRequest) => `${request.method} ${request.url}`

function toCall(request: NetRequest, kind: ChamadaDaTela['tipo']): ChamadaDaTela {
  const url = new URL(request.url)
  return {
    metodo: request.method,
    caminho: url.pathname,
    consulta: url.search,
    tipo: kind,
    inicio_ms: request.start,
    fim_ms: request.end,
    status: request.status,
    bytes: request.bytes,
    vezes: 1,
    depois_de: null,
  }
}

const label = (call: ChamadaDaTela) => `${call.metodo} ${call.caminho}${call.consulta}`

/** Latest call that ended just before this one started. */
function predecessor(calls: readonly ChamadaDaTela[], call: ChamadaDaTela): string | null {
  const before = calls
    .filter(
      (other) =>
        other !== call &&
        other.fim_ms !== null &&
        other.fim_ms <= call.inicio_ms &&
        call.inicio_ms - other.fim_ms <= QUEUE_GAP_MS,
    )
    .sort((a, b) => b.fim_ms! - a.fim_ms!)
  return before[0] ? label(before[0]) : null
}

/** Calls of the screen in start order, with repeats and possible queues. */
export function apiCalls(requests: readonly NetRequest[]): ChamadaDaTela[] {
  const document = mainDocument(requests)
  const data = requests.filter((request) => isData(request) && request.method !== 'OPTIONS')
  const times = new Map<string, number>()
  for (const request of data) times.set(identity(request), (times.get(identity(request)) ?? 0) + 1)
  const calls = data.map((request) => ({
    ...toCall(request, 'dados'),
    vezes: times.get(identity(request))!,
  }))
  const all = [...(document ? [toCall(document, 'documento')] : []), ...calls].sort(
    (a, b) => a.inicio_ms - b.inicio_ms,
  )
  return all.map((call) =>
    call.tipo === 'documento'
      ? call
      : {
          ...call,
          depois_de: predecessor(
            all.filter((other) => other.tipo === 'dados'),
            call,
          ),
        },
  )
}

/** Most data calls in flight at the same moment. */
export function maxConcurrent(calls: readonly ChamadaDaTela[]): number {
  const finished = calls.filter((call) => call.tipo === 'dados' && call.fim_ms !== null)
  return finished.reduce((most, call) => {
    const now = finished.filter(
      (other) => other.inicio_ms <= call.inicio_ms && other.fim_ms! > call.inicio_ms,
    )
    return Math.max(most, now.length)
  }, 0)
}

const KINDS: Readonly<Record<string, keyof PesoPorTipo>> = {
  Document: 'documento',
  Script: 'script',
  Stylesheet: 'estilo',
  Image: 'imagem',
  Font: 'fonte',
  XHR: 'dados',
  Fetch: 'dados',
  EventSource: 'dados',
}

/** Bytes that crossed the network, by kind of resource. */
export function bytesByType(requests: readonly NetRequest[]): PesoPorTipo {
  const total: PesoPorTipo = {
    documento: 0,
    script: 0,
    estilo: 0,
    imagem: 0,
    fonte: 0,
    dados: 0,
    outros: 0,
    total: 0,
  }
  for (const request of requests) {
    total[KINDS[request.type] ?? 'outros'] += request.bytes
    total.total += request.bytes
  }
  return total
}
