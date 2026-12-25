import ts from 'typescript'

import { alert, blocker, caseOf, type Issue } from './model.js'

const SCREEN_READS = new Set([
  'textContent',
  'innerText',
  'inputValue',
  'allTextContents',
  'allInnerTexts',
  'getAttribute',
  'innerHTML',
  'count',
])
const SNAPSHOTS = new Set(['toHaveScreenshot', 'toMatchSnapshot', 'toMatchAriaSnapshot'])
const VALUE_MATCHERS = new Set([
  'toBe',
  'toEqual',
  'toStrictEqual',
  'toContain',
  'toContainText',
  'toHaveText',
  'toHaveValue',
  'toHaveCount',
  'toHaveLength',
  'toBeGreaterThan',
  'toBeLessThan',
])
const SKIPPING = new Set(['skip', 'fixme', 'fail', 'only'])

function* nodes(root: ts.Node): Generator<ts.Node> {
  yield root
  const children: ts.Node[] = []
  ts.forEachChild(root, (child) => {
    children.push(child)
  })
  for (const child of children) yield* nodes(child)
}

interface Assertion {
  matcher: string
  args: readonly ts.Expression[]
  call: ts.CallExpression
}

function rootsAtExpect(expression: ts.Expression): boolean {
  if (ts.isPropertyAccessExpression(expression)) return rootsAtExpect(expression.expression)
  if (!ts.isCallExpression(expression)) return false
  const callee = expression.expression
  if (ts.isIdentifier(callee)) return callee.text === 'expect'
  return ts.isPropertyAccessExpression(callee) && callee.expression.getText() === 'expect'
}

function assertionOf(node: ts.Node): Assertion | undefined {
  if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression))
    return undefined
  if (!rootsAtExpect(node.expression.expression)) return undefined
  return { matcher: node.expression.name.text, args: node.arguments, call: node }
}

function readsScreen(node: ts.Node, tainted: Set<string>) {
  return [...nodes(node)].some(
    (item) =>
      (ts.isIdentifier(item) && tainted.has(item.text)) ||
      (ts.isCallExpression(item) &&
        ts.isPropertyAccessExpression(item.expression) &&
        SCREEN_READS.has(item.expression.name.text)),
  )
}

/** Variables whose value came from the screen, directly or through another such variable. */
function screenVariables(source: ts.SourceFile) {
  const tainted = new Set<string>()
  for (const node of nodes(source)) {
    if (!ts.isVariableDeclaration(node) || !node.initializer) continue
    if (ts.isIdentifier(node.name) && readsScreen(node.initializer, tainted))
      tainted.add(node.name.text)
  }
  return tainted
}

function lineOf(source: ts.SourceFile, node: ts.Node) {
  return `${source.fileName}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}`
}

function screenValueIssues(source: ts.SourceFile) {
  const tainted = screenVariables(source)
  const issues: Issue[] = []
  for (const node of nodes(source)) {
    const found = assertionOf(node)
    if (!found) continue
    const copied = found.args.some((arg) => readsScreen(arg, tainted))
    if (!copied && !SNAPSHOTS.has(found.matcher)) continue
    issues.push(
      alert(
        'valor-da-tela',
        lineOf(source, node),
        'O esperado veio da própria tela. Use o que o teste informou ou o que a regra manda.',
      ),
    )
  }
  return issues
}

function ignoredCalls(source: ts.SourceFile) {
  const issues: Issue[] = []
  for (const node of nodes(source)) {
    if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) continue
    const { name, expression } = node.expression
    if (
      SKIPPING.has(name.text) &&
      /^(?:test|it|describe|test\.describe)$/.test(expression.getText())
    )
      issues.push(
        blocker(
          'teste-ignorado',
          lineOf(source, node),
          'Remova skip, fixme, fail ou only. Defeito conhecido vai em "defeitos" e fica vermelho.',
        ),
      )
  }
  return issues
}

/** `getByText` with a label alone, such as 'Total:' or /Total:/. */
function isLabelAlone(node: ts.Node) {
  if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) return false
  const [text] = node.arguments
  if (node.expression.name.text !== 'getByText' || !text) return false
  if (ts.isStringLiteralLike(text)) return /:\s*$/.test(text.text)
  return ts.isRegularExpressionLiteral(text) && /:(?:\\s\*|\s)*\$?\/\w*$/.test(text.text)
}

/** The locator given to `expect` or `expect.soft`, when it is written there. */
function targetOf(expression: ts.Expression): ts.Expression | undefined {
  if (ts.isPropertyAccessExpression(expression)) return targetOf(expression.expression)
  if (!ts.isCallExpression(expression)) return undefined
  if (/^expect(?:\.soft)?$/.test(expression.expression.getText())) return expression.arguments[0]
  return targetOf(expression.expression)
}

/** `total.first()` is still the label `total`. */
function withoutPosition(node: ts.Expression): ts.Expression {
  if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) return node
  const { name, expression } = node.expression
  return ['first', 'last', 'nth'].includes(name.text) ? withoutPosition(expression) : node
}

/** Labels kept in a variable, a field or an object of page elements. */
function labelHolders(source: ts.SourceFile) {
  return [...nodes(source)].flatMap((node) => {
    const holds = (name: ts.Node, value: ts.Expression | undefined) =>
      value && isLabelAlone(withoutPosition(value)) ? [{ node, name: name.getText() }] : []
    if (ts.isVariableDeclaration(node) || ts.isPropertyDeclaration(node))
      return holds(node.name, node.initializer)
    if (ts.isPropertyAssignment(node)) return holds(node.name, node.initializer)
    return ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken
      ? holds(node.left, node.right)
      : []
  })
}

const LABEL =
  'O valor pode estar no elemento ao lado do rótulo. Localize a linha ou o grupo, ou procure o texto inteiro: getByText(`Total: ${valor}`).'

/** A value expected inside its label: when it moves to a sibling, the test fails by mistake. */
function labelIssues(source: ts.SourceFile) {
  const held = labelHolders(source)
  // A page object does not say what is expected of the label: remind without blocking.
  if (!source.fileName.endsWith('.spec.ts'))
    return held.map(({ node }) => alert('valor-preso-ao-rotulo', lineOf(source, node), LABEL))
  const names = new Set(held.map(({ name }) => name))
  return [...nodes(source)].flatMap((node) => {
    const found = assertionOf(node)
    if (!found || !['toHaveText', 'toContainText'].includes(found.matcher)) return []
    const target = targetOf(found.call.expression)
    if (!target) return []
    const label = withoutPosition(target)
    if (!isLabelAlone(label) && !names.has(label.getText())) return []
    return [blocker('valor-preso-ao-rotulo', lineOf(source, node), LABEL)]
  })
}

/** Words of an expected text, also when it is a regular expression or a constant. */
function literalText(node: ts.Expression): string | undefined {
  if (ts.isRegularExpressionLiteral(node))
    return /\p{L}{3,}.*\//u.test(node.text) ? node.text : undefined
  if (ts.isIdentifier(node)) return constantText(node)
  if (ts.isStringLiteralLike(node)) return node.text
  return ts.isNumericLiteral(node) && !['0', '1'].includes(node.text) ? node.text : undefined
}

/** The literal of a constant that only the assertion uses: typed on the screen, it is not invented. */
function constantText(name: ts.Identifier) {
  const uses = [...nodes(name.getSourceFile())].filter(
    (node): node is ts.Identifier => ts.isIdentifier(node) && node.text === name.text,
  )
  const [declared] = uses.flatMap(({ parent }) =>
    ts.isVariableDeclaration(parent) ? [parent] : [],
  )
  if (uses.length !== 2 || !declared?.initializer) return undefined
  return ts.isStringLiteralLike(declared.initializer) ? declared.initializer.text : undefined
}

function invariantTest(node: ts.Node, invariant: Set<string>) {
  if (!ts.isCallExpression(node) || !ts.isIdentifier(node.expression)) return false
  if (node.expression.text !== 'test') return false
  return invariant.has(caseOf(node) ?? '')
}

/** In a test justified only by an invariant, an expected literal must be a value it informed. */
function inventedExpectations(source: ts.SourceFile, invariant: Set<string>) {
  const literals = [...nodes(source)].filter(ts.isLiteralExpression).map((node) => node.text)
  const occurrences = (text: string) => literals.filter((item) => item === text).length
  const typed = [...nodes(source)]
    .filter(ts.isStringLiteralLike)
    .filter(
      ({ parent }) =>
        !(ts.isCallExpression(parent) && /\.getBy\w+$/.test(parent.expression.getText())),
    )
    .map(({ text }) => text)
  // A pattern around a value that the test informed, such as /Caneca Azul/, invents nothing.
  const informed = (text: string) =>
    text.startsWith('/') && typed.some((item) => /^[^/]{3,}$/.test(item) && text.includes(item))
  const tests = [...nodes(source)].filter((node) => invariantTest(node, invariant))
  return tests
    .flatMap((test) => [...nodes(test)])
    .flatMap((node) => {
      const found = assertionOf(node)
      if (!found || !VALUE_MATCHERS.has(found.matcher)) return []
      // Saying what must not appear, or that a call worked, invents no expected value.
      if (/\.not\.|\.status\(\)/.test(found.call.expression.getText())) return []
      const invented = found.args.some((arg) => {
        const text = literalText(arg)
        return text !== undefined && occurrences(text) === 1 && !informed(text)
      })
      return invented
        ? [
            blocker(
              'invariante-insuficiente',
              lineOf(source, node),
              'Número ou mensagem fixos exigem regra com fonte; invariante não basta.',
            ),
          ]
        : []
    })
}

/** Read one test or support file as text and report assertions that cannot be trusted. */
export function checkCode(file: string, text: string, invariant: Set<string>): Issue[] {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true)
  return [
    ...ignoredCalls(source),
    ...screenValueIssues(source),
    ...labelIssues(source),
    ...inventedExpectations(source, invariant),
  ]
}
