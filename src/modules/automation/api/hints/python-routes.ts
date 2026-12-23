import { literalString, splitTop, type Token } from './lexer.js'
import { type Call, type LogicalLine, parseCall, type PythonFunction } from './python-model.js'
import { type Mount, mount, type Project, type RouterModule } from './python-routers.js'
import { joinPath, publishablePath, routeHint } from './route-path.js'
import type { RouteHint } from './types.js'

const verbs = new Set(['get', 'put', 'post', 'delete', 'patch', 'head', 'options', 'trace'])

export interface PythonHandler {
  fn: PythonFunction
  routes: RouteHint[]
}

function declaredVerbs(method: string, call: Call): (string | null)[] {
  if (verbs.has(method)) return [method.toUpperCase()]
  const declared = call.keywords.get('methods')
  if (!declared) return ['GET']
  const open = declared[0]?.text
  const items = open === '[' || open === '{' || open === '(' ? declared.slice(1, -1) : []
  const names = splitTop(items, ',').map((part) => literalString(part)?.toUpperCase())
  return names.length ? names.map((name) => name ?? null) : [null]
}

interface Draft {
  sourceId: string
  line: number
  handler: string
  verb: string | null
  declared: string | undefined
  mounted: Mount
}

function route(draft: Draft): RouteHint {
  const { declared, mounted, verb } = draft
  const local = declared === undefined ? undefined : publishablePath(joinPath(declared))
  const full =
    local && 'prefix' in mounted
      ? publishablePath(mounted.prefix ? joinPath(mounted.prefix, declared ?? '') : local)
      : undefined
  return routeHint({
    sourceId: draft.sourceId,
    line: draft.line,
    framework: 'fastapi',
    handler: draft.handler,
    verb,
    declared: declared ?? null,
    local,
    full,
    blockers: [
      declared === undefined ? 'non-literal-path' : null,
      local === undefined ? 'unsafe-path' : null,
      'reason' in mounted ? mounted.reason : null,
      full === undefined ? 'unsafe-path' : null,
    ],
  })
}

function pathTokens(call: Call): Token[] {
  return call.positional[0] ?? call.keywords.get('path') ?? []
}

function isRouterName(module: RouterModule, name: string) {
  return module.routers.has(name) || name === 'app' || /router$/iu.test(name)
}

function decoratorRoutes(
  state: Project,
  module: RouterModule,
  decorator: LogicalLine,
  handler: string,
) {
  const call = parseCall(decorator.tokens.slice(1))
  const [router = '', method = '', ...rest] = call?.callee.split('.') ?? []
  if (!call || rest.length || !(verbs.has(method) || method === 'api_route')) return []
  if (!isRouterName(module, router)) return []
  const base = {
    sourceId: module.sourceId,
    line: decorator.tokens[0]?.line ?? 1,
    handler,
    declared: literalString(pathTokens(call)),
    mounted: mount(state, module, router),
  }
  return declaredVerbs(method, call)
    .slice(0, 10)
    .map((verb) => route({ ...base, verb }))
}

/** Read FastAPI decorators and join them with the prefixes that literals can prove. */
export function fastapiRoutes(state: Project, module: RouterModule): PythonHandler[] {
  return module.source.functions.flatMap((fn) => {
    const routes = fn.decorators.flatMap((decorator) =>
      decoratorRoutes(state, module, decorator, fn.name),
    )
    return routes.length ? [{ fn, routes }] : []
  })
}
