import ts from 'typescript'

import type { Profile } from '../project/input.js'
import { at, literal, type Syntax, tagOf, unwrapped } from './ast.js'
import { caseArray, LIST_HINT, type Problem } from './case-data.js'
import type { Location } from './model.js'
import { runnerControl } from './runner.js'

/** Findings that mean a parameterized registration could not be expanded. */
export const PARAMETER_CODES = new Set([
  'unproven-case-list',
  'unsupported-case-loop',
  'case-data-property',
  'invalid-case-data-syntax',
  'empty-case-list',
])

export type Expansion = { titles: { title: string; location: Location }[] } | { problem: Problem }

interface Reference {
  owner: ts.VariableDeclaration | ts.ParameterDeclaration
  property: string
}

type Part = string | Reference

function declarationOf(node: ts.Identifier, checker: ts.TypeChecker) {
  return checker.getSymbolAtLocation(node)?.declarations?.[0]
}

function destructured(element: ts.BindingElement): Reference | undefined {
  const pattern = element.parent
  const property = element.propertyName ?? element.name
  const owner = pattern.parent
  if (!ts.isObjectBindingPattern(pattern) || !ts.isIdentifier(property)) return undefined
  if (element.initializer || element.dotDotDotToken) return undefined
  return ts.isVariableDeclaration(owner) || ts.isParameter(owner)
    ? { owner, property: property.text }
    : undefined
}

function reference(expression: ts.Expression, checker: ts.TypeChecker): Reference | undefined {
  const value = unwrapped(expression)
  if (ts.isIdentifier(value)) {
    const element = declarationOf(value, checker)
    return element && ts.isBindingElement(element) ? destructured(element) : undefined
  }
  if (!ts.isPropertyAccessExpression(value) || !ts.isIdentifier(value.expression)) return undefined
  const owner = declarationOf(value.expression, checker)
  return owner && (ts.isVariableDeclaration(owner) || ts.isParameter(owner))
    ? { owner, property: value.name.text }
    : undefined
}

/** Split a title into text and item references, when it uses any item property. */
function titleParts(node: ts.Expression, checker: ts.TypeChecker): Part[] | undefined {
  const value = unwrapped(node)
  const direct = reference(value, checker)
  if (direct) return [direct]
  if (!ts.isTemplateExpression(value)) return undefined
  const parts: Part[] = [value.head.text]
  for (const span of value.templateSpans) {
    const item = reference(span.expression, checker)
    if (!item) return undefined
    parts.push(item, span.literal.text)
  }
  return parts
}

/** Title and tag of a tagged case, in the form of a title that ends with its ID. */
function taggedParts(call: ts.CallExpression, checker: ts.TypeChecker): Part[] | undefined {
  const partsOf = (node: ts.Expression | undefined) => {
    const text = literal(node)
    if (text !== undefined) return [text]
    return node && titleParts(node, checker)
  }
  const [title, tag] = [partsOf(call.arguments[0]), partsOf(tagOf(call))]
  return title && tag ? [...title, ' [', ...tag, ']'] : undefined
}

function exitsEarly(node: ts.Node): boolean {
  if (ts.isReturnStatement(node) || ts.isThrowStatement(node)) return true
  if (ts.isFunctionLike(node)) return false
  return ts.forEachChild(node, (child) => exitsEarly(child) || undefined) ?? false
}

/** A registration site is the file or a describe callback, with no earlier exit. */
function registrationSite(node: ts.Statement, parsed: Syntax, profile: Profile): boolean {
  const block = node.parent
  if (!ts.isSourceFile(block) && !ts.isBlock(block)) return false
  const earlier = block.statements.slice(0, block.statements.indexOf(node))
  if (earlier.some(exitsEarly)) return false
  if (ts.isSourceFile(block)) return true
  const callback = block.parent
  if (!ts.isArrowFunction(callback) && !ts.isFunctionExpression(callback)) return false
  const suite = callback.parent
  if (!ts.isCallExpression(suite) || !ts.isExpressionStatement(suite.parent)) return false
  if (runnerControl(suite, parsed, profile)?.kind !== 'suite') return false
  return registrationSite(suite.parent, parsed, profile)
}

function plainLoop(loop: ts.ForOfStatement, parsed: Syntax, profile: Profile) {
  const body = ts.isBlock(loop.statement) ? [...loop.statement.statements] : [loop.statement]
  const registrations = body.every(
    (item) =>
      ts.isExpressionStatement(item) &&
      ts.isCallExpression(item.expression) &&
      !!runnerControl(item.expression, parsed, profile),
  )
  return registrations && !loop.awaitModifier && registrationSite(loop, parsed, profile)
}

const LOOP_HINT =
  'Register each case with for (const item of list) { test(item.title, ...) } at file or describe level, with no other statement in the loop'

function unsupported(): Expansion {
  return { problem: { code: 'unsupported-case-loop', message: LOOP_HINT } }
}

/** Return the for...of that owns the binding, a problem for unsupported iteration, or nothing. */
function loopOf({ owner }: Reference) {
  if (ts.isVariableDeclaration(owner)) {
    const loop = owner.parent.parent
    return ts.isForOfStatement(loop) ? { loop } : undefined
  }
  const call = owner.parent.parent
  const callee = ts.isCallExpression(call) ? call.expression : undefined
  return callee && ts.isPropertyAccessExpression(callee) ? { loop: undefined } : undefined
}

function propertyValue(item: ts.ObjectLiteralExpression, name: string) {
  const named = new Map<string, ts.ObjectLiteralElementLike>()
  for (const property of item.properties) {
    const key = property.name
    if (!key || !(ts.isIdentifier(key) || ts.isStringLiteral(key))) return undefined
    if (named.has(key.text)) return undefined
    named.set(key.text, property)
  }
  const found = named.get(name)
  return found && ts.isPropertyAssignment(found) ? found.initializer : undefined
}

function textOf(part: Part, item: ts.ObjectLiteralExpression, template: boolean) {
  if (typeof part === 'string') return part
  const value = propertyValue(item, part.property)
  if (!value) return undefined
  const number = unwrapped(value)
  if (template && ts.isNumericLiteral(number)) return String(Number(number.text))
  return literal(value)
}

function titleOf(element: ts.Expression, parts: Part[], source: ts.SourceFile) {
  const item = unwrapped(element)
  if (!ts.isObjectLiteralExpression(item)) return undefined
  const texts = parts.map((part) => textOf(part, item, parts.length > 1))
  if (texts.some((text) => text === undefined)) return undefined
  const first = parts.find((part) => typeof part !== 'string')
  const node = (first && propertyValue(item, first.property)) ?? item
  return {
    title: texts.join('').trim().replace(' [@', ' ['),
    location: at(source, node.getStart(source)),
  }
}

function rows(list: ts.Identifier, parts: Part[], parsed: Syntax): Expansion {
  const found = caseArray(list, parsed)
  if ('problem' in found) return found
  if (!found.array.elements.length) {
    const message = 'The case list is empty, so no case is registered. Add cases or remove the loop'
    return { problem: { code: 'empty-case-list', message } }
  }
  const titles = []
  for (const [index, element] of found.array.elements.entries()) {
    const title = titleOf(element, parts, found.source)
    if (!title) {
      const message =
        'Item ' +
        (index + 1) +
        ' of the case list must be a plain object, without spread or computed keys, holding each title property as a literal'
      return { problem: { code: 'case-data-property', message } }
    }
    titles.push(title)
  }
  return { titles }
}

type Loop = NonNullable<NonNullable<ReturnType<typeof loopOf>>['loop']>

/** The case must be a direct statement of a plain registration loop over a const item. */
function directCase(call: ts.CallExpression, loop: Loop, references: Reference[]) {
  const [first] = references
  const sameItem = references.every(({ owner }) => owner === first?.owner)
  const statement = call.parent
  const direct = statement === loop.statement || statement.parent === loop.statement
  const list = loop.initializer
  return sameItem && direct && (list.flags & ts.NodeFlags.Const) !== 0
}

/**
 * Expand a case title that reads a property of a loop item. Returns nothing for other dynamic
 * titles, and a problem when the shape is parameterized but cannot be proven statically.
 */
export function expandTitle(
  call: ts.CallExpression,
  parsed: Syntax,
  profile: Profile,
): Expansion | undefined {
  const [node] = call.arguments
  const parts = parsed.caseTags
    ? taggedParts(call, parsed.checker)
    : node && titleParts(node, parsed.checker)
  const references = parts?.filter((part): part is Reference => typeof part !== 'string') ?? []
  const [first] = references
  if (!parts || !first) return undefined
  const found = loopOf(first)
  if (!found) return undefined
  const { loop } = found
  if (!loop || !directCase(call, loop, references)) return unsupported()
  if (!plainLoop(loop, parsed, profile)) return unsupported()
  const list = unwrapped(loop.expression)
  if (ts.isIdentifier(list)) return rows(list, parts, parsed)
  return { problem: { code: 'unproven-case-list', message: 'Iterate a named list. ' + LIST_HINT } }
}
