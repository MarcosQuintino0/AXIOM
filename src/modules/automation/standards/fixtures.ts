import { posix } from 'node:path'

import ts from 'typescript'

import { EXCLUDED_SOURCE_DIRECTORIES } from '../adoption-layout.js'
import type { Profile } from '../project/input.js'
import { type Fixtures, members, type Syntax, syntax, unwrapped } from './ast.js'
import { dataModules } from './case-data.js'
import { readText } from './files.js'
import type { Source } from './model.js'
import { runnerPath } from './runner.js'

const PLAYWRIGHT = new Set(['@playwright/test', 'playwright/test'])

type Exports = Map<string, 'test' | 'expect'>

interface Module {
  parsed: Syntax
  profile: Profile
}

/** Accept `<trusted test>.extend(...)`, including chained extensions. */
function extendsTest(expression: ts.Expression, module: Module): boolean {
  const value = unwrapped(expression)
  if (!ts.isCallExpression(value)) return false
  const direct = runnerPath(value.expression, module.parsed.checker, module.profile)
  if (direct.name === 'test') return direct.names.length === 1 && direct.names[0] === 'extend'
  const { base, names } = members(value.expression)
  return names.length === 1 && names[0] === 'extend' && extendsTest(base, module)
}

function reassigned(name: ts.Identifier, { source, checker }: Syntax) {
  const binding = checker.getSymbolAtLocation(name)
  const pending: ts.Node[] = [source]
  for (let node = pending.pop(); node; node = pending.pop()) {
    if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
      node.operatorToken.kind <= ts.SyntaxKind.LastAssignment &&
      ts.isIdentifier(node.left) &&
      checker.getSymbolAtLocation(node.left) === binding
    )
      return true
    ts.forEachChild(node, (child) => {
      pending.push(child)
    })
  }
  return false
}

function hasModifier(node: ts.VariableStatement, kind: ts.SyntaxKind) {
  return node.modifiers?.some((modifier) => modifier.kind === kind) ?? false
}

/** Names of top-level constants bound exactly once to an extension of a trusted runner. */
function extendedConstants(statement: ts.VariableStatement, module: Module) {
  const { flags } = statement.declarationList
  if ((flags & ts.NodeFlags.BlockScoped) !== ts.NodeFlags.Const) return []
  if (hasModifier(statement, ts.SyntaxKind.DeclareKeyword)) return []
  return statement.declarationList.declarations.flatMap(({ name, initializer }) => {
    if (!ts.isIdentifier(name) || !initializer) return []
    const symbol = module.parsed.checker.getSymbolAtLocation(name)
    if (symbol?.declarations?.length !== 1) return []
    // An exported constant that reuses an import name gets its own symbol, so compare names too.
    if (imports(module.parsed.source).some((local) => local === name.text)) return []
    return extendsTest(initializer, module) && !reassigned(name, module.parsed) ? [name.text] : []
  })
}

function boundNames(bindings: ts.NamedImportBindings | undefined) {
  if (!bindings) return []
  if (ts.isNamespaceImport(bindings)) return [bindings.name.text]
  return bindings.elements.map((element) => element.name.text)
}

function imports(source: ts.SourceFile) {
  return source.statements.flatMap((statement) => {
    if (!ts.isImportDeclaration(statement)) return []
    const clause = statement.importClause
    const names = boundNames(clause?.namedBindings)
    return clause?.name ? [clause.name.text, ...names] : names
  })
}

function exportElements(statement: ts.ExportDeclaration) {
  const { exportClause, isTypeOnly } = statement
  if (isTypeOnly || !exportClause || !ts.isNamedExports(exportClause)) return []
  return exportClause.elements
    .filter((element) => !element.isTypeOnly)
    .map((element) => ({
      local: (element.propertyName ?? element.name).text,
      exported: element.name.text,
    }))
}

/** `export { local as name }` for a verified constant, or a direct Playwright `expect` re-export. */
function addExportList(statement: ts.ExportDeclaration, constants: Set<string>, found: Exports) {
  const from = statement.moduleSpecifier
  for (const { local, exported } of exportElements(statement)) {
    if (!from) {
      if (constants.has(local)) found.set(exported, 'test')
    } else if (local === 'expect' && ts.isStringLiteral(from) && PLAYWRIGHT.has(from.text)) {
      found.set(exported, 'expect')
    }
  }
}

function moduleExports(module: Module): Exports {
  const found: Exports = new Map()
  const constants = new Set<string>()
  const { statements } = module.parsed.source
  for (const statement of statements) {
    if (!ts.isVariableStatement(statement)) continue
    const names = extendedConstants(statement, module)
    for (const name of names) {
      constants.add(name)
      if (hasModifier(statement, ts.SyntaxKind.ExportKeyword)) found.set(name, 'test')
    }
  }
  for (const statement of statements)
    if (ts.isExportDeclaration(statement)) addExportList(statement, constants, found)
  return found
}

/** Map a relative `.ts` specifier to a project path, refusing escapes and generated directories. */
function modulePath(importer: string, specifier: string) {
  if (!/^\.\.?\//.test(specifier) || specifier.includes('\\')) return undefined
  if (!specifier.endsWith('.ts') || specifier.endsWith('.d.ts')) return undefined
  const path = posix.join(posix.dirname(importer), specifier)
  const unsafe = path
    .split('/')
    .some((part) => part === '..' || EXCLUDED_SOURCE_DIRECTORIES.has(part.toLowerCase()))
  return unsafe ? undefined : path
}

/** Read and analyse one module as text. Unreadable, linked or invalid modules export nothing. */
function inspectModule(project: string, file: string, profile: Profile): Exports {
  let text: string | undefined
  try {
    text = readText(project, file)
  } catch (error) {
    if (!(error instanceof Error)) throw error
  }
  const none: Exports = new Map()
  if (text === undefined) return none
  const parsed = syntax({ file, text })
  return parsed.diagnostics.length ? none : moduleExports({ parsed, profile })
}

function namedImports(source: ts.SourceFile) {
  return source.statements.flatMap((statement) => {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier))
      return []
    const clause = statement.importClause
    const named = clause?.namedBindings && ts.isNamedImports(clause.namedBindings)
    return named && !clause.isTypeOnly ? [statement.moduleSpecifier.text] : []
  })
}

/**
 * Build a spec parser for one check. It resolves one level of local fixture modules inside the
 * project, without importing or executing them, and reads each module at most once.
 * Cypress specs resolve no fixtures. Case data under `specRoot` resolves for every profile.
 */
export function specParser(project: string, profile: Profile, specRoot = 'tests') {
  const cache = new Map<string, Exports>()
  const data = dataModules(project, specRoot)
  function exportsOf(file: string) {
    const known = cache.get(file) ?? inspectModule(project, file, profile)
    cache.set(file, known)
    return known
  }
  return (input: Source): Syntax => {
    const parsed = { ...syntax(input), data: data(input.file) }
    if (profile === 'cypress' || parsed.diagnostics.length) return parsed
    const fixtures: Fixtures = new Map(
      namedImports(parsed.source).flatMap((specifier) => {
        const file = modulePath(input.file, specifier)
        return file ? [[specifier, exportsOf(file)] as const] : []
      }),
    )
    return { ...parsed, fixtures }
  }
}
