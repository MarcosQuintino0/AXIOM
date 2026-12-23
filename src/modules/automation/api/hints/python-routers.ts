import { joined, literalString, type Token } from './lexer.js'
import { type Call, type LogicalLine, parseCall, type PythonSource } from './python-model.js'
import { joinPath } from './route-path.js'

export interface Router {
  kind: 'app' | 'router'
  prefix: string | null
  redefined: boolean
}

export interface Include {
  parent: string
  target: string | null
  prefix: string | null
  nested: boolean
}

interface Imported {
  module: string
  name: string
}

export interface RouterModule {
  sourceId: string
  stem: string
  routers: Map<string, Router>
  includes: Include[]
  imports: Map<string, Imported>
  source: PythonSource
}

export type Mount = { prefix: string } | { reason: string }

export interface Project {
  modules: RouterModule[]
  dynamic: boolean
}

function literalPrefix(call: Call) {
  const declared = call.keywords.get('prefix')
  if (call.spread) return null
  return declared ? (literalString(declared) ?? null) : ''
}

function readRouter(line: LogicalLine, routers: Map<string, Router>) {
  const [name, equals] = line.tokens
  if (name?.type !== 'name' || equals?.text !== '=') return
  const call = parseCall(line.tokens.slice(2))
  const callee = call?.callee.split('.').at(-1)
  if (!call || (callee !== 'APIRouter' && callee !== 'FastAPI')) return
  const kind = callee === 'FastAPI' ? 'app' : 'router'
  const redefined = routers.has(name.text)
  routers.set(name.text, { kind, prefix: literalPrefix(call), redefined })
}

function dottedName(tokens: Token[] | undefined) {
  const dotted = tokens?.every((token, index) =>
    index % 2 ? token.text === '.' : token.type === 'name',
  )
  return tokens && dotted ? joined(tokens) : null
}

function readInclude(line: LogicalLine): Include | undefined {
  const call = parseCall(line.tokens)
  const parts = call?.callee.split('.') ?? []
  if (!call || parts.at(-1) !== 'include_router' || parts.length < 2) return undefined
  return {
    parent: parts.slice(0, -1).join('.'),
    target: dottedName(call.positional[0] ?? call.keywords.get('router')),
    prefix: literalPrefix(call),
    nested: line.indent > 0,
  }
}

function readImport(line: LogicalLine, imports: Map<string, Imported>) {
  const words = line.tokens.map((token) => token.text).filter((text) => !['(', ')'].includes(text))
  const from = words[0] === 'from'
  const start = words.indexOf('import')
  if (start < 0 || (!from && words[0] !== 'import')) return
  const module = from
    ? (words
        .slice(1, start)
        .filter((word) => word !== '.')
        .at(-1) ?? '')
    : ''
  const clauses = words.slice(start + 1).join(' ')
  for (const clause of clauses.split(',')) {
    const { alias, name } = importClause(clause, from)
    imports.set(alias, { module, name })
  }
}

/** Name what one import clause binds: `import a.b` binds `a`, `from a import b` binds `b`. */
function importClause(clause: string, from: boolean) {
  const [target = '', renamed] = clause.split(' as ')
  const path = target.split(' ').filter((part) => part && part !== '.')
  const name = path.at(-1) ?? ''
  const bound = from ? name : (path[0] ?? '')
  return { alias: renamed?.trim() ?? bound, name }
}

function moduleStem(path: string) {
  const names = path.split(/[\\/]/u)
  const file = (names.at(-1) ?? '').replace(/\.py$/iu, '')
  return file === '__init__' ? (names.at(-2) ?? file) : file
}

/** Collect the routers, inclusions and imports that one Python source declares. */
export function routerModule(sourceId: string, path: string, source: PythonSource) {
  const module: RouterModule = {
    sourceId,
    stem: moduleStem(path),
    routers: new Map(),
    includes: [],
    imports: new Map(),
    source,
  }
  for (const line of source.lines) {
    readRouter(line, module.routers)
    readImport(line, module.imports)
    const include = readInclude(line)
    if (include) module.includes.push(include)
  }
  return module
}

function isDynamic(module: RouterModule, include: Include) {
  if (include.target === null) return true
  const root = include.target.split('.')[0] ?? ''
  return !module.routers.has(root) && !module.imports.has(root)
}

/** Group modules and remember whether any inclusion cannot be attributed to a literal router. */
export function project(modules: RouterModule[]): Project {
  const dynamic = modules.some((module) =>
    module.includes.some((include) => isDynamic(module, include)),
  )
  return { modules, dynamic }
}

function refersTo(from: RouterModule, include: Include, owner: RouterModule, router: string) {
  const parts = include.target?.split('.') ?? []
  if (parts.length === 1) {
    const local = parts[0] ?? ''
    const imported = from.imports.get(local)
    return !from.routers.has(local) && imported?.name === router && imported.module === owner.stem
  }
  const holder = parts.at(-2) ?? ''
  return parts.at(-1) === router && (from.imports.get(holder)?.name ?? holder) === owner.stem
}

function inclusions(state: Project, owner: RouterModule, router: string) {
  const local = owner.includes.filter((include) => include.target === router)
  const external = state.modules
    .filter((module) => module !== owner)
    .flatMap((module) =>
      module.includes.filter((include) => refersTo(module, include, owner, router)),
    )
  return { local, external }
}

type Inclusion = { reason: string } | { include: Include; prefix: string }

function singleInclusion(state: Project, owner: RouterModule, name: string): Inclusion {
  if (state.dynamic) return { reason: 'dynamic-include-present' }
  const { local, external } = inclusions(state, owner, name)
  const total = local.length + external.length
  if (total === 0) return { reason: 'include-not-found' }
  if (total > 1) return { reason: 'multiple-includes' }
  const [include] = local
  if (!include) return { reason: 'cross-file-include' }
  if (include.nested) return { reason: 'nested-include' }
  return include.prefix === null
    ? { reason: 'non-literal-include-prefix' }
    : { include, prefix: include.prefix }
}

/** Prove the full mount prefix of a router, or explain why it cannot be proven. */
export function mount(
  state: Project,
  owner: RouterModule,
  name: string,
  seen = new Set<string>(),
): Mount {
  const router = owner.routers.get(name)
  if (!router) return { reason: 'router-declared-elsewhere' }
  if (router.redefined) return { reason: 'router-redefined' }
  if (router.kind === 'app') return { prefix: '' }
  if (router.prefix === null) return { reason: 'non-literal-router-prefix' }
  if (seen.has(name) || seen.size >= 5) return { reason: 'include-cycle' }
  seen.add(name)
  const found = singleInclusion(state, owner, name)
  if (!('include' in found)) return { reason: found.reason }
  const parent = mount(state, owner, found.include.parent, seen)
  if ('reason' in parent) return parent
  return { prefix: joinedPrefix(parent.prefix, found.prefix, router.prefix) }
}

function joinedPrefix(...segments: string[]) {
  const full = joinPath(...segments)
  return full === '/' && segments.every((segment) => !segment) ? '' : full
}
