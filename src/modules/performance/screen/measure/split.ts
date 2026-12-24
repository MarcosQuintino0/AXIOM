import type { DivisaoDoTempo } from '../../../../contracts/screen-measure.js'
import { isData, mainDocument } from './calls.js'
import type { NetRequest } from './netlog.js'

export type Interval = readonly [start: number, end: number]

/** Disjoint union of the intervals inside [0, limit], in order. */
export function union(intervals: readonly Interval[], limit: number): Interval[] {
  const clipped = intervals
    .map(([start, end]): Interval => [Math.max(0, start), Math.min(limit, end)])
    .filter(([start, end]) => end > start)
    .sort((a, b) => a[0] - b[0])
  const merged: [number, number][] = []
  for (const [start, end] of clipped) {
    const last = merged.at(-1)
    if (last && start <= last[1]) last[1] = Math.max(last[1], end)
    else merged.push([start, end])
  }
  return merged
}

const length = (intervals: readonly Interval[]) =>
  intervals.reduce((sum, [start, end]) => sum + end - start, 0)

/** What the network was doing: waiting for the server, or bringing files. */
export function networkIntervals(requests: readonly NetRequest[]): {
  server: Interval[]
  assets: Interval[]
} {
  const server: Interval[] = []
  const assets: Interval[] = []
  const document = mainDocument(requests)
  for (const request of requests) {
    if (request.end === null) continue
    if (request === document) {
      const answered = request.headers ?? request.end
      server.push([request.start, answered])
      assets.push([answered, request.end])
    } else if (isData(request)) server.push([request.start, request.end])
    else assets.push([request.start, request.end])
  }
  return { server, assets }
}

/**
 * Split the time until the data was on screen. Overlapping work counts once, in this order:
 * waiting for the server, then the page working, then files arriving; the rest is "other".
 */
export function splitTime(
  ready: number,
  requests: readonly NetRequest[],
  tasks: readonly Interval[],
): DivisaoDoTempo {
  const total = Math.round(ready)
  const { server, assets } = networkIntervals(requests)
  // Each step adds only the part not covered by the previous ones.
  const serverTime = length(union(server, total))
  const withScript = length(union([...server, ...tasks], total))
  const withAssets = length(union([...server, ...tasks, ...assets], total))
  const esperando = Math.round(serverTime)
  const executando = Math.round(withScript) - esperando
  const baixando = Math.round(withAssets) - esperando - executando
  return {
    total_ms: total,
    esperando_servidor_ms: esperando,
    baixando_arquivos_ms: baixando,
    executando_e_desenhando_ms: executando,
    outro_ms: total - esperando - executando - baixando,
  }
}
