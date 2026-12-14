import ts from 'typescript'

export interface SourceFacts {
  lines: number
  complexity: number
  cliLogic: number[]
  declaredTypes: number | null
}

const branches = new Set([
  ts.SyntaxKind.IfStatement,
  ts.SyntaxKind.ForStatement,
  ts.SyntaxKind.ForInStatement,
  ts.SyntaxKind.ForOfStatement,
  ts.SyntaxKind.WhileStatement,
  ts.SyntaxKind.DoStatement,
  ts.SyntaxKind.CatchClause,
  ts.SyntaxKind.ConditionalExpression,
  ts.SyntaxKind.SwitchStatement,
])
const operators = new Set([
  ts.SyntaxKind.AmpersandAmpersandToken,
  ts.SyntaxKind.BarBarToken,
  ts.SyntaxKind.QuestionQuestionToken,
])

function decision(node: ts.Node) {
  return (
    branches.has(node.kind) ||
    (ts.isBinaryExpression(node) && operators.has(node.operatorToken.kind))
  )
}

function typeDeclaration(node: ts.Statement) {
  return ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node)
}

function exportedTypes(source: ts.SourceFile) {
  if (
    !source.statements.every(
      (row) => typeDeclaration(row) || ts.isImportDeclaration(row) || ts.isExportDeclaration(row),
    )
  )
    return null
  const first = source.statements.find(
    (row) =>
      typeDeclaration(row) &&
      ts.canHaveModifiers(row) &&
      ts.getModifiers(row)?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword),
  )
  return first ? source.getLineAndCharacterOfPosition(first.getStart(source)).line + 1 : null
}

function businessOperation(node: ts.Node) {
  if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) return false
  if (!['sort', 'toSorted', 'reduce', 'reduceRight'].includes(node.expression.name.text))
    return false
  const callback = node.arguments[0]
  return callback && (ts.isArrowFunction(callback) || ts.isFunctionExpression(callback))
}

/** Count nonblank lines and approximate the highest local decision count, resetting at functions. */
export function sourceFacts(source: ts.SourceFile, cli: boolean): SourceFacts {
  const lines = source.text.split(/\r?\n/).filter((row) => row.trim()).length
  let complexity = 0
  const cliLogic: number[] = []
  function visit(node: ts.Node, parent: { decisions: number }) {
    const scope = ts.isFunctionLike(node) ? { decisions: 1 } : parent
    if (decision(node)) scope.decisions++
    complexity = Math.max(complexity, scope.decisions)
    if (cli && businessOperation(node))
      cliLogic.push(source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1)
    ts.forEachChild(node, (child) => visit(child, scope))
  }
  visit(source, { decisions: 0 })
  return { lines, complexity, cliLogic, declaredTypes: exportedTypes(source) }
}
