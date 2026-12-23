import type { InventorySource } from '../../../product-map/inventory/types.js'
import { parseJava } from './java-model.js'
import { springRoutes } from './java-routes.js'
import { javaValidators } from './java-validators.js'
import { parsePython } from './python-model.js'
import { project, routerModule } from './python-routers.js'
import { fastapiRoutes } from './python-routes.js'
import { pythonValidators } from './python-validators.js'
import type { RouteHint, SourceHints, ValidatorHint } from './types.js'

export type { RouteHint, ValidatorHint } from './types.js'

export const maxRoutes = 500
export const maxValidators = 1000
const maxSourceBytes = 1024 * 1024

const limitations = [
  'Hints come from literal Java and Python patterns. No code runs and nothing is fetched.',
  'A hint is unreviewed: it is not a product rule, an accepted value or an expected result.',
  'Server context paths, proxies, inheritance, constants, type aliases and runtime registration may change or hide routes and constraints.',
]

function javaHints(source: InventorySource): SourceHints {
  const parsed = parseJava(source.content)
  const handlers = springRoutes(source.id, parsed)
  return {
    routes: handlers.flatMap((handler) => handler.routes),
    validators: javaValidators(source.id, parsed, handlers),
  }
}

function pythonHints(sources: InventorySource[]): SourceHints[] {
  const modules = sources.map((source) =>
    routerModule(source.id, source.path ?? '', parsePython(source.content)),
  )
  const state = project(modules)
  return modules.map((module) => {
    const handlers = fastapiRoutes(state, module)
    return {
      routes: handlers.flatMap((handler) => handler.routes),
      validators: pythonValidators(module.sourceId, module.source, handlers),
    }
  })
}

function language(source: InventorySource) {
  if (Buffer.byteLength(source.content) > maxSourceBytes) return undefined
  if (/\.java$/iu.test(source.path ?? '')) return 'java'
  return /\.py$/iu.test(source.path ?? '') ? 'python' : undefined
}

function ordered<T extends RouteHint | ValidatorHint>(hints: T[]) {
  return hints.sort((left, right) => {
    if (left.sourceId !== right.sourceId) return left.sourceId < right.sourceId ? -1 : 1
    return left.line - right.line
  })
}

/** Read route and validator hints from backend sources, with bounded and reported output. */
export function readCodeHints(sources: readonly InventorySource[]) {
  const backend = sources.filter((source) => source.kind === 'backend')
  const found = [
    ...backend.filter((source) => language(source) === 'java').map(javaHints),
    ...pythonHints(backend.filter((source) => language(source) === 'python')),
  ]
  const routes = ordered(found.flatMap((hints) => hints.routes))
  const validators = ordered(found.flatMap((hints) => hints.validators))
  return {
    routes: routes.slice(0, maxRoutes),
    validators: validators.slice(0, maxValidators),
    routesTruncated: routes.length > maxRoutes,
    validatorsTruncated: validators.length > maxValidators,
    unsupportedSources: backend
      .filter((source) => !language(source))
      .map((source) => source.id)
      .sort(),
    limitations: [...limitations],
  }
}
