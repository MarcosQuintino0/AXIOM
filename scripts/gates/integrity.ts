import ts from 'typescript'

type Files = ReadonlyMap<string, string>
interface Report {
  errors: string[]
  warnings: string[]
}
interface Scope {
  names: Map<string, string>
  options: Map<string, ts.ObjectLiteralExpression>
  owner?: string
}
interface Checks {
  count: number
  specific: number
  keys: Set<string>
}
type Inventory = Map<string, Checks>
const flags = new Set(['skip', 'todo', 'only'])
const suites = new Set(['test', 'it', 'suite', 'describe', 'default'])
const printer = ts.createPrinter({ removeComments: true })
const marker = 'QA_SCAFFOLD_INCOMPLETE'

/** Identify fix work from either the source branch or the PR title, including conventional commits. */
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
  const root = specifier === 'node:test' ? 'test' : 'assert'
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

function member(parent: string, property: string) {
  if (parent === 'test' && suites.has(property)) return 'test'
  if (parent === 'assert' && ['default', 'strict'].includes(property)) return 'assert'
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

function localBindings(node: ts.VariableDeclaration, scope: Scope) {
  if (!node.initializer) return
  const value = unwrap(node.initializer)
  bindPattern(node.name, binding(value, scope), scope)
  if (!ts.isIdentifier(node.name)) return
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
    if (!entry.name) continue
    const name = propertyName(entry.name)
    if (!flags.has(name)) continue
    if (
      !ts.isPropertyAssignment(entry) ||
      unwrap(entry.initializer).kind !== ts.SyntaxKind.FalseKeyword
    )
      return name
  }
  return undefined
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
  return { ...scope, names: new Map(scope.names), options: new Map(scope.options) }
}

function testScope(
  scope: Scope,
  call: ts.CallExpression,
  callback: ts.ArrowFunction | ts.FunctionExpression,
) {
  const local = childScope(scope)
  const title = call.arguments[0]
  const name = title && title !== callback ? printed(title) : '<anonymous>'
  local.owner = scope.owner ? scope.owner + ' / ' + name : name
  const context = callback.parameters[0]?.name
  if (context) bindPattern(context, 'context', local)
  return local
}

function bucket(inventory: Inventory, owner: string) {
  let entry = inventory.get(owner)
  if (!entry) {
    entry = { count: 0, specific: 0, keys: new Set() }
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

function registerAssertion(
  call: ts.CallExpression,
  name: string,
  scope: Scope,
  inventory: Inventory,
) {
  const method = name === 'assert' ? 'ok' : name.slice('assert.'.length)
  const checks = bucket(inventory, scope.owner ?? '<helper>')
  checks.count++
  const key = assertionKey(method, call)
  if (key && method !== 'ok' && call.arguments.length >= 2) checks.specific++
  if (key && scope.owner) checks.keys.add(key)
}

function scanTests(path: string, text: string, errors: string[]) {
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true)
  const root: Scope = { names: new Map(), options: new Map() }
  const inventory: Inventory = new Map()
  for (const node of source.statements) if (ts.isImportDeclaration(node)) importNames(node, root)
  function visit(node: ts.Node, parent: Scope) {
    const scope = ts.isBlock(node) ? childScope(parent) : parent
    if (ts.isVariableDeclaration(node)) localBindings(node, scope)
    if (ts.isCallExpression(node)) {
      const name = binding(node.expression, scope)
      const flag = blockedFlag(node, name, scope)
      if (flag)
        errors.push(sourceLine(node) + ' Disabled or focused node:test case (' + flag + ').')
      if (name === 'assert' || name.startsWith('assert.'))
        registerAssertion(node, name, scope, inventory)
      if (name === 'test') {
        const callback = node.arguments.at(-1)
        if (callback && (ts.isArrowFunction(callback) || ts.isFunctionExpression(callback))) {
          visit(callback.body, testScope(scope, node, callback))
          return
        }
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
  before: Set<string>,
  after: Set<string>,
) {
  if (!base) {
    const messages = fix ? report.errors : report.warnings
    messages.push('No Git base for comparison. Set QA_BASE_SHA to a local base commit.')
  } else if (fix && ![...after].some((key) => !before.has(key))) {
    report.errors.push(
      'Fix requires a regression assertion in tests/**/*.test.ts. Add a check that fails before the fix.',
    )
  }
}

/** Inspect source text without executing fixtures. Use the base test tree for regression checks. */
export function inspectIntegrity(files: Files, base: Files | undefined, fix: boolean): Report {
  const report: Report = { errors: [], warnings: [] }
  const before = new Set<string>()
  const after = new Set<string>()
  for (const path of new Set([...files.keys(), ...(base?.keys() ?? [])])) {
    const text = files.get(path) ?? ''
    if (/^(src|skills)\//.test(path)) checkScaffold(path, text, report)
    if (!/^tests\/.*\.[cm]?[jt]sx?$/.test(path)) continue
    const current = scanTests(path, text, report.errors)
    const old = base?.get(path)
    if (old === text) continue
    const prior = old === undefined ? new Map<string, Checks>() : scanTests(path, old, [])
    compareCounts(path, prior, current, report.warnings)
    collectKeys(path, prior, before)
    collectKeys(path, current, after)
  }
  checkRegression(report, base, fix, before, after)
  return report
}
