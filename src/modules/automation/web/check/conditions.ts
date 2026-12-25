import ts from 'typescript'

import { blocker, type Issue } from './model.js'

const STATE = /^(?:count|is(?:Visible|Hidden|Enabled|Disabled|Checked|Editable))$/

export function descendants(root: ts.Node): ts.Node[] {
  const found: ts.Node[] = [root]
  ts.forEachChild(root, (child) => {
    found.push(...descendants(child))
  })
  return found
}

function readsState(node: ts.Node): boolean {
  return descendants(node).some(
    (item) =>
      ts.isAwaitExpression(item) &&
      ts.isCallExpression(item.expression) &&
      ts.isPropertyAccessExpression(item.expression.expression) &&
      STATE.test(item.expression.expression.name.text),
  )
}

/** The expression that decides whether something runs, when the node is a decision. */
function decision(node: ts.Node): ts.Expression | undefined {
  if (ts.isIfStatement(node)) return node.expression
  if (ts.isConditionalExpression(node)) return node.condition
  const short =
    ts.isBinaryExpression(node) &&
    ts.isExpressionStatement(node.parent) &&
    (node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken ||
      node.operatorToken.kind === ts.SyntaxKind.BarBarToken)
  return short ? node.left : undefined
}

/** Walking a list until the last page has to look at the screen to know when to stop. */
function endsLoop(node: ts.Node): boolean {
  if (!ts.isIfStatement(node)) return false
  const only = ts.isBlock(node.thenStatement)
    ? node.thenStatement.statements[0]
    : node.thenStatement
  if (!only || !(ts.isBreakStatement(only) || ts.isReturnStatement(only))) return false
  let parent = node.parent
  while (!ts.isFunctionLike(parent) && !ts.isSourceFile(parent)) {
    if (ts.isIterationStatement(parent, false)) return true
    parent = parent.parent
  }
  return false
}

function stateNames(nodes: ts.Node[]) {
  return new Set(
    nodes
      .filter(ts.isVariableDeclaration)
      .filter(
        ({ name, initializer }) => ts.isIdentifier(name) && initializer && readsState(initializer),
      )
      .map(({ name }) => name.getText()),
  )
}

/** A step that runs only when the screen allows it lets the test pass without exercising the rule. */
export function checkConditions(file: string, text: string): Issue[] {
  if (!/^(?:tests|src\/telas)\//.test(file)) return []
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true)
  const nodes = descendants(source)
  const names = stateNames(nodes)
  return nodes.flatMap((node) => {
    const condition = decision(node)
    if (!condition || endsLoop(node)) return []
    const named = descendants(condition).some(
      (item) => ts.isIdentifier(item) && names.has(item.text),
    )
    if (!named && !readsState(condition)) return []
    const line = source.getLineAndCharacterOfPosition(node.getStart()).line + 1
    return [
      blocker(
        'condicao-na-tela',
        `${file}:${line}`,
        'O passo só acontece se a tela deixar, e o teste passa sem exercitar a regra. ' +
          'Afirme com expect o que a tela mostra (opção ausente, botão desabilitado) ou aja sem condição.',
      ),
    ]
  })
}
