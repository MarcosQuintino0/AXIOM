import ts from 'typescript'

import { compareTests, replacementHash, type TestShape } from './integrity-loss.js'
import { constantAssertion, constantValue } from './observations.js'

type Files = ReadonlyMap<string, string>
interface Report {
  errors: string[]
  warnings: string[]
}
interface Scope {
  constants: Set<string>
  errors: string[]
  names: Map<string, string>
  options: Map<string, ts.ObjectLiteralExpression>
  owner?: string
}
interface Checks extends TestShape {
  count: number
  specific: number
  keys: Set<string>
}
type Inventory = Map<string, Checks>
const flags = new Set(['skip', 'todo', 'only'])
const suites = new Set(['test', 'it', 'suite', 'describe', 'default'])
const printer = ts.createPrinter({ removeComments: true })
const marker = 'QA_SCAFFOLD_INCOMPLETE'

/** Identify fix work from either the source branch or the titles of non-merge commits. */
export function isFix(branch: string, title: string) {
  return (
    /^(?:codex\/)?(?:fix|hotfix|bugfix)\//i.test(branch) ||
    /^(?:fix(?:es|ed)?|hotfix|bugfix|corrige|corrigir|corre[cç][aã]o)(?:\([^)]*\))?!?(?:\s|:|$)/i.test(
      title.trim(),
    )
  )
}

function sourceLine(node: ts.Node) {
  const source = node.getSourceFile()
  return source.fileName + ':' + (source.getLineAndCharacterOfPosition(node.getStart()).line + 1)
}

function printed(node: ts.Node) {
  return printer.printNode(ts.EmitHint.Unspecified, node, node.getSourceFile())
}

function importNames(node: ts.ImportDeclaration, scope: Scope) {
  const clause = node.importClause
  if (!clause || clause.isTypeOnly || !ts.isStringLiteral(node.moduleSpecifier)) return
  const specifier = node.moduleSpecifier.text
  if (
    !['node:test', 'node:assert', 'node:assert/strict', 'assert', 'assert/strict'].includes(
      specifier,
    )
  )
    return
  const root = moduleBinding(specifier)
  if (clause.name) scope.names.set(clause.name.text, root)
  const bindings = clause.namedBindings
  if (!bindings) return
  if (ts.isNamespaceImport(bindings)) scope.names.set(bindings.name.text, root)
  else
    for (const entry of bindings.elements) {
      const original = (entry.propertyName ?? entry.name).text
      if (!entry.isTypeOnly) scope.names.set(entry.name.text, member(root, original))
    }
}

const strictMethods = new Map([
  ['equal', 'strictEqual'],
  ['notEqual', 'notStrictEqual'],
  ['deepEqual', 'deepStrictEqual'],
  ['notDeepEqual', 'notDeepStrictEqual'],
])

function moduleBinding(specifier: string) {
  if (specifier === 'node:test') return 'test'
  return specifier.endsWith('/strict') ? 'assert.strict' : 'assert'
}

function member(parent: string, property: string) {
  if (parent === 'test' && suites.has(property)) return 'test'
  if (parent === 'assert' || parent === 'assert.strict') {
    if (property === 'default') return parent
    if (property === 'strict') return 'assert.strict'
    const method = parent === 'assert.strict' ? strictMethods.get(property) : undefined
    return 'assert.' + (method ?? property)
  }
  if (parent === 'context' && ['test', 'assert'].includes(property)) return property
  return parent ? parent + '.' + property : ''
}

function unwrap(value: ts.Expression): ts.Expression {
  if (
    ts.isParenthesizedExpression(value) ||
    ts.isAsExpression(value) ||
    ts.isSatisfiesExpression(value) ||
    ts.isNonNullExpression(value)
  )
    return unwrap(value.expression)
  return value
}

function binding(input: ts.Expression, scope: Scope): string {
  const node = unwrap(input)
  if (ts.isIdentifier(node)) return scope.names.get(node.text) ?? ''
  if (ts.isPropertyAccessExpression(node))
    return member(binding(node.expression, scope), node.name.text)
  if (ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression))
    return member(binding(node.expression, scope), node.argumentExpression.text)
  return ''
}

function bindPattern(variable: ts.BindingName, alias: string, scope: Scope) {
  if (ts.isIdentifier(variable)) {
    scope.names.set(variable.text, alias)
  } else if (ts.isObjectBindingPattern(variable)) {
    for (const field of variable.elements) {
      const property = field.propertyName ?? field.name
      if (ts.isIdentifier(field.name) && ts.isIdentifier(property))
        scope.names.set(field.name.text, member(alias, property.text))
    }
  }
}

function shadow(name: ts.BindingName, scope: Scope) {
  if (ts.isIdentifier(name)) {
    scope.constants.delete(name.text)
    scope.names.delete(name.text)
    scope.options.delete(name.text)
    return
  }
  for (const field of name.elements) if (ts.isBindingElement(field)) shadow(field.name, scope)
}

function parameters(node: ts.SignatureDeclaration, parent: Scope) {
  const scope = childScope(parent)
  for (const parameter of node.parameters) shadow(parameter.name, scope)
  return scope
}

function scopeFor(node: ts.Node, parent: Scope) {
  if (ts.isFunctionLike(node)) return parameters(node, parent)
  if (ts.isBlock(node) || ts.isIterationStatement(node, false) || ts.isCatchClause(node))
    return childScope(parent)
  return parent
}

function localBindings(node: ts.VariableDeclaration, scope: Scope) {
  shadow(node.name, scope)
  if (!node.initializer) return
  const value = unwrap(node.initializer)
  bindPattern(node.name, binding(value, scope), scope)
  if (!ts.isIdentifier(node.name)) return
  if (
    scope.owner &&
    ts.isVariableDeclarationList(node.parent) &&
    node.parent.flags & ts.NodeFlags.Const &&
    constantValue(value, scope.constants)
  )
    scope.constants.add(node.name.text)
  else scope.constants.delete(node.name.text)
  const object = options(value, scope)
  if (object) scope.options.set(node.name.text, object)
  else scope.options.delete(node.name.text)
}

function options(input: ts.Expression, scope: Scope) {
  const value = unwrap(input)
  if (ts.isObjectLiteralExpression(value)) return value
  return ts.isIdentifier(value) ? scope.options.get(value.text) : undefined
}

function optionFlag(
  value: ts.ObjectLiteralExpression,
  scope: Scope,
  seen: Set<ts.ObjectLiteralExpression>,
): string | undefined {
  if (seen.has(value)) return
  seen.add(value)
  for (const entry of value.properties) {
    if (ts.isSpreadAssignment(entry)) {
      const nested = options(entry.expression, scope)
      const flag = nested && optionFlag(nested, scope, seen)
      if (flag) return flag
    }
    const flag = directFlag(entry)
    if (flag) return flag
  }
  return undefined
}

function directFlag(entry: ts.ObjectLiteralElementLike) {
  if (!entry.name) return
  const name = propertyName(entry.name)
  if (!flags.has(name)) return
  if (
    ts.isPropertyAssignment(entry) &&
    unwrap(entry.initializer).kind === ts.SyntaxKind.FalseKeyword
  )
    return
  return name
}

function propertyName(name: ts.PropertyName) {
  if (ts.isIdentifier(name) || ts.isStringLiteralLike(name)) return name.text
  if (ts.isComputedPropertyName(name) && ts.isStringLiteralLike(name.expression))
    return name.expression.text
  return ''
}

function blockedFlag(call: ts.CallExpression, name: string, scope: Scope) {
  if (/^(test|context)\.(skip|todo|only)$/.test(name)) return name
  if (name === 'context.runOnly' && call.arguments[0]?.kind !== ts.SyntaxKind.FalseKeyword)
    return name
  if (name !== 'test') return
  for (const arg of call.arguments) {
    const object = options(arg, scope)
    const flag = object && optionFlag(object, scope, new Set())
    if (flag) return flag
  }
  return undefined
}

function childScope(scope: Scope): Scope {
  return {
    ...scope,
    constants: new Set(scope.constants),
    names: new Map(scope.names),
    options: new Map(scope.options),
  }
}

function registerTest(scope: Scope, call: ts.CallExpression, inventory: Inventory) {
  const callback = call.arguments.at(-1)
  const title = call.arguments[0]
  const name = title && title !== callback ? printed(title) : '<anonymous>'
  const owner = scope.owner ? scope.owner + ' / ' + name : name
  const test = bucket(inventory, owner)
  test.cases++
  if (!callback) return
  if (!ts.isArrowFunction(callback) && !ts.isFunctionExpression(callback)) {
    test.bodies.push(printed(callback))
    return
  }
  test.bodies.push(printed(callback.body))
  const local = parameters(callback, scope)
  local.owner = owner
  const context = callback.parameters[0]?.name
  if (context) bindPattern(context, 'context', local)
  return { body: callback.body, local }
}

function bucket(inventory: Inventory, owner: string) {
  let entry = inventory.get(owner)
  if (!entry) {
    entry = { count: 0, specific: 0, keys: new Set(), cases: 0, assertions: [], bodies: [] }
    inventory.set(owner, entry)
  }
  return entry
}

function literal(value: ts.Expression) {
  const node = unwrap(value)
  return (
    ts.isLiteralExpression(node) ||
    [ts.SyntaxKind.TrueKeyword, ts.SyntaxKind.FalseKeyword, ts.SyntaxKind.NullKeyword].includes(
      node.kind,
    )
  )
}

function differs(actual: ts.Expression, expected: ts.Expression) {
  return !(literal(actual) && literal(expected)) && printed(actual) !== printed(expected)
}

const comparisons = new Set([
  ts.SyntaxKind.EqualsEqualsToken,
  ts.SyntaxKind.EqualsEqualsEqualsToken,
  ts.SyntaxKind.ExclamationEqualsToken,
  ts.SyntaxKind.ExclamationEqualsEqualsToken,
  ts.SyntaxKind.GreaterThanToken,
  ts.SyntaxKind.GreaterThanEqualsToken,
  ts.SyntaxKind.LessThanToken,
  ts.SyntaxKind.LessThanEqualsToken,
  ts.SyntaxKind.InKeyword,
  ts.SyntaxKind.InstanceOfKeyword,
])

function assertionKey(method: string, call: ts.CallExpression) {
  const [actual, expected] = call.arguments
  if (!actual || method === 'fail') return
  if (method === 'ok') {
    const condition = unwrap(actual)
    if (!ts.isBinaryExpression(condition) || !comparisons.has(condition.operatorToken.kind)) return
    return differs(condition.left, condition.right) ? 'ok:' + printed(condition) : undefined
  }
  if (expected && !differs(actual, expected)) return
  const args = call.arguments.slice(0, 2)
  if (
    ['throws', 'rejects', 'doesNotThrow', 'doesNotReject'].includes(method) &&
    expected &&
    ts.isStringLiteralLike(expected)
  )
    args.pop()
  return method + ':' + args.map(printed).join(',')
}

function signature(method: string, call: ts.CallExpression) {
  const [actual, expected] = call.arguments
  const asynchronous = ['rejects', 'doesNotReject'].includes(method)
  const errorCheck = asynchronous || ['throws', 'doesNotThrow'].includes(method)
  const message = errorCheck && expected && ts.isStringLiteralLike(expected)
  const args = [actual, method === 'ok' || message ? undefined : expected]
  const awaited = asynchronous && ts.isAwaitExpression(call.parent)
  const operands = args.map((arg) => arg && printed(unwrap(arg)))
  const key = JSON.stringify([method, awaited, ...operands])
  // Comparing with coercion and comparing with Object.is are not interchangeable, even for signed zero.
  const upgrade = asynchronous && !awaited ? JSON.stringify([method, true, ...operands]) : undefined
  return { key, upgrade }
}

function registerAssertion(
  call: ts.CallExpression,
  name: string,
  scope: Scope,
  inventory: Inventory,
) {
  const method = name === 'assert' || name === 'assert.strict' ? 'ok' : name.slice('assert.'.length)
  if (scope.owner && constantAssertion(call, method, scope.constants)) {
    scope.errors.push(
      sourceLine(call) + ' Both sides of the assertion are constant. Check an observed result.',
    )
    return
  }
  const checks = bucket(inventory, scope.owner ?? '<helper>')
  checks.count++
  checks.assertions.push(signature(method, call))
  const key = assertionKey(method, call)
  if (key && method !== 'ok' && call.arguments.length >= 2) checks.specific++
  if (key && scope.owner) checks.keys.add(key)
}

function inspectCall(node: ts.CallExpression, scope: Scope, inventory: Inventory) {
  const name = binding(node.expression, scope)
  const flag = blockedFlag(node, name, scope)
  if (flag)
    scope.errors.push(sourceLine(node) + ' Disabled or focused node:test case (' + flag + ').')
  if (name === 'assert' || name.startsWith('assert.'))
    registerAssertion(node, name, scope, inventory)
  const test = name === 'test' ? registerTest(scope, node, inventory) : undefined
  if (test) {
    if (!flag && ts.isBlock(test.body) && !test.body.statements.length)
      scope.errors.push(sourceLine(node) + ' Empty test body.')
  }
  return test
}

function scanTests(path: string, text: string, errors: string[]) {
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true)
  const root: Scope = { constants: new Set(), errors, names: new Map(), options: new Map() }
  const inventory: Inventory = new Map()
  for (const node of source.statements) if (ts.isImportDeclaration(node)) importNames(node, root)
  function visit(node: ts.Node, parent: Scope) {
    const scope = scopeFor(node, parent)
    if (ts.isVariableDeclaration(node)) localBindings(node, scope)
    if (ts.isCallExpression(node)) {
      const test = inspectCall(node, scope, inventory)
      if (test) {
        visit(test.body, test.local)
        return
      }
    }
    ts.forEachChild(node, (child) => visit(child, scope))
  }
  visit(source, root)
  return inventory
}

function compareCounts(path: string, prior: Inventory, current: Inventory, warnings: string[]) {
  for (const [name, previous] of prior) {
    const next = current.get(name)
    const count = next?.count ?? 0
    const specific = next?.specific ?? 0
    const prefix = path + ' ' + name + ' decreased '
    if (count < previous.count)
      warnings.push(prefix + 'assertions (' + previous.count + ' -> ' + count + ').')
    else if (specific < previous.specific)
      warnings.push(prefix + 'specific assertions (' + previous.specific + ' -> ' + specific + ').')
  }
}

function collectKeys(path: string, inventory: Inventory, all: Set<string>) {
  if (!path.endsWith('.test.ts')) return
  for (const { keys } of inventory.values()) for (const key of keys) all.add(key)
}

function checkScaffold(path: string, text: string, report: Report) {
  const position = text.indexOf(marker)
  if (position < 0) return
  const line = text.slice(0, position).split('\n').length
  report.errors.push(path + ':' + line + ' Complete the generated scaffold (' + marker + ').')
}

function checkRegression(
  report: Report,
  base: Files | undefined,
  fix: boolean,
  keys: { before: Set<string>; after: Set<string> },
) {
  if (!base) {
    const messages = fix ? report.errors : report.warnings
    messages.push('No Git base for comparison. Set QA_BASE_SHA to a local base commit.')
  } else if (fix && ![...keys.after].some((key) => !keys.before.has(key))) {
    report.errors.push(
      'Fix requires a regression assertion in tests/**/*.test.ts. Add a check that fails before the fix.',
    )
  }
}

function addTests(path: string, inventory: Inventory, tree: Map<string, TestShape>) {
  if (!path.endsWith('.test.ts')) return
  for (const [owner, checks] of inventory) tree.set(path + ' · ' + owner, checks)
}

function hasReplacement(prior: Inventory, current: Inventory) {
  for (const [owner, checks] of current) {
    if (owner === '<helper>') continue
    const old = prior.get(owner)
    for (const key of checks.keys) if (!old?.keys.has(key)) return true
  }
  return false
}

/** Inspect source text without executing fixtures. Use the base test tree for regression checks. */
export function inspectIntegrity(files: Files, base: Files | undefined, fix: boolean) {
  const report: Report = { errors: [], warnings: [] }
  const before = new Set<string>()
  const after = new Set<string>()
  const original = new Map<string, TestShape>()
  const updated = new Map<string, TestShape>()
  const replacements: Record<string, string> = {}
  for (const path of new Set([...files.keys(), ...(base?.keys() ?? [])])) {
    const text = files.get(path) ?? ''
    if (/^(src|skills)\//.test(path)) checkScaffold(path, text, report)
    if (!/^tests\/.*\.[cm]?[jt]sx?$/.test(path)) continue
    const current = scanTests(path, text, report.errors)
    const old = base?.get(path)
    if (old === text) continue
    const prior = old === undefined ? new Map<string, Checks>() : scanTests(path, old, [])
    addTests(path, prior, original)
    addTests(path, current, updated)
    if (path.endsWith('.test.ts') && hasReplacement(prior, current))
      replacements[path] = replacementHash(text)
    compareCounts(path, prior, current, report.warnings)
    collectKeys(path, prior, before)
    collectKeys(path, current, after)
  }
  checkRegression(report, base, fix, { before, after })
  return { ...report, ...compareTests(original, updated), replacements }
}
