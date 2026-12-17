import { posix } from 'node:path'

import ts from 'typescript'

import type { Profile } from '../project/input.js'
import { literal, members, unwrapped } from './ast.js'

const PLAYWRIGHT = new Set(['@playwright/test', 'playwright/test'])
const CYPRESS_TESTS = new Set(['it', 'specify', 'xit', 'xspecify'])
const CYPRESS_SUITES = new Set(['describe', 'context', 'xdescribe', 'xcontext'])
const MODIFIERS = new Set(['only', 'skip', 'fixme', 'fail', 'slow'])
const PLAYWRIGHT_VARIANTS = new Set(['parallel', 'serial', 'only', 'skip', 'fixme'])

function fromPlaywright(clause: ts.ImportClause, profile: Profile) {
  const module = clause.parent.moduleSpecifier
  if (clause.isTypeOnly || !ts.isStringLiteral(module)) return false
  if (PLAYWRIGHT.has(module.text)) return true
  if (profile !== 'api' || !module.text.startsWith('../')) return false
  const file = clause.getSourceFile().fileName.replaceAll('\\', '/')
  return posix.join(posix.dirname(file), module.text) === 'tools/core/api-capture.ts'
}

function importedName(
  base: ts.Expression,
  names: string[],
  checker: ts.TypeChecker,
  profile: Profile,
) {
  if (!ts.isIdentifier(base)) return undefined
  const declarations = checker.getSymbolAtLocation(base)?.declarations
  const declaration = declarations?.[0]
  if (!declaration) return undefined
  if (ts.isImportSpecifier(declaration)) {
    if (!declaration.isTypeOnly && fromPlaywright(declaration.parent.parent, profile))
      return declaration.propertyName?.text ?? declaration.name.text
  } else if (ts.isNamespaceImport(declaration) && fromPlaywright(declaration.parent, profile)) {
    return names.shift()
  }
  return undefined
}

/** Resolve direct Playwright imports and unshadowed Cypress global names without loading modules. */
export function runnerPath(expression: ts.Expression, checker: ts.TypeChecker, profile: Profile) {
  const { base, names } = members(expression)
  const name =
    profile === 'cypress' ? globalName(base, checker) : importedName(base, names, checker, profile)
  return { name, names }
}

function globalName(base: ts.Expression, checker: ts.TypeChecker) {
  return ts.isIdentifier(base) && !checker.getSymbolAtLocation(base) ? base.text : undefined
}

interface Control {
  kind: 'suite' | 'case'
  focused: boolean
  excluded: boolean
  registration: boolean
}

function playwrightControl(names: string[], call: ts.CallExpression): Control | undefined {
  const [first] = names
  const kind = first === 'describe' ? 'suite' : 'case'
  const modifiers = kind === 'suite' ? names.slice(1) : names
  const allowed = kind === 'suite' ? PLAYWRIGHT_VARIANTS : MODIFIERS
  if (!modifiers.every((name) => allowed.has(name))) return undefined
  const excluded = modifiers.some((name) => name === 'skip' || name === 'fixme')
  const registration =
    !modifiers.length ||
    kind === 'suite' ||
    (call.arguments.length >= 2 &&
      (literal(call.arguments[0]) !== undefined || call.arguments.slice(1).some(isCallback)))
  return { kind, focused: modifiers.includes('only'), excluded, registration }
}

function cypressControl(name: string, names: string[]): Control | undefined {
  const kind = CYPRESS_SUITES.has(name) ? 'suite' : 'case'
  if (kind === 'case' && !CYPRESS_TESTS.has(name)) return undefined
  if (!names.every((part) => part === 'only' || part === 'skip')) return undefined
  return {
    kind,
    focused: names.includes('only'),
    excluded: names.includes('skip') || name.startsWith('x'),
    registration: true,
  }
}

function isCallback(node: ts.Node) {
  return ts.isArrowFunction(node) || ts.isFunctionExpression(node)
}

/** Identify supported runner registration and selection controls by their actual bindings. */
export function runnerControl(call: ts.CallExpression, checker: ts.TypeChecker, profile: Profile) {
  const { name, names } = runnerPath(call.expression, checker, profile)
  if (profile === 'cypress') return name ? cypressControl(name, names) : undefined
  return name === 'test' ? playwrightControl(names, call) : undefined
}

function pageBinding(expression: ts.Expression, checker: ts.TypeChecker) {
  if (!ts.isIdentifier(expression)) return undefined
  const binding = checker.getSymbolAtLocation(expression)?.declarations?.[0]
  if (!binding || !ts.isBindingElement(binding)) return undefined
  const property = binding.propertyName ?? binding.name
  return ts.isIdentifier(property) && property.text === 'page' ? binding : undefined
}

/** Resolve the page fixture of a recognised Playwright callback, including a destructuring alias. */
export function playwrightPage(
  expression: ts.Expression,
  checker: ts.TypeChecker,
  profile: Profile,
) {
  const binding = pageBinding(expression, checker)
  if (!binding) return false
  const parameter = binding.parent.parent
  if (!ts.isParameter(parameter) || !isCallback(parameter.parent)) return false
  const call = parameter.parent.parent
  if (!ts.isCallExpression(call)) return false
  const { name, names } = runnerPath(call.expression, checker, profile)
  return name === 'test' && !['describe', 'step', 'extend'].includes(names[0] ?? '')
}

/** Walk back through a Cypress command chain to an unshadowed cy reference. */
export function cypressChain(expression: ts.Expression, checker: ts.TypeChecker): boolean {
  const root = unwrapped(expression)
  if (globalName(root, checker) === 'cy') return true
  return ts.isCallExpression(root) && cypressChain(members(root.expression).base, checker)
}
