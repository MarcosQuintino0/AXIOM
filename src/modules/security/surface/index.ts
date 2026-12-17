import { existsSync } from 'node:fs'
import { resolve } from 'node:path'

import { dependencyInfo } from './deps.js'
import { graphqlOps } from './graphql.js'
import { rankFiles, routeScore } from './rank.js'
import { importedModules, jsRoutes, type Mount } from './routes-js.js'
import { otherRoutes } from './routes-other.js'
import { pyRoutes } from './routes-py.js'
import { scanFile } from './scan.js'
import type { RouteInfo, SourceFile, SurfaceMap } from './types.js'
import { collectSources } from './walk.js'

interface ResolvedMount extends Mount {
  stem: string
}

const PY_MOUNT =
  /(?:include_router|register_blueprint|add_namespace)\(\s*([\w.]+)[^)]*?(?:prefix|url_prefix|path)\s*=\s*['"]([^'"]+)['"]/g

function stemOf(spec: string) {
  const parts = spec
    .replace(/\.\w+$/, '')
    .split('/')
    .filter((part) => part && part !== '.' && part !== '..')
  const last = parts.at(-1) ?? spec
  return last === 'index' ? (parts.at(-2) ?? last) : last
}

function fileStem(path: string) {
  return stemOf(path)
}

function mountsOf(file: SourceFile, jsMounts: Mount[]): ResolvedMount[] {
  const imports = file.lang === 'js' ? importedModules(file) : new Map<string, string>()
  const resolved = jsMounts.map((mount) => ({
    ...mount,
    stem: stemOf(imports.get(mount.ident) ?? mount.ident),
  }))
  if (file.lang !== 'py') return resolved
  const python = [...file.text.matchAll(PY_MOUNT)].map((match) => ({
    ident: match[1] ?? '',
    prefix: match[2] ?? '',
    stem: (match[1] ?? '').split('.')[0] ?? '',
  }))
  return [...resolved, ...python]
}

function applyMounts(routes: RouteInfo[], mounts: readonly ResolvedMount[]): RouteInfo[] {
  return routes.map((route) => {
    const mount = mounts.find((item) => item.stem === fileStem(route.file) && item.stem.length > 1)
    if (!mount || route.path.startsWith(mount.prefix)) return route
    return {
      ...route,
      path: mount.prefix.replace(/\/$/, '') + (route.path === '/' ? '' : route.path),
    }
  })
}

const NO_MOUNTS: Mount[] = []

function routesOf(file: SourceFile) {
  if (file.lang === 'js') return jsRoutes(file)
  if (file.lang === 'py') return { routes: pyRoutes(file), mounts: NO_MOUNTS }
  return { routes: otherRoutes(file), mounts: NO_MOUNTS }
}

function unique(routes: readonly RouteInfo[]): RouteInfo[] {
  const seen = new Set<string>()
  return routes.filter((route) => {
    const key = route.method + ' ' + route.path + ' ' + route.file
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

/** Build the attack-surface map from source folders. Deterministic and read-only. */
export function buildSurface(roots: readonly string[], cwd = process.cwd()): SurfaceMap {
  const started = Date.now()
  const collected = collectSources(roots, cwd)
  const controls: Record<string, number> = {}
  const languages: Record<string, number> = {}
  const rawRoutes: RouteInfo[] = []
  const mounts: ResolvedMount[] = []
  const sinks = []
  const graphql = []
  for (const file of collected.files) {
    languages[file.lang] = (languages[file.lang] ?? 0) + 1
    if (file.isTest) continue
    const found = routesOf(file)
    rawRoutes.push(...found.routes)
    mounts.push(...mountsOf(file, found.mounts))
    graphql.push(...graphqlOps(file))
    sinks.push(...scanFile(file, controls))
  }
  const routes = unique(applyMounts(rawRoutes, mounts)).sort(
    (a, b) => routeScore(b) - routeScore(a),
  )
  const exists = (path: string) => existsSync(resolve(cwd, path))
  return {
    files: collected.files.length,
    languages,
    routes,
    graphql,
    sinks: sinks.filter((hit) => hit.kind !== 'secret'),
    secrets: sinks.filter((hit) => hit.kind === 'secret'),
    dependencies: collected.manifests.map((item) => dependencyInfo(item.path, item.text, exists)),
    controls,
    ranked: rankFiles(routes, sinks),
    elapsedMs: Date.now() - started,
    truncated: collected.truncated,
  }
}
