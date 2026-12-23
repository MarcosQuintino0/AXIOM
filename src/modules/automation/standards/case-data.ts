import { posix } from 'node:path'

import ts from 'typescript'

import { EXCLUDED_SOURCE_DIRECTORIES } from '../adoption-layout.js'
import { type DataModules, type ParsedSource, type Syntax, syntax, unwrapped } from './ast.js'
import { readText } from './files.js'

/** Why a case list cannot be proven without executing the suite. */
export interface Problem {
  code: string
  message: string
}

/** The literal array behind a case list, or why it cannot be proven. */
export type CaseArray =
  { problem: Problem } | { array: ts.ArrayLiteralExpression; source: ts.SourceFile }

export const LIST_HINT =
  'Declare the cases as a literal array of objects in a const of the spec, or export it from <spec root>/<domain>/dados/<name>.dados.ts and use a named import'

function unproven(detail: string): { problem: Problem } {
  return { problem: { code: 'unproven-case-list', message: detail + '. ' + LIST_HINT } }
}

function dataPath(specRoot: string, importer: string, specifier: string) {
  if (!/^\.\.?\//.test(specifier) || specifier.includes('\\')) return undefined
  const path = posix.join(posix.dirname(importer), specifier)
  const root = specRoot === '.' ? '' : specRoot + '/'
  if (!path.startsWith(root)) return undefined
  const parts = path.slice(root.length).split('/')
  const [domain, folder, name] = parts
  const unsafe = parts.some((part) => EXCLUDED_SOURCE_DIRECTORIES.has(part.toLowerCase()))
  if (parts.length !== 3 || !domain || domain === '..' || folder !== 'dados' || unsafe)
    return undefined
  return name?.endsWith('.dados.ts') ? path : undefined
}

/** Read case data modules as bounded text. Linked, oversized or missing files are not data. */
export function dataModules(project: string, specRoot: string) {
  const cache = new Map<string, ParsedSource | undefined>()
  function load(file: string) {
    try {
      const text = readText(project, file)
      return text === undefined ? undefined : syntax({ file, text })
    } catch (error) {
      if (!(error instanceof Error)) throw error
      return undefined
    }
  }
  return (importer: string): DataModules =>
    (specifier) => {
      const file = dataPath(specRoot, importer, specifier)
      if (!file) return undefined
      if (!cache.has(file)) cache.set(file, load(file))
      return cache.get(file)
    }
}

function symbolOf(node: ts.Identifier, checker: ts.TypeChecker) {
  const { parent } = node
  if (ts.isShorthandPropertyAssignment(parent) && parent.name === node)
    return checker.getShorthandAssignmentValueSymbol(parent)
  return checker.getSymbolAtLocation(node)
}

function* nodes(root: ts.Node): Generator<ts.Node> {
  const pending: ts.Node[] = [root]
  for (let node = pending.pop(); node; node = pending.pop()) {
    yield node
    ts.forEachChild(node, (child) => {
      pending.push(child)
    })
  }
}

function insideFunction(node: ts.Node) {
  for (let current = node.parent; current; current = current.parent) {
    const callback = ts.isArrowFunction(current) || ts.isFunctionExpression(current)
    if (callback && ts.isCallExpression(current.parent)) {
      const name = current.parent.expression.getText()
      if (!/(?:^|\.)describe(?:\.|$)|^(?:context|describe)/.test(name)) return true
    }
  }
  return false
}

/** A loop that only calls runner functions cannot change the list while cases are collected. */
function harmlessLoop(loop: ts.ForOfStatement) {
  const body = ts.isBlock(loop.statement) ? [...loop.statement.statements] : [loop.statement]
  const onlyCalls = body.every(
    (item) =>
      ts.isExpressionStatement(item) &&
      ts.isCallExpression(item.expression) &&
      /^(?:test|it|specify)(?:\.|$)/.test(item.expression.expression.getText()),
  )
  return onlyCalls || insideFunction(loop)
}

function allowedUse(node: ts.Identifier, loops: boolean) {
  const { parent } = node
  if (ts.isTypeQueryNode(parent)) return true
  if (!loops) return false
  if (ts.isPropertyAccessExpression(parent) && parent.expression === node)
    return parent.name.text === 'length'
  return ts.isForOfStatement(parent) && parent.expression === node && harmlessLoop(parent)
}

/** Reject any use that could alias or mutate the list, such as push or index assignment. */
function escapes(declaration: ts.Identifier, parsed: ParsedSource, loops: boolean) {
  const binding = parsed.checker.getSymbolAtLocation(declaration)
  for (const node of nodes(parsed.source)) {
    const reexported = ts.isExportSpecifier(node) ? (node.propertyName ?? node.name) : undefined
    if (reexported?.getText() === declaration.text) return true
    if (!ts.isIdentifier(node) || node === declaration) continue
    if (node.text !== declaration.text || ts.isImportSpecifier(node.parent)) continue
    if (symbolOf(node, parsed.checker) === binding && !allowedUse(node, loops)) return true
  }
  return false
}

function arrayOf(
  declaration: ts.VariableDeclaration,
  parsed: ParsedSource,
  loops: boolean,
): CaseArray {
  const { name, initializer, parent } = declaration
  if (!(parent.flags & ts.NodeFlags.Const) || !ts.isIdentifier(name) || !initializer)
    return unproven('The case list must be a const with a literal value')
  const array = unwrapped(initializer)
  if (!ts.isArrayLiteralExpression(array))
    return unproven('The case list is computed instead of written as a literal array')
  if (escapes(name, parsed, loops))
    return unproven('The case list is mutated, aliased or passed elsewhere')
  return { array, source: parsed.source }
}

function exported(module: ParsedSource, name: string) {
  for (const statement of module.source.statements) {
    if (!ts.isVariableStatement(statement)) continue
    const isExported = statement.modifiers?.some(
      (item) => item.kind === ts.SyntaxKind.ExportKeyword,
    )
    const found = statement.declarationList.declarations.find(
      (item) => ts.isIdentifier(item.name) && item.name.text === name,
    )
    if (isExported && found) return found
  }
  return undefined
}

function importedList(specifier: ts.ImportSpecifier, parsed: Syntax): CaseArray {
  const clause = specifier.parent.parent
  const from = clause.parent.moduleSpecifier
  if (clause.isTypeOnly || specifier.isTypeOnly || !ts.isStringLiteral(from))
    return unproven('The case list is not a value import')
  const module = parsed.data?.(from.text)
  if (!module)
    return unproven('The imported file is not a readable, unlinked case data file in dados/')
  if (module.diagnostics.length) {
    const message = 'Fix the syntax error in the case data file ' + module.source.fileName
    return { problem: { code: 'invalid-case-data-syntax', message } }
  }
  const declaration = exported(module, (specifier.propertyName ?? specifier.name).text)
  if (!declaration) return unproven('The data file does not declare this list with export const')
  if (escapes(specifier.name, parsed, true))
    return unproven('The imported list is mutated, aliased or passed elsewhere')
  return arrayOf(declaration, module, false)
}

/** Locate the literal array behind a list name, without importing or evaluating anything. */
export function caseArray(name: ts.Identifier, parsed: Syntax): CaseArray {
  const declarations = parsed.checker.getSymbolAtLocation(name)?.declarations
  const [declaration] = declarations ?? []
  if (!declaration || declarations?.length !== 1)
    return unproven('The case list has no single static declaration')
  if (ts.isImportSpecifier(declaration)) return importedList(declaration, parsed)
  if (ts.isVariableDeclaration(declaration) && ts.isVariableStatement(declaration.parent.parent))
    return arrayOf(declaration, parsed, true)
  return unproven('Default, namespace and computed lists are not supported')
}
