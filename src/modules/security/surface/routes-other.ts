import type { RouteInfo, SourceFile } from './types.js'

const SPRING =
  /@(Get|Post|Put|Patch|Delete|Request)Mapping\(\s*(?:(?:value|path)\s*=\s*)?\{?\s*(?:"([^"]*)")?/
const SPRING_AUTH =
  /@(?:PreAuthorize|Secured|RolesAllowed|PermitAll|Authorize|RequiresPermissions)\w*(?:\([^)]*\))?/g
const GO_ROUTE =
  /\b(?:\w+)\.(GET|POST|PUT|PATCH|DELETE|Handle|HandleFunc|Get|Post|Put|Patch|Delete|Any)\(\s*"(\/[^"]*)"\s*,\s*([\w.]+)/
const LARAVEL =
  /Route::(get|post|put|patch|delete|any|resource|apiResource)\(\s*['"]([^'"]+)['"]\s*(?:,\s*([^)]*))?/
const RAILS =
  /^\s*(get|post|put|patch|delete|match|resources?)\s+['":]([\w/:.-]+)['"]?(?:.*?to:\s*['"]([^'"]+)['"])?/
const DOTNET = /\[(Http(?:Get|Post|Put|Patch|Delete))(?:\(\s*"([^"]*)"\s*\))?\]/
const GENERIC_AUTH =
  /\b\w*(?:auth|authorize|login|jwt|guard|middleware|permission|role|admin)\w*\b/gi

function around(file: SourceFile, index: number, before: number, after: number) {
  return file.lines.slice(Math.max(0, index - before), index + after).join(' ')
}

function authIn(text: string, rx: RegExp): string[] {
  return [...new Set([...text.matchAll(rx)].map((found) => found[0].slice(0, 40)))].slice(0, 4)
}

function springRoutes(file: SourceFile): RouteInfo[] {
  const routes: RouteInfo[] = []
  let prefix = ''
  file.lines.forEach((line, index) => {
    const mapping = SPRING.exec(line)
    if (!mapping) return
    const isClass = /\bclass\b/.test(file.lines.slice(index + 1, index + 4).join(' '))
    if (isClass) {
      prefix = mapping[2] ?? ''
      return
    }
    routes.push({
      method: mapping[1] === 'Request' ? 'ANY' : (mapping[1] ?? 'GET').toUpperCase(),
      path: prefix + (mapping[2] ?? ''),
      file: file.path,
      line: index + 1,
      handler:
        /\b(\w+)\s*\(/.exec(file.lines.slice(index + 1, index + 5).join(' '))?.[1] ??
        'desconhecido',
      auth: authIn(around(file, index, 4, 1), SPRING_AUTH),
      framework: 'spring',
    })
  })
  return routes
}

function nextMethodName(file: SourceFile, index: number): string {
  return /\b(\w+)\s*\(/.exec(file.lines[index + 1] ?? '')?.[1] ?? 'desconhecido'
}

function normaliseVerb(verb: string): string {
  return verb
    .replace(/^Http/, '')
    .toUpperCase()
    .replace(/^HANDLE(?:FUNC)?$/, 'ANY')
}

function routeFromLine(file: SourceFile, index: number): RouteInfo | undefined {
  const line = file.lines[index] ?? ''
  const dotnet = DOTNET.exec(line)
  const found = dotnet ?? GO_ROUTE.exec(line) ?? LARAVEL.exec(line) ?? RAILS.exec(line)
  if (!found) return undefined
  const [, verb = 'ANY', path = '/', handler = 'inline'] = found
  const method = normaliseVerb(verb)
  const scope = dotnet ? around(file, index, 5, 1) : line
  return {
    method,
    path: path.startsWith('/') ? path : '/' + path,
    file: file.path,
    line: index + 1,
    handler: dotnet ? nextMethodName(file, index) : handler,
    auth: authIn(scope, GENERIC_AUTH),
    framework: file.lang,
  }
}

function patternRoutes(file: SourceFile): RouteInfo[] {
  return file.lines.flatMap((_line, index) => routeFromLine(file, index) ?? [])
}

/** Detect Spring, Go, Laravel, Rails and ASP.NET routes with a few generic patterns. */
export function otherRoutes(file: SourceFile): RouteInfo[] {
  if (file.lang === 'java') return springRoutes(file)
  if (['go', 'php', 'rb', 'cs'].includes(file.lang)) return patternRoutes(file)
  return []
}
