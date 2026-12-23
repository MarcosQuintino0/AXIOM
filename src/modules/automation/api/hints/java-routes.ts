import type { Annotation, JavaClass, JavaMethod, JavaSource } from './java-model.js'
import { literalString, splitTop, type Token } from './lexer.js'
import { joinPath, publishablePath, routeHint } from './route-path.js'
import type { RouteHint } from './types.js'

const verbs = new Set(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'TRACE'])
const shortcuts = new Map([
  ['GetMapping', 'GET'],
  ['PostMapping', 'POST'],
  ['PutMapping', 'PUT'],
  ['PatchMapping', 'PATCH'],
  ['DeleteMapping', 'DELETE'],
])
const maxCombinations = 20

export interface JavaHandler {
  owner: JavaClass
  method: JavaMethod
  routes: RouteHint[]
}

function elements(tokens: Token[]) {
  return tokens[0]?.text === '{' ? splitTop(tokens.slice(1, -1), ',') : [tokens]
}

/** Read literal mapping paths, or nothing when any of them is computed. */
function mappingPaths(annotation: Annotation) {
  const value = annotation.args.get('value')
  const path = annotation.args.get('path')
  if (value && path) return undefined
  const declared = value ?? path
  if (!declared) return ['']
  const texts = elements(declared).map(literalString)
  const literal = texts.filter((text): text is string => text !== undefined)
  if (literal.length !== texts.length) return undefined
  return literal.length ? literal : ['']
}

function mappingVerbs(annotation: Annotation | undefined): (string | null)[] {
  const declared = annotation?.args.get('method')
  if (!declared) return []
  return elements(declared).map((part) => {
    const verb = part.at(-1)?.text ?? ''
    return verbs.has(verb) ? verb : null
  })
}

function ownerReason(owner: JavaClass, mapping: Annotation | undefined) {
  if (owner.annotations.some((annotation) => annotation.name === 'FeignClient'))
    return 'client-interface'
  if (!mapping && (owner.inherits || owner.isInterface)) return 'inherited-mapping-possible'
  return null
}

interface Draft {
  sourceId: string
  line: number
  handler: string
  verb: string | null
  suffix: string | null
  prefix: string | null
  reason: string | null
}

function route(draft: Draft): RouteHint {
  const { sourceId, line, handler, verb, suffix, prefix } = draft
  const full = suffix === null || prefix === null ? null : joinPath(prefix, suffix)
  const safe = full === null ? undefined : publishablePath(full)
  return routeHint({
    sourceId,
    line,
    framework: 'spring',
    handler,
    verb,
    declared: suffix,
    local: suffix === null ? undefined : publishablePath(joinPath(suffix)),
    full: safe,
    blockers: [
      draft.reason,
      suffix === null ? 'non-literal-path' : null,
      prefix === null ? 'non-literal-class-prefix' : null,
      safe === undefined ? 'unsafe-path' : null,
    ],
  })
}

function methodRoutes(sourceId: string, owner: JavaClass, method: JavaMethod) {
  const mapping = owner.annotations.find((annotation) => annotation.name === 'RequestMapping')
  const prefixes: (string | null)[] = (mapping ? mappingPaths(mapping) : ['']) ?? [null]
  return method.annotations.flatMap((annotation) => {
    const shortcut = shortcuts.get(annotation.name)
    if (!shortcut && annotation.name !== 'RequestMapping') return []
    const declared: (string | null)[] = shortcut ? [shortcut] : mappingVerbs(annotation)
    const inherited = declared.length ? declared : mappingVerbs(mapping)
    const chosen: (string | null)[] = inherited.length ? inherited : [null]
    const suffixes: (string | null)[] = mappingPaths(annotation) ?? [null]
    const combinations = chosen.flatMap((verb) =>
      prefixes.flatMap((prefix) => suffixes.map((suffix) => ({ verb, prefix, suffix }))),
    )
    const base = { sourceId, line: annotation.line, handler: method.name }
    const reason = ownerReason(owner, mapping)
    return combinations
      .slice(0, maxCombinations)
      .map((combination) => route({ ...base, ...combination, reason }))
  })
}

/** Join literal class and method mappings of a Spring source. */
export function springRoutes(sourceId: string, source: JavaSource): JavaHandler[] {
  return source.classes.flatMap((owner) =>
    owner.methods.flatMap((method) => {
      const routes = methodRoutes(sourceId, owner, method)
      return routes.length ? [{ owner, method, routes }] : []
    }),
  )
}
