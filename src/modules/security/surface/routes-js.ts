import type { RouteInfo, SourceFile } from './types.js'

const AUTH_WORD =
  /\b\w*(?:auth|jwt|token|session|passport|guard|protect|require|ensure|verify|login|permission|role|admin|acl|can|policy|scope|apikey|bearer)\w*\b/gi
const NOT_AUTH =
  /^(?:req|request|res|response|next|async|function|return|function|await|const|let)$/i
const ROUTE_CALL =
  /\b([A-Za-z_$][\w$]*)\.(get|post|put|patch|delete|all|options|head)\(\s*(['"`])((?:\/|\*)[^'"`]*)\3(.*)$/
const MOUNT_CALL =
  /\.(?:use|register)\(\s*(?:(['"`])(\/[^'"`]*)\1\s*,\s*)?([\w.$]+)(?:\s*,\s*\{[^}]*prefix\s*:\s*(['"`])([^'"`]*)\4)?/
const NOT_ROUTER =
  /^(?:axios|http|https|got|superagent|supertest|request|cy|page|client|agent|fetch|res|req|headers|params|searchParams|map|cache|store|storage|localStorage|sessionStorage|config|env|process|window|document|URLSearchParams|formData|form|data|Reflect|Object|Promise|window|navigator|history|location|ctx\.request)$/
const HANDLER_HINT =
  /(?:\(\s*(?:req|request|ctx|c|context|event|reply|res)\b|\b(?:req|ctx|reply),|=>|function|async\b|,\s*[A-Za-z_$][\w$.]*\s*\)?\s*;?\s*$|,\s*$|\(\s*$)/

export interface Mount {
  ident: string
  prefix: string
}

function markers(text: string): string[] {
  const found = new Set<string>()
  for (const [word] of text.matchAll(AUTH_WORD)) if (!NOT_AUTH.test(word)) found.add(word)
  return [...found].slice(0, 4)
}

function handlerOf(rest: string): string {
  const named = /,\s*([A-Za-z_$][\w$.]*)\s*\)?\s*;?\s*$/.exec(rest)
  return named?.[1] ?? 'inline'
}

function routeLine(file: SourceFile, index: number): string {
  const line = file.lines[index] ?? ''
  if (!/\.(?:get|post|put|patch|delete|all|options|head)\(\s*$/.test(line)) return line.trim()
  return (line + ' ' + (file.lines[index + 1] ?? '').trim()).trim()
}

function mountOf(raw: string, fileAuth: Set<string>): Mount | undefined {
  const mount = MOUNT_CALL.exec(raw)
  if (!mount?.[3] || ROUTE_CALL.test(raw)) return undefined
  const found = markers(mount[3])
  if (!mount[2]) found.forEach((word) => fileAuth.add('use:' + word))
  const prefix = mount[2] ?? mount[5]
  return prefix ? { ident: mount[3].split('.').pop() ?? mount[3], prefix } : undefined
}

function looksLikeRoute(file: SourceFile, index: number, rest: string): boolean {
  const raw = file.lines[index] ?? ''
  const tail = rest + ' ' + (file.lines[index + 1] ?? '') + ' ' + (file.lines[index + 2] ?? '')
  const handler = HANDLER_HINT.test(rest) || HANDLER_HINT.test(tail)
  return handler && !/^\s*(?:await|return)\b|\.then\(|\)\s*\.(?:then|catch)/.test(raw)
}

function expressRoute(
  file: SourceFile,
  index: number,
  fileAuth: Set<string>,
): RouteInfo | undefined {
  const match = ROUTE_CALL.exec(routeLine(file, index))
  if (!match || NOT_ROUTER.test(match[1] ?? '')) return undefined
  const rest = match[5] ?? ''
  if (!looksLikeRoute(file, index, rest)) return undefined
  return {
    method: (match[2] ?? 'get').toUpperCase(),
    path: match[4] ?? '/',
    file: file.path,
    line: index + 1,
    handler: handlerOf(rest),
    auth: [...new Set([...markers(rest.split('=>')[0] ?? rest), ...fileAuth])],
    framework: 'express-like',
  }
}

function expressRoutes(file: SourceFile): { routes: RouteInfo[]; mounts: Mount[] } {
  const routes: RouteInfo[] = []
  const mounts: Mount[] = []
  const fileAuth = new Set<string>()
  file.lines.forEach((raw, index) => {
    const mount = mountOf(raw, fileAuth)
    if (mount) mounts.push(mount)
    const route = expressRoute(file, index, fileAuth)
    if (route) routes.push(route)
  })
  return { routes, mounts }
}

function fastifyRoutes(file: SourceFile): RouteInfo[] {
  const routes: RouteInfo[] = []
  file.lines.forEach((line, index) => {
    if (!/\.route\(\s*\{/.test(line)) return
    const block = file.lines.slice(index, index + 14).join(' ')
    const method = /method\s*:\s*\[?\s*['"]([A-Za-z]+)['"]/.exec(block)?.[1]
    const url = /url\s*:\s*['"`]([^'"`]+)['"`]/.exec(block)?.[1]
    if (!method || !url) return
    const hook = /(?:preHandler|onRequest|preValidation)\s*:\s*([^,}]+)/.exec(block)?.[1] ?? ''
    routes.push({
      method: method.toUpperCase(),
      path: url,
      file: file.path,
      line: index + 1,
      handler: /handler\s*:\s*([\w.$]+)/.exec(block)?.[1] ?? 'inline',
      auth: markers(hook),
      framework: 'fastify',
    })
  })
  return routes
}

const NEST_METHOD = /@(Get|Post|Put|Patch|Delete|All|Options|Head)\(\s*(?:['"`]([^'"`]*)['"`])?/
const NEST_AUTH =
  /@(?:UseGuards|Roles|Public|Auth|ApiBearerAuth|Permissions|Authorize|Scopes|SkipAuth|AllowAnonymous|RequirePermission)\w*(?:\(([^)]*)\))?/g

function nestRoutes(file: SourceFile): RouteInfo[] {
  const routes: RouteInfo[] = []
  let prefix = ''
  let classAuth: string[] = []
  file.lines.forEach((line, index) => {
    const controller = /@Controller\(\s*(?:\{[^}]*path\s*:\s*)?(?:['"`]([^'"`]*)['"`])?/.exec(line)
    if (controller) {
      prefix = controller[1] ? '/' + controller[1].replace(/^\//, '') : ''
      classAuth = [
        ...file.lines
          .slice(Math.max(0, index - 4), index + 1)
          .join(' ')
          .matchAll(NEST_AUTH),
      ].map((found) => found[0].slice(0, 40))
    }
    const method = NEST_METHOD.exec(line)
    if (!method) return
    const around = file.lines.slice(Math.max(0, index - 4), index + 4).join(' ')
    const handler = file.lines
      .slice(index, index + 8)
      .map((next) => /^\s*(?:public\s+|async\s+)*(\w+)\s*\(/.exec(next)?.[1])
      .find((name) => name && !/^(?:Get|Post|Put|Patch|Delete|Body|Param|Query)$/.test(name))
    routes.push({
      method: (method[1] ?? 'GET').toUpperCase(),
      path: prefix + (method[2] ? '/' + method[2].replace(/^\//, '') : ''),
      file: file.path,
      line: index + 1,
      handler: handler ?? 'inline',
      auth: [
        ...new Set([
          ...classAuth,
          ...[...around.matchAll(NEST_AUTH)].map((found) => found[0].slice(0, 40)),
        ]),
      ],
      framework: 'nest',
    })
  })
  return routes
}

function nextPath(path: string): string | undefined {
  const api = /(?:^|\/)pages\/api\/(.+)\.(?:t|j)sx?$/.exec(path)
  const app = /(?:^|\/)app\/(.*)\/?route\.(?:t|j)sx?$/.exec(path)
  const raw = api ? 'api/' + api[1] : app ? app[1] : undefined
  if (raw === undefined) return undefined
  return (
    '/' +
    raw
      .replace(/\/index$/, '')
      .replace(/\[\.\.\.(\w+)\]/g, '*$1')
      .replace(/\[(\w+)\]/g, ':$1')
      .replace(/\/$/, '')
  )
}

function nextRoutes(file: SourceFile): RouteInfo[] {
  const path = nextPath(file.path)
  if (!path) return []
  const exported = [
    ...file.text.matchAll(
      /export\s+(?:async\s+)?(?:function|const)\s+(GET|POST|PUT|PATCH|DELETE|OPTIONS|HEAD)\b/g,
    ),
  ]
  const auth =
    /(?:getServerSession|getToken|withAuth|requireAuth|auth\(\)|getSession|currentUser|verifyJwt|clerk|authOptions)/.test(
      file.text,
    )
      ? ['sessão verificada']
      : []
  const methods = exported.length ? exported.map((found) => found[1] ?? 'GET') : ['ANY']
  return methods.map((method, order) => ({
    method,
    path,
    file: file.path,
    line: Math.max(
      1,
      exported[order]?.index ? file.text.slice(0, exported[order].index).split('\n').length : 1,
    ),
    handler: 'default',
    auth,
    framework: 'next',
  }))
}

/** Detect Express, Koa, Hono, Fastify, Nest and Next style routes in one JS or TS file. */
export function jsRoutes(file: SourceFile): { routes: RouteInfo[]; mounts: Mount[] } {
  const express = expressRoutes(file)
  return {
    routes: [...express.routes, ...fastifyRoutes(file), ...nestRoutes(file), ...nextRoutes(file)],
    mounts: express.mounts,
  }
}

/** Map imported identifiers to the module they come from, to attach mount prefixes to router files. */
export function importedModules(file: SourceFile): Map<string, string> {
  const result = new Map<string, string>()
  const patterns = [
    /import\s+(?:\*\s+as\s+)?(\w+)\s+from\s+['"]([^'"]+)['"]/g,
    /import\s+\{\s*(\w+)(?:\s+as\s+\w+)?\s*\}\s+from\s+['"]([^'"]+)['"]/g,
    /(?:const|let|var)\s+(\w+)\s*=\s*require\(\s*['"]([^'"]+)['"]\s*\)/g,
  ]
  for (const pattern of patterns)
    for (const match of file.text.matchAll(pattern))
      if (match[1] && match[2]) result.set(match[1], match[2])
  return result
}
