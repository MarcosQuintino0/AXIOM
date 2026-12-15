import type { RankedFile, RouteInfo, SinkHit } from './types.js'

const SENSITIVE_PATH =
  /admin|internal|export|import|upload|webhook|reset|invite|refund|pay|checkout|coupon|credit|transfer|token|mfa|otp|callback|proxy|fetch|redirect|report|backup|debug|config|user|tenant|order|invoice|key|role|member|team|file|download|search|graphql/i
const PUBLIC_PATH =
  /health|ping|favicon|robots|static|assets|docs|swagger|openapi|metrics|login|register|signup/i
const WITH_ID = /[:{<[](?:\w*id|pk|uuid|slug|key|token)\b|\/\*/i
const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE', 'ANY'])
const MAX_PER_KIND = 3

/** Heuristic risk of a route: missing access control, object ids, mutation and sensitive words. */
export function routeScore(route: RouteInfo): number {
  const open = route.auth.length === 0
  const mutating = MUTATING.has(route.method)
  let score = 1
  if (open && mutating && !PUBLIC_PATH.test(route.path)) score += 3
  if (WITH_ID.test(route.path)) score += open ? 2 : 1
  if (SENSITIVE_PATH.test(route.path)) score += 2
  if (mutating) score += 1
  return score
}

/** Order files by the weight of their routes and sinks, with a cap per signal kind. */
export function rankFiles(routes: readonly RouteInfo[], sinks: readonly SinkHit[]): RankedFile[] {
  const files = new Map<string, { score: number; routes: number; kinds: Map<string, number> }>()
  const entry = (file: string) => {
    const found = files.get(file) ?? { score: 0, routes: 0, kinds: new Map<string, number>() }
    files.set(file, found)
    return found
  }
  for (const route of routes) {
    const item = entry(route.file)
    item.score += routeScore(route)
    item.routes++
  }
  for (const sink of sinks) {
    const item = entry(sink.file)
    const used = item.kinds.get(sink.kind) ?? 0
    item.kinds.set(sink.kind, used + 1)
    if (used < MAX_PER_KIND) item.score += sink.weight
  }
  return [...files.entries()]
    .map(([file, item]) => ({
      file,
      score: item.score,
      routes: item.routes,
      kinds: [...item.kinds.keys()],
    }))
    .sort((left, right) => right.score - left.score || left.file.localeCompare(right.file))
}
