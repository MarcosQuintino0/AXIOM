import ts from 'typescript'

import type { Profile } from '../project/input.js'
import { at, type Syntax, unwrapped } from './ast.js'
import { type Finding, finding } from './model.js'
import { runnerControl, runnerPath } from './runner.js'

const MUTATORS = new Set([
  'push',
  'pop',
  'splice',
  'shift',
  'unshift',
  'set',
  'add',
  'delete',
  'clear',
])

interface Scope {
  kind: 'test' | 'beforeEach' | 'beforeAll' | 'other'
  node: ts.Node
}

interface Use {
  scope: Scope
  write: boolean
  /** Plain `name = value`, which replaces whatever an earlier test left behind. */
  replaces: boolean
  resets: boolean
  position: number
}

interface Context {
  parsed: Syntax
  profile: Profile
}

function hookName(call: ts.CallExpression, { parsed, profile }: Context) {
  const { name, names } = runnerPath(call.expression, parsed.checker, profile, parsed.fixtures)
  if (profile === 'cypress') return name
  return name === 'test' ? names[0] : undefined
}

/** Find the test or hook callback that runs a node. */
function scopeOf(node: ts.Node, context: Context): Scope {
  for (let current: ts.Node = node; current.parent; current = current.parent) {
    const call: ts.Node = current.parent
    if (!ts.isFunctionLike(current) || !ts.isCallExpression(call)) continue
    const control = runnerControl(call, context.parsed, context.profile)
    if (control?.kind === 'suite') break
    if (control?.kind === 'case') return { kind: 'test', node: current }
    const hook = hookName(call, context)
    if (hook === 'beforeEach') return { kind: 'beforeEach', node: current }
    if (hook === 'beforeAll' || hook === 'before') return { kind: 'beforeAll', node: current }
  }
  return { kind: 'other', node: context.parsed.source }
}

/** True for bindings of the file or of a describe callback. */
function sharedDeclaration(node: ts.VariableDeclaration, context: Context) {
  for (let current: ts.Node = node.parent; current.parent; current = current.parent) {
    if (!ts.isFunctionLike(current)) continue
    const call: ts.Node = current.parent
    if (!ts.isCallExpression(call)) return false
    return runnerControl(call, context.parsed, context.profile)?.kind === 'suite'
  }
  return true
}

function collection(node: ts.Expression | undefined) {
  if (!node) return false
  const value = unwrapped(node)
  if (ts.isArrayLiteralExpression(value) || ts.isObjectLiteralExpression(value)) return true
  return ts.isNewExpression(value) && /^(?:Map|Set|Array)$/.test(value.expression.getText())
}

function assigns(node: ts.Node, target: ts.Node) {
  if (ts.isBinaryExpression(node)) {
    const { kind } = node.operatorToken
    const assignment = kind >= ts.SyntaxKind.FirstAssignment && kind <= ts.SyntaxKind.LastAssignment
    return assignment && node.left === target
  }
  return (
    (ts.isPostfixUnaryExpression(node) || ts.isPrefixUnaryExpression(node)) &&
    (node.operator === ts.SyntaxKind.PlusPlusToken ||
      node.operator === ts.SyntaxKind.MinusMinusToken)
  )
}

function mutates(node: ts.Identifier) {
  const member = node.parent
  const access = ts.isPropertyAccessExpression(member) || ts.isElementAccessExpression(member)
  if (!access || member.expression !== node) return false
  if (assigns(member.parent, member)) return true
  return (
    ts.isPropertyAccessExpression(member) &&
    MUTATORS.has(member.name.text) &&
    ts.isCallExpression(member.parent) &&
    member.parent.expression === member
  )
}

function plainAssignment(node: ts.Node, target: ts.Node): node is ts.BinaryExpression {
  return (
    ts.isBinaryExpression(node) &&
    node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
    node.left === target
  )
}

/** The new value is built from the old one, as in `ids = [...ids, 1]`. */
function selfReferent(value: ts.Node, name: string): boolean {
  if (ts.isIdentifier(value)) return value.text === name
  return !!ts.forEachChild(value, (child) => selfReferent(child, name) || undefined)
}

/** Only discarding the previous value resets state; push, add or `+=` keep accumulating. */
function resets(node: ts.Identifier) {
  const { parent } = node
  if (plainAssignment(parent, node)) return !selfReferent(parent.right, node.text)
  if (!ts.isPropertyAccessExpression(parent) && !ts.isElementAccessExpression(parent)) return false
  const outer = parent.parent
  if (plainAssignment(outer, parent)) return !selfReferent(outer.right, node.text)
  if (!ts.isPropertyAccessExpression(parent) || !ts.isCallExpression(outer)) return false
  if (parent.name.text === 'clear') return true
  const [start, count] = outer.arguments
  const whole = !count || count.getText() === `${node.text}.length`
  return parent.name.text === 'splice' && start?.getText() === '0' && whole
}

function useOf(node: ts.Identifier, context: Context): Use {
  const replaces = plainAssignment(node.parent, node)
  const write = assigns(node.parent, node) || mutates(node)
  const scope = scopeOf(node, context)
  return { scope, write, replaces, resets: resets(node), position: node.getStart() }
}

/** A later test depends on a value that another test or a one-time hook left behind. */
function leaks(uses: Use[]) {
  if (uses.some((use) => use.resets && use.scope.kind === 'beforeEach')) return false
  const writers = uses.filter(
    ({ write, scope }) => write && (scope.kind === 'test' || scope.kind === 'beforeAll'),
  )
  return writers.some((writer) =>
    uses.some(
      (read) =>
        !read.write &&
        read.scope.kind === 'test' &&
        read.scope.node !== writer.scope.node &&
        !uses.some(
          (own) =>
            own.replaces && own.scope.node === read.scope.node && own.position < read.position,
        ),
    ),
  )
}

function candidates(context: Context) {
  const found: ts.Identifier[] = []
  const pending: ts.Node[] = [context.parsed.source]
  for (let node = pending.pop(); node; node = pending.pop()) {
    ts.forEachChild(node, (child) => {
      pending.push(child)
    })
    if (!ts.isVariableDeclaration(node) || !ts.isIdentifier(node.name)) continue
    if (!ts.isVariableStatement(node.parent.parent) || !sharedDeclaration(node, context)) continue
    const mutable = !(node.parent.flags & ts.NodeFlags.Const)
    if (mutable || collection(node.initializer)) found.push(node.name)
  }
  return found
}

function identifiers(source: ts.SourceFile) {
  const found: ts.Identifier[] = []
  const pending: ts.Node[] = [source]
  for (let node = pending.pop(); node; node = pending.pop()) {
    if (ts.isIdentifier(node)) found.push(node)
    ts.forEachChild(node, (child) => {
      pending.push(child)
    })
  }
  return found
}

/** Flag module or describe bindings that carry state from one test into another. */
export function checkSharedState(parsed: Syntax, profile: Profile, notes: Finding[]) {
  const context = { parsed, profile }
  const shared = candidates(context)
  if (!shared.length) return
  const all = identifiers(parsed.source)
  const symbol = (node: ts.Identifier) =>
    ts.isShorthandPropertyAssignment(node.parent)
      ? parsed.checker.getShorthandAssignmentValueSymbol(node.parent)
      : parsed.checker.getSymbolAtLocation(node)
  for (const name of shared) {
    const binding = symbol(name)
    const uses = all
      .filter((node) => node !== name && node.text === name.text)
      .filter((node) => symbol(node) === binding)
      .map((node) => useOf(node, context))
    if (!leaks(uses)) continue
    const message =
      'State written by one test or one-time hook is read by another; create it inside each test or reset it in beforeEach'
    notes.push(
      finding(
        { rule: 'QA-17', code: 'shared-state', severity: 'review', message },
        at(parsed.source, name.getStart()),
      ),
    )
  }
}
