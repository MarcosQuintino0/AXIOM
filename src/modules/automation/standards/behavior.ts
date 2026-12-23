import ts from 'typescript'

import { at, members, type Syntax, unwrapped } from './ast.js'
import type { Selection } from './model.js'
import { type Finding, finding } from './model.js'
import { cypressChain, playwrightPage, runnerPath } from './runner.js'

const WEB_MATCHERS = new Set([
  'toBeAttached',
  'toBeChecked',
  'toBeDisabled',
  'toBeEditable',
  'toBeEmpty',
  'toBeEnabled',
  'toBeFocused',
  'toBeHidden',
  'toBeInViewport',
  'toBeVisible',
  'toContainClass',
  'toContainText',
  'toHaveAccessibleDescription',
  'toHaveAccessibleErrorMessage',
  'toHaveAccessibleName',
  'toHaveAttribute',
  'toHaveClass',
  'toHaveCount',
  'toHaveCSS',
  'toHaveId',
  'toHaveJSProperty',
  'toHaveRole',
  'toHaveScreenshot',
  'toHaveText',
  'toHaveTitle',
  'toHaveURL',
  'toHaveValue',
  'toHaveValues',
  'toMatchAriaSnapshot',
  'toBeOK',
])
const EXPECT_MODIFIERS = new Set(['not', 'resolves', 'rejects'])
const PW_EQUALITY = new Set(['toBe', 'toEqual', 'toStrictEqual'])
const CHAI_EQUALITY = new Set(['equal', 'equals', 'eq', 'eql', 'eqls'])
const CHAI_CHAIN = new Set([
  'to',
  'be',
  'been',
  'is',
  'and',
  'has',
  'have',
  'with',
  'that',
  'which',
  'at',
  'of',
  'same',
  'deep',
])

type Scalar = string | number | boolean | null

function scalar(node: ts.Expression): Scalar | undefined {
  if (ts.isStringLiteralLike(node)) return node.text
  if (ts.isNumericLiteral(node)) return Number(node.text)
  if (node.kind === ts.SyntaxKind.TrueKeyword) return true
  if (node.kind === ts.SyntaxKind.FalseKeyword) return false
  return node.kind === ts.SyntaxKind.NullKeyword ? null : undefined
}

function sameOperand(left: ts.Expression, right: ts.Expression, checker: ts.TypeChecker) {
  const first = unwrapped(left)
  const second = unwrapped(right)
  if (ts.isIdentifier(first) && ts.isIdentifier(second)) {
    const binding = checker.getSymbolAtLocation(first)
    return (
      binding !== undefined &&
      first.text === second.text &&
      binding === checker.getSymbolAtLocation(second)
    )
  }
  const value = scalar(first)
  return value !== undefined && Object.is(value, scalar(second))
}

function equality(names: string[], cypress: boolean) {
  const matcher = names.at(-1) ?? ''
  const chain = names.slice(0, -1)
  return cypress
    ? CHAI_EQUALITY.has(matcher) && chain.every((part) => CHAI_CHAIN.has(part))
    : PW_EQUALITY.has(matcher) && chain.length === 0
}

function discarded(call: ts.CallExpression) {
  let node: ts.Node = call
  while (ts.isExpression(node.parent) && unwrapped(node.parent) === call) node = node.parent
  return ts.isExpressionStatement(node.parent) || ts.isVoidExpression(node.parent)
}

function asynchronous(kind: string[], names: string[]) {
  const matcher = names.at(-1) ?? ''
  const modifiers = names.slice(0, -1)
  if (!modifiers.every((part) => EXPECT_MODIFIERS.has(part))) return false
  return (
    WEB_MATCHERS.has(matcher) ||
    kind.includes('poll') ||
    modifiers.includes('resolves') ||
    modifiers.includes('rejects')
  )
}

function comparesItself(
  actual: ts.Expression | undefined,
  expected: ts.Expression | undefined,
  parsed: Syntax,
) {
  return actual && expected && sameOperand(actual, expected, parsed.checker)
}

function assertion(
  call: ts.CallExpression,
  parsed: Syntax,
  profile: Selection['profile'],
  notes: Finding[],
) {
  const { base, names } = members(call.expression)
  if (!ts.isCallExpression(base) || !names.length) return
  const { name, names: kind } = runnerPath(
    base.expression,
    parsed.checker,
    profile,
    parsed.fixtures,
  )
  if (name !== 'expect' || kind.some((part) => part !== 'soft' && part !== 'poll')) return
  const location = at(parsed.source, call.getStart())
  const [actual] = base.arguments
  const [expected] = call.arguments
  const cypress = profile === 'cypress'
  if (equality(names, cypress) && comparesItself(actual, expected, parsed)) {
    notes.push(
      finding(
        {
          rule: 'QA-10',
          code: 'self-comparison',
          severity: 'blocker',
          message: 'Assertion compares an operand with itself',
        },
        location,
      ),
    )
  }
  if (!cypress && discarded(call) && asynchronous(kind, names)) {
    notes.push(
      finding(
        {
          rule: 'QA-10',
          code: 'discarded-assertion',
          severity: 'blocker',
          message: 'Playwright assertion promise is discarded',
        },
        location,
      ),
    )
  }
}

function fixedWait(call: ts.CallExpression, parsed: Syntax, profile: Selection['profile']) {
  const { base, names } = members(call.expression)
  const [time] = call.arguments
  if (profile === 'cypress') {
    return (
      names.at(-1) === 'wait' &&
      time &&
      ts.isNumericLiteral(unwrapped(time)) &&
      cypressChain(base, parsed.checker)
    )
  }
  return (
    names.length === 1 && names[0] === 'waitForTimeout' && playwrightPage(base, parsed, profile)
  )
}

/** Check direct assertion and waiting idioms with conservative runner-specific recognition. */
export function checkBehavior(
  call: ts.CallExpression,
  parsed: Syntax,
  profile: Selection['profile'],
  notes: Finding[],
) {
  assertion(call, parsed, profile, notes)
  if (fixedWait(call, parsed, profile)) {
    notes.push(
      finding(
        {
          rule: 'QA-15',
          code: 'fixed-wait',
          severity: 'warning',
          message: 'Fixed wait found; prefer an observable condition',
        },
        at(parsed.source, call.getStart()),
      ),
    )
  }
}
