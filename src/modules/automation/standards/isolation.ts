import ts from 'typescript'

import type { Profile } from '../project/input.js'
import { at, calls, literal, type Syntax, unwrapped } from './ast.js'
import { type Finding, finding } from './model.js'
import { runnerControl, runnerPath } from './runner.js'
import { checkSharedState } from './shared-state.js'

const REQUEST_METHODS = new Set(['get', 'post', 'put', 'patch', 'delete', 'head', 'fetch'])
const CLIENT = /request|api|client|cliente/i
const ASSERTIONS = /^(?:expect|conferir|assert)\b/

interface Loop {
  list: ts.Expression
  item: ts.BindingName
  body: ts.Node
}

function* descendants(root: ts.Node): Generator<ts.Node> {
  yield root
  const children: ts.Node[] = []
  ts.forEachChild(root, (child) => {
    children.push(child)
  })
  for (const child of children) yield* descendants(child)
}

function loopOf(node: ts.Node): Loop | undefined {
  if (ts.isForOfStatement(node) && ts.isVariableDeclarationList(node.initializer)) {
    const item = node.initializer.declarations[0]?.name
    return item ? { list: node.expression, item, body: node.statement } : undefined
  }
  return callbackLoop(node)
}

function callbackLoop(node: ts.Node): Loop | undefined {
  if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression))
    return undefined
  const [callback] = node.arguments
  if (node.expression.name.text !== 'forEach' || !callback) return undefined
  if (!ts.isArrowFunction(callback) && !ts.isFunctionExpression(callback)) return undefined
  const item = callback.parameters[0]?.name
  return item ? { list: node.expression.expression, item, body: callback.body } : undefined
}

/** Only written or imported lists are variations; lists read from a response are field checks. */
function writtenList(list: ts.Expression, checker: ts.TypeChecker) {
  const value = unwrapped(list)
  if (ts.isArrayLiteralExpression(value)) return value.elements.length > 1
  if (!ts.isIdentifier(value)) return false
  const declaration = checker.getSymbolAtLocation(value)?.declarations?.[0]
  if (!declaration) return false
  if (ts.isImportSpecifier(declaration)) return true
  if (!ts.isVariableDeclaration(declaration) || !declaration.initializer) return false
  const initial = unwrapped(declaration.initializer)
  return ts.isArrayLiteralExpression(initial) && initial.elements.length > 1
}

function isRequest(call: ts.CallExpression) {
  const callee = call.expression
  if (ts.isIdentifier(callee) && callee.text === 'fetch') return true
  if (call.arguments.some((item) => ts.isIdentifier(item) && item.text === 'request')) return true
  if (!ts.isPropertyAccessExpression(callee)) return false
  const method = callee.name.text
  const receiver = callee.expression.getText()
  if (receiver === 'cy') return method === 'request'
  return REQUEST_METHODS.has(method) && CLIENT.test(receiver)
}

function usesItem(call: ts.CallExpression, item: ts.BindingName, checker: ts.TypeChecker) {
  const names = [...descendants(item)].filter(ts.isIdentifier)
  const bindings = new Set(names.map((name) => checker.getSymbolAtLocation(name)))
  bindings.delete(undefined)
  const symbol = (node: ts.Identifier) =>
    ts.isShorthandPropertyAssignment(node.parent)
      ? checker.getShorthandAssignmentValueSymbol(node.parent)
      : checker.getSymbolAtLocation(node)
  return call.arguments.some((argument) =>
    [...descendants(argument)].some((node) => ts.isIdentifier(node) && bindings.has(symbol(node))),
  )
}

/** Assertions that only confirm a successful creation are data preparation. */
function successCheck(call: ts.CallExpression) {
  const callee = call.expression
  if (!ts.isPropertyAccessExpression(callee)) return false
  if (callee.name.text === 'toBeOK') return true
  const [expected] = call.arguments
  return !!expected && ts.isNumericLiteral(expected) && /^2\d\d$/.test(expected.text)
}

function comparisons(body: ts.Node) {
  return [...descendants(body)].filter(
    (node): node is ts.CallExpression =>
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      ASSERTIONS.test(node.expression.getText()),
  )
}

/** Early exits mark a wait for an effect; a return inside a callback does not leave the loop. */
function exits(node: ts.Node): boolean {
  if (ts.isBreakStatement(node) || ts.isReturnStatement(node)) return true
  return !ts.isFunctionLike(node) && !!ts.forEachChild(node, (child) => exits(child) || undefined)
}

function namedSteps(body: ts.Node) {
  return [...descendants(body)].some(
    (node) => ts.isCallExpression(node) && node.expression.getText().endsWith('.step'),
  )
}

/** A verification helper such as conferirResposta, whatever object it hangs from. */
function helperCheck(call: ts.CallExpression) {
  const callee = call.expression
  const name = ts.isPropertyAccessExpression(callee) ? callee.name : callee
  return ts.isIdentifier(name) && /^(?:conferir|assert[A-Z]|expect[A-Z])/.test(name.text)
}

/** A helper told only to expect a 2xx status is preparing data. */
function preparation(call: ts.CallExpression) {
  return call.arguments.some(
    (argument) =>
      ts.isObjectLiteralExpression(argument) &&
      argument.properties.length === 1 &&
      /^status\s*:\s*2\d\d$/.test(argument.properties[0]?.getText() ?? ''),
  )
}

/** Names that receive the outcome of an awaited call, by declaration or assignment. */
function receiver(call: ts.CallExpression) {
  for (let node: ts.Node = call; node.parent; node = node.parent) {
    const { parent } = node
    if (ts.isVariableDeclaration(parent)) return parent.name
    if (ts.isBinaryExpression(parent) && parent.operatorToken.kind === ts.SyntaxKind.EqualsToken)
      return parent.left
    if (ts.isStatement(parent) && !ts.isReturnStatement(parent)) return undefined
  }
  return undefined
}

/** A value produced by one iteration and sent by the next makes the loop a sequence. */
function carriesState(body: ts.Node, sent: ts.CallExpression[], checker: ts.TypeChecker) {
  const assigned = [...descendants(body)].flatMap((node) =>
    ts.isBinaryExpression(node) &&
    node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
    ts.isIdentifier(node.left)
      ? [checker.getSymbolAtLocation(node.left)]
      : [],
  )
  return sent.some((call) =>
    call.arguments.some((argument) =>
      [...descendants(argument)].some(
        (node) =>
          ts.isIdentifier(node) &&
          // A callback that stores its own result is writing the name, not sending it.
          !(ts.isBinaryExpression(node.parent) && node.parent.left === node) &&
          assigned.includes(checker.getSymbolAtLocation(node)),
      ),
    ),
  )
}

const READERS = /\.(?:textContent|innerText|inputValue|getAttribute|isVisible|count|json|text)$/

/** Project helpers hide the request: follow an awaited, varied call into its verification. */
function verifiedAction(body: ts.Node, loop: Loop, checker: ts.TypeChecker) {
  const actions = [...descendants(body)].filter(
    (node): node is ts.CallExpression =>
      ts.isCallExpression(node) &&
      ts.isAwaitExpression(node.parent) &&
      !helperCheck(node) &&
      !READERS.test(node.expression.getText()) &&
      usesItem(node, loop.item, checker),
  )
  if (!actions.length || carriesState(body, actions, checker)) return false
  const outcomes = actions.flatMap((call) => {
    const name = receiver(call)
    return name ? [...descendants(name)].filter(ts.isIdentifier) : []
  })
  const symbols = new Set(outcomes.map((name) => checker.getSymbolAtLocation(name)))
  symbols.delete(undefined)
  const checks = [...comparisons(body), ...[...descendants(body)].filter(isHelperCheck)]
  return checks.some(
    (check) =>
      !successCheck(check) &&
      !preparation(check) &&
      [...descendants(check)].some(
        (node) =>
          (ts.isCallExpression(node) && actions.includes(node)) ||
          (ts.isIdentifier(node) && symbols.has(checker.getSymbolAtLocation(node))),
      ),
  )
}

function isHelperCheck(node: ts.Node): node is ts.CallExpression {
  return ts.isCallExpression(node) && helperCheck(node)
}

function groupedLoop(node: ts.Node, checker: ts.TypeChecker) {
  const loop = loopOf(node)
  if (!loop || !writtenList(loop.list, checker) || exits(loop.body)) return false
  const direct = [...descendants(loop.body)].filter(
    (child): child is ts.CallExpression => ts.isCallExpression(child) && isRequest(child),
  )
  const requested = direct.some((call) => usesItem(call, loop.item, checker))
  // Named steps around direct requests still mark an intentional sequence.
  if (requested && !namedSteps(loop.body))
    if (comparisons(loop.body).some((call) => !successCheck(call))) return true
  if (requested && namedSteps(loop.body) && ![...descendants(loop.body)].some(isHelperCheck))
    return false
  return verifiedAction(loop.body, loop, checker)
}

function groupedVariations(call: ts.CallExpression, parsed: Syntax, profile: Profile) {
  const control = runnerControl(call, parsed, profile)
  const callback = call.arguments.at(-1)
  if (!control?.registration || control.kind !== 'case' || !callback) return false
  return [...descendants(callback)].some((node) => groupedLoop(node, parsed.checker))
}

function serialMode(node: ts.Expression | undefined) {
  if (!node || !ts.isObjectLiteralExpression(node)) return false
  return node.properties.some(
    (item) =>
      ts.isPropertyAssignment(item) &&
      item.name.getText() === 'mode' &&
      literal(item.initializer) === 'serial',
  )
}

function serialSuite(call: ts.CallExpression, parsed: Syntax, profile: Profile) {
  if (profile === 'cypress') return false
  const { name, names } = runnerPath(call.expression, parsed.checker, profile, parsed.fixtures)
  if (name !== 'test' || names[0] !== 'describe') return false
  return names.at(-1) === 'configure' ? serialMode(call.arguments[0]) : names.includes('serial')
}

/** Flag weak isolation for review. Static heuristics never block. */
export function checkIsolation(parsed: Syntax, profile: Profile, notes: Finding[]) {
  for (const call of calls(parsed.source)) {
    const location = at(parsed.source, call.getStart())
    if (groupedVariations(call, parsed, profile)) {
      const message =
        'One test loops over variations with requests and comparisons; prefer one test per variation'
      const detail = { rule: 'QA-09', code: 'grouped-variations', message }
      notes.push(finding({ ...detail, severity: 'review' }, location))
    }
    if (serialSuite(call, parsed, profile)) {
      const message = 'Serial mode couples cases; record why this sequence is required'
      const detail = { rule: 'QA-17', code: 'serial-suite', message }
      notes.push(finding({ ...detail, severity: 'review' }, location))
    }
  }
  checkSharedState(parsed, profile, notes)
}
