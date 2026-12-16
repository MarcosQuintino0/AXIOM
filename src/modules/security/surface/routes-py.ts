import type { RouteInfo, SourceFile } from './types.js'

const DECORATOR =
  /^\s*@(\w+)\.(route|get|post|put|patch|delete|options|head|websocket|api_route)\(\s*(?:rule\s*=\s*)?(?:r?['"]([^'"]*)['"])?(.*)$/
const AUTH =
  /(?:login_required|jwt_required|token_required|auth\w*|permission\w*|roles?_required|admin_required|require\w*|Depends\(\s*([\w.]+)|Security\(|IsAuthenticated|IsAdminUser|@staff_member_required|@user_passes_test|@api_key|@verify\w*)/g
const PUBLIC_HINT = /(?:AllowAny|@public|@csrf_exempt|permission_classes\s*=\s*\[\s*\])/
const URL_PATTERN =
  /\b(?:re_)?path\(\s*r?['"]([^'"]*)['"]\s*,\s*([\w.()]+?)(?:\.as_view\(\))?\s*[,)]/
const VIEWSET = /\.register\(\s*r?['"]([^'"]+)['"]\s*,\s*([\w.]+)/
const CONTAINERS = /(\w+)\s*=\s*(?:APIRouter|Blueprint|Router|Namespace)\(([^)]*)\)/g

function authMarkers(text: string): string[] {
  const found = new Set<string>()
  for (const match of text.matchAll(AUTH))
    found.add(match[1] ? 'Depends(' + match[1] + ')' : match[0].replace(/\($/, ''))
  if (PUBLIC_HINT.test(text)) found.add('público explícito')
  return [...found].slice(0, 4)
}

function prefixes(file: SourceFile): Map<string, string> {
  const result = new Map<string, string>()
  for (const match of file.text.matchAll(CONTAINERS)) {
    const prefix = /(?:prefix|url_prefix|path)\s*=\s*['"]([^'"]*)['"]/.exec(match[2] ?? '')?.[1]
    if (match[1]) result.set(match[1], prefix ?? '')
  }
  return result
}

function methodsOf(verb: string, rest: string): string[] {
  if (verb !== 'route' && verb !== 'api_route') return [verb.toUpperCase()]
  const listed = /methods\s*=\s*[[(]([^\])]*)[\])]/.exec(rest)?.[1]
  const names = listed
    ? [...listed.matchAll(/['"](\w+)['"]/g)].map((found) => found[1]!.toUpperCase())
    : []
  return names.length ? names : ['GET']
}

function definition(file: SourceFile, from: number) {
  const names = file.lines.slice(from + 1, from + 12)
  const offset = names.findIndex((line) => /^\s*(?:async\s+)?def\s+\w+/.test(line))
  if (offset < 0) return { handler: 'desconhecido', signature: '', decorators: '' }
  const handler = /def\s+(\w+)/.exec(names[offset] ?? '')?.[1] ?? 'desconhecido'
  return {
    handler,
    decorators: names.slice(0, offset).join(' '),
    signature:
      file.lines
        .slice(from + 1 + offset, from + 5 + offset)
        .join(' ')
        .split('):')[0] ?? '',
  }
}

function decoratedRoutes(file: SourceFile): RouteInfo[] {
  const containers = prefixes(file)
  const routes: RouteInfo[] = []
  file.lines.forEach((line, index) => {
    const match = DECORATOR.exec(line)
    if (!match || !match[1] || !match[2]) return
    const above = file.lines
      .slice(Math.max(0, index - 4), index)
      .filter((item) => /^\s*@/.test(item))
      .join(' ')
    const { handler, signature, decorators } = definition(file, index)
    const auth = authMarkers([above, decorators, match[4] ?? '', signature].join(' '))
    for (const method of methodsOf(match[2], match[4] ?? ''))
      routes.push({
        method,
        path: (containers.get(match[1]) ?? '') + (match[3] ?? ''),
        file: file.path,
        line: index + 1,
        handler,
        auth,
        framework: 'flask/fastapi',
      })
  })
  return routes
}

function djangoRoutes(file: SourceFile): RouteInfo[] {
  const routes: RouteInfo[] = []
  file.lines.forEach((line, index) => {
    const url = URL_PATTERN.exec(line)
    const registered = VIEWSET.exec(line)
    const [path, handler] = url
      ? [url[1], url[2]]
      : registered
        ? [registered[1], registered[2]]
        : []
    if (path === undefined || !handler) return
    routes.push({
      method: 'ANY',
      path: '/' + path.replace(/^\^|\$$/g, '').replace(/<(?:\w+:)?(\w+)>/g, ':$1'),
      file: file.path,
      line: index + 1,
      handler,
      auth: authMarkers(line.replace(handler, '')),
      framework: 'django',
    })
  })
  return routes
}

/** Detect Flask, FastAPI and Django routes with their decorators or dependencies. */
export function pyRoutes(file: SourceFile): RouteInfo[] {
  const urlFile =
    /(?:^|\/)(?:urls|routers?|routes)\.py$/.test(file.path) || file.text.includes('urlpatterns')
  return [...decoratedRoutes(file), ...(urlFile ? djangoRoutes(file) : [])]
}
