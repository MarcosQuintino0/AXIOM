import ts from 'typescript'

const literals = new Set([
  ts.SyntaxKind.TrueKeyword,
  ts.SyntaxKind.FalseKeyword,
  ts.SyntaxKind.NullKeyword,
])
const comparisons = new Set([
  'equal',
  'strictEqual',
  'deepEqual',
  'deepStrictEqual',
  'notEqual',
  'notStrictEqual',
  'notDeepEqual',
  'notDeepStrictEqual',
])

/** Restrict detection to primitive expressions with no runtime inputs, calls or property reads. */
export function constantValue(value: ts.Expression, known: ReadonlySet<string>): boolean {
  if (ts.isIdentifier(value)) return known.has(value.text)
  if (ts.isParenthesizedExpression(value) || ts.isAsExpression(value))
    return constantValue(value.expression, known)
  if (ts.isPrefixUnaryExpression(value)) return constantValue(value.operand, known)
  if (ts.isBinaryExpression(value))
    return constantValue(value.left, known) && constantValue(value.right, known)
  return ts.isLiteralExpression(value) || literals.has(value.kind)
}

/** A regression needs an observation, not just an equality between fixed fixture values. */
export function constantAssertion(
  call: ts.CallExpression,
  method: string,
  known: ReadonlySet<string>,
) {
  const [actual, expected] = call.arguments
  if (!actual || !constantValue(actual, known)) return false
  return (
    method === 'ok' || (comparisons.has(method) && !!expected && constantValue(expected, known))
  )
}
