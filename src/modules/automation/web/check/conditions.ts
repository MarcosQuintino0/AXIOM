import ts from 'typescript'

import { blocker, type Issue } from './model.js'

const STATE = /^(?:count|is(?:Visible|Hidden|Enabled|Disabled|Checked|Editable))$/

/** Every node of a syntax tree, the root included. */
export function descendants(root: ts.Node): ts.Node[] {
  const found: ts.Node[] = [root]
  ts.forEachChild(root, (child) => {
    found.push(...descendants(child))
  })
  return found
}

/** Without the functions given as arguments: what they read stays inside them. */
function ownNodes(root: ts.Node): ts.Node[] {
  const found: ts.Node[] = [root]
  ts.forEachChild(root, (child) => {
    if (!ts.isFunctionLike(child)) found.push(...ownNodes(child))
  })
  return found
}

function readsState(node: ts.Node): boolean {
  return ownNodes(node).some(
    (item) =>
      ts.isAwaitExpression(item) &&
      ownNodes(item.expression).some(
        (part) =>
          ts.isCallExpression(part) &&
          ts.isPropertyAccessExpression(part.expression) &&
          STATE.test(part.expression.name.text),
      ),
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

function enclosingFunction(node: ts.Node): ts.Node {
  let parent = node.parent
  while (!ts.isFunctionLike(parent) && !ts.isSourceFile(parent)) parent = parent.parent
  return parent
}

/** Whether a name holds what the screen showed, in the nearest function that declares it. */
function holdsState(name: ts.Identifier): boolean {
  for (let scope = enclosingFunction(name); ; scope = enclosingFunction(scope)) {
    const declared = descendants(scope)
      .filter((item) => ts.isVariableDeclaration(item) || ts.isParameter(item))
      .filter((item) => (ts.isParameter(item) ? item.parent : enclosingFunction(item)) === scope)
      .filter((item) => ts.isIdentifier(item.name) && item.name.text === name.text)
    if (declared.length)
      return declared.some(({ initializer }) => !!initializer && readsState(initializer))
    if (ts.isSourceFile(scope)) return false
  }
}

/** A step that runs only when the screen allows it lets the test pass without exercising the rule. */
export function checkConditions(file: string, text: string): Issue[] {
  if (!/^(?:tests|telas)\//.test(file)) return []
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true)
  const nodes = descendants(source)
  return nodes.flatMap((node) => {
    const condition = decision(node)
    if (!condition || endsLoop(node)) return []
    const named = descendants(condition).some((item) => ts.isIdentifier(item) && holdsState(item))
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
