import { navigationPath } from '../../../product-map/inventory/text.js'
import type { RouteHint } from './types.js'

export interface RouteParts {
  sourceId: string
  line: number
  framework: RouteHint['framework']
  handler: string
  verb: string | null
  declared: string | null
  local: string | undefined
  full: string | undefined
  blockers: (string | null)[]
}

/** Describe a route: any blocker keeps the full path empty instead of guessing it. */
export function routeHint(parts: RouteParts): RouteHint {
  const { verb, local, full, blockers } = parts
  const undeclared = verb === null ? 'method-not-declared' : null
  const reason = blockers.find((blocker) => blocker !== null) ?? undeclared
  return {
    sourceId: parts.sourceId,
    line: parts.line,
    framework: parts.framework,
    method: verb,
    declaredPath: local === undefined ? null : parts.declared,
    path: reason ? null : (full ?? null),
    localPath: local ?? null,
    status: reason ? 'partial' : 'resolved',
    reason,
    handler: parts.handler,
  }
}

/** Join literal route segments without inventing a trailing or doubled slash. */
export function joinPath(...segments: string[]) {
  const joinedPath = segments.reduce((left, right) => {
    if (!right) return left
    return left.replace(/(?<!\/)\/+$/u, '') + '/' + right.replace(/^\/+/u, '')
  }, '')
  return joinedPath || '/'
}

/** Keep a literal path only when it is safe to publish and holds no placeholder to be resolved. */
export function publishablePath(path: string) {
  if (path.includes('$' + '{')) return undefined
  return navigationPath(path)
}
