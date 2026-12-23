import ts from 'typescript'

import type { Profile } from '../project/input.js'
import { at, calls, members, type Syntax } from './ast.js'
import type { Finding } from './model.js'
import { checkDeclaration } from './names.js'
import { PARAMETER_CODES } from './parameters.js'
import { runnerPath } from './runner.js'

const HELPER_COMPARISONS = new Set(['conferirCampos', 'lerEConferir'])
const CAPTURE_FIXTURES = new Set(['captura', 'capture'])
const EXPECT_VARIANTS = new Set(['soft', 'poll'])

type Callback = ts.ArrowFunction | ts.FunctionExpression

export interface MeasuredFunction {
  name: string
  line: number
  lines: number
}

export interface MeasuredTest {
  id: string | null
  line: number
  lines: number
  comparisons: number
}

/** One runner registration, holding every case ID that it expands to. */
export interface Registration {
  line: number
  lines: number
  tests: MeasuredTest[]
}

function isJsDoc(node: ts.Node) {
  return node.kind >= ts.SyntaxKind.FirstJSDocNode && node.kind <= ts.SyntaxKind.LastJSDocNode
}

function markToken(source: ts.SourceFile, token: ts.Node, lines: Set<number>) {
  const starts = source.getLineStarts()
  const first = source.getLineAndCharacterOfPosition(token.getStart(source)).line
  const last = source.getLineAndCharacterOfPosition(token.end).line
  for (let line = first; line <= last; line++)
    if (source.text.slice(starts[line], starts[line + 1]).trim()) lines.add(line)
}

/** Count the distinct lines that hold a token of any of the given nodes. */
export function codeLines(source: ts.SourceFile, nodes: readonly ts.Node[]) {
  const lines = new Set<number>()
  const pending = [...nodes]
  for (let node = pending.pop(); node; node = pending.pop()) {
    if (isJsDoc(node)) continue
    const children = node.getChildren(source)
    if (children.length) pending.push(...children)
    else if (node.getWidth(source)) markToken(source, node, lines)
  }
  return lines.size
}

function bodyLines(source: ts.SourceFile, body: ts.ConciseBody) {
  return codeLines(source, ts.isBlock(body) ? body.statements : [body])
}

function isCaptureFixture(node: ts.Expression, checker: ts.TypeChecker) {
  if (!ts.isIdentifier(node)) return false
  const binding = checker.getSymbolAtLocation(node)?.declarations?.[0]
  if (!binding || !ts.isBindingElement(binding)) return false
  const property = binding.propertyName ?? binding.name
  return (
    ts.isIdentifier(property) &&
    CAPTURE_FIXTURES.has(property.text) &&
    ts.isParameter(binding.parent.parent)
  )
}

function isComparison(call: ts.CallExpression, parsed: Syntax, profile: Profile) {
  const runner = runnerPath(call.expression, parsed.checker, profile, parsed.fixtures)
  if (runner.name === 'expect') {
    const [variant, ...rest] = runner.names
    return variant === undefined || (!rest.length && EXPECT_VARIANTS.has(variant))
  }
  const { base, names } = members(call.expression)
  const last = names.at(-1) ?? (ts.isIdentifier(base) ? base.text : '')
  if (HELPER_COMPARISONS.has(last)) return true
  return names.length === 1 && last === 'equal' && isCaptureFixture(base, parsed.checker)
}

function comparisons(callback: Callback, parsed: Syntax, profile: Profile) {
  let count = 0
  for (const call of calls(parsed.source)) {
    const inside = call.pos >= callback.body.pos && call.end <= callback.body.end
    if (inside && isComparison(call, parsed, profile)) count++
  }
  return count
}

function callbacksOf(call: ts.CallExpression) {
  return call.arguments.filter(
    (node): node is Callback => ts.isArrowFunction(node) || ts.isFunctionExpression(node),
  )
}

function registrationOf(
  call: ts.CallExpression,
  ids: (string | null)[],
  parsed: Syntax,
  profile: Profile,
): Registration {
  const callback = callbacksOf(call).at(-1)
  const line = at(parsed.source, call.getStart()).line ?? 1
  const lines = callback ? bodyLines(parsed.source, callback.body) : 0
  const count = callback ? comparisons(callback, parsed, profile) : 0
  return { line, lines, tests: ids.map((id) => ({ id, line, lines, comparisons: count })) }
}

/**
 * Collect the case registrations of a spec, expanding parameterized lists like the case inventory,
 * plus the callbacks of every suite and case so that they are not measured again as functions.
 */
export function measureSpec(parsed: Syntax, profile: Profile, problems: Finding[]) {
  const registrations: Registration[] = []
  const runnerCallbacks = new Set<ts.Node>()
  for (const call of calls(parsed.source)) {
    const notes: Finding[] = []
    const { isCase, registration, declared, expanded } = checkDeclaration(
      call,
      parsed,
      profile,
      notes,
    )
    problems.push(...notes.filter(({ code }) => PARAMETER_CODES.has(code)))
    if (registration) for (const callback of callbacksOf(call)) runnerCallbacks.add(callback)
    if (!isCase) continue
    const found = expanded ?? (declared ? [declared] : [])
    const ids = found.length ? found.map(({ id }) => id) : [null]
    registrations.push(registrationOf(call, ids, parsed, profile))
  }
  return { registrations, runnerCallbacks }
}

function nameOf(node: ts.FunctionLikeDeclaration) {
  if (ts.isConstructorDeclaration(node)) return 'constructor'
  const parent = node.parent
  const named =
    node.name ??
    (ts.isVariableDeclaration(parent) ||
    ts.isPropertyAssignment(parent) ||
    ts.isPropertyDeclaration(parent)
      ? parent.name
      : undefined)
  if (!named) return '(anonymous)'
  return ts.isIdentifier(named) || ts.isStringLiteral(named) || ts.isPrivateIdentifier(named)
    ? named.text
    : '(anonymous)'
}

function hasBody(node: ts.Node): node is ts.FunctionLikeDeclaration & { body: ts.ConciseBody } {
  return ts.isFunctionLike(node) && 'body' in node && node.body !== undefined
}

/** Measure every function and method with a body, in source order, except the excluded nodes. */
export function measureFunctions(
  source: ts.SourceFile,
  excluded: ReadonlySet<ts.Node> = new Set(),
) {
  const found: MeasuredFunction[] = []
  const visit = (node: ts.Node) => {
    if (hasBody(node) && !excluded.has(node))
      found.push({
        name: nameOf(node),
        line: at(source, node.getStart(source)).line ?? 1,
        lines: bodyLines(source, node.body),
      })
    ts.forEachChild(node, visit)
  }
  visit(source)
  return found
}
