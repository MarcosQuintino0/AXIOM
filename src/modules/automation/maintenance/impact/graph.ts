import { posix } from 'node:path'

import ts from 'typescript'

import { EXCLUDED_SOURCE_DIRECTORIES } from '../../adoption-layout.js'
import { calls, literal, syntax } from '../../standards/ast.js'
import { readText } from '../../standards/files.js'
import { safeEntry } from '../../toolkit/files.js'

export type Reach = 'direct' | 'transitive'

/** Static import graph of the suite, read as text and never executed. */
export interface Graph {
  /** Specs whose import closure contains the file, the spec itself included. */
  reach(file: string): Map<string, Reach>
  /** Specs whose closure has an import that static reading cannot follow. */
  incomplete: ReadonlySet<string>
}

interface Imports {
  /** Project files imported by one module. */
  files: string[]
  open: boolean
}

const CODE = ['.ts', '.tsx', '.mts', '.js', '.mjs']
const EMITTED: Record<string, string[]> = { '.js': ['.ts', '.tsx'], '.mjs': ['.mts'] }

/** Read a link or a forbidden path as absence, so that the caller reports an open import. */
function entry(project: string, file: string) {
  try {
    return safeEntry(project, file)
  } catch (error) {
    if (!(error instanceof Error)) throw error
    return undefined
  }
}

function candidates(path: string) {
  const extension = posix.extname(path)
  const stem = path.slice(0, path.length - extension.length)
  const emitted = (EMITTED[extension] ?? []).map((item) => stem + item)
  const added = CODE.flatMap((item) => [path + item, path + '/index' + item])
  return [path, ...emitted, ...added]
}

function resolveRelative(project: string, importer: string, specifier: string) {
  const path = posix.join(posix.dirname(importer), specifier)
  const unsafe = path
    .split('/')
    .some((part) => part === '..' || EXCLUDED_SOURCE_DIRECTORIES.has(part.toLowerCase()))
  if (unsafe || specifier.includes('\\')) return undefined
  return candidates(path).find((file) => entry(project, file)?.isFile())
}

/** A bare specifier that looks like a path alias of the project cannot be followed. */
function looksLocal(project: string, specifier: string) {
  if (/^(?:#|~|@\/|\/)/u.test(specifier)) return true
  const [first = ''] = specifier.split('/')
  if (first.includes(':') || EXCLUDED_SOURCE_DIRECTORIES.has(first.toLowerCase())) return false
  return entry(project, first)?.isDirectory() === true
}

function declaredSpecifier(statement: ts.Statement) {
  if (ts.isImportDeclaration(statement) || ts.isExportDeclaration(statement))
    return statement.moduleSpecifier
  if (!ts.isImportEqualsDeclaration(statement)) return undefined
  const reference = statement.moduleReference
  return ts.isExternalModuleReference(reference) ? reference.expression : undefined
}

function specifiers(source: ts.SourceFile) {
  const found: (string | undefined)[] = []
  for (const statement of source.statements) {
    const specifier = declaredSpecifier(statement)
    if (specifier) found.push(literal(specifier))
  }
  for (const call of calls(source)) {
    const callee = call.expression
    const loads =
      callee.kind === ts.SyntaxKind.ImportKeyword ||
      (ts.isIdentifier(callee) && callee.text === 'require')
    if (loads) found.push(literal(call.arguments[0]))
  }
  return found
}

function sourceText(project: string, file: string) {
  try {
    return readText(project, file)
  } catch (error) {
    if (!(error instanceof Error)) throw error
    return undefined
  }
}

function importsOf(project: string, file: string): Imports {
  if (!CODE.includes(posix.extname(file))) return { files: [], open: false }
  const text = sourceText(project, file)
  if (text === undefined) return { files: [], open: true }
  const parsed = syntax({ file, text })
  const result: Imports = { files: [], open: parsed.diagnostics.length > 0 }
  for (const specifier of specifiers(parsed.source)) {
    if (specifier === undefined) result.open = true
    else if (/^\.\.?(?:\/|$)/u.test(specifier)) {
      const target = resolveRelative(project, file, specifier)
      if (target) result.files.push(target)
      else result.open = true
    } else if (looksLocal(project, specifier)) result.open = true
  }
  return result
}

function closure(spec: string, load: (file: string) => Imports) {
  const seen = new Set([spec])
  let open = false
  for (const file of seen) {
    const imports = load(file)
    open ||= imports.open
    for (const target of imports.files) seen.add(target)
  }
  return { files: seen, open }
}

/** Follow the relative static imports of every spec, safely through cycles, inside the project. */
export function buildGraph(project: string, specs: readonly string[]): Graph {
  const cache = new Map<string, Imports>()
  const load = (file: string) => {
    const imports = cache.get(file) ?? importsOf(project, file)
    cache.set(file, imports)
    return imports
  }
  const reached = new Map<string, Map<string, Reach>>()
  const incomplete = new Set<string>()
  for (const spec of specs) {
    const { files, open } = closure(spec, load)
    if (open) incomplete.add(spec)
    const direct = new Set([spec, ...load(spec).files])
    for (const file of files) {
      const bySpec = reached.get(file) ?? new Map<string, Reach>()
      bySpec.set(spec, direct.has(file) ? 'direct' : 'transitive')
      reached.set(file, bySpec)
    }
  }
  return { reach: (file) => reached.get(file) ?? new Map(), incomplete }
}
