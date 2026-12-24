import ts from 'typescript'

import { alert, blocker, type Issue } from './model.js'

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

/** A label found alone: when the value moves to a sibling element, the test fails by mistake. */
function labelIssues(source: ts.SourceFile) {
  return [...nodes(source)].flatMap((node) => {
    if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) return []
    const [text] = node.arguments
    if (node.expression.name.text !== 'getByText' || !text || !ts.isStringLiteralLike(text))
      return []
    if (!/:\s*$/.test(text.text)) return []
    return [
      blocker(
        'valor-preso-ao-rotulo',
        lineOf(source, node),
        'O valor pode estar no elemento ao lado do rótulo. Localize a linha ou o grupo, ou procure o texto inteiro: getByText(`Total: ${valor}`).',
      ),
    ]
  })
}

function literalText(node: ts.Expression) {
  if (ts.isStringLiteralLike(node)) return node.text
  return ts.isNumericLiteral(node) && !['0', '1'].includes(node.text) ? node.text : undefined
}

function invariantTest(node: ts.Node, invariant: Set<string>) {
  if (!ts.isCallExpression(node) || !ts.isIdentifier(node.expression)) return false
  const [title] = node.arguments
  if (node.expression.text !== 'test' || !title || !ts.isStringLiteralLike(title)) return false
  return invariant.has(/\[([^\]]+)\]\s*$/.exec(title.text)?.[1] ?? '')
}

/** In a test justified only by an invariant, an expected literal must be a value it informed. */
function inventedExpectations(source: ts.SourceFile, invariant: Set<string>) {
  const literals = [...nodes(source)].filter(ts.isLiteralExpression).map((node) => node.text)
  const occurrences = (text: string) => literals.filter((item) => item === text).length
  const tests = [...nodes(source)].filter((node) => invariantTest(node, invariant))
  return tests
    .flatMap((test) => [...nodes(test)])
    .flatMap((node) => {
      const found = assertionOf(node)
      if (!found || !VALUE_MATCHERS.has(found.matcher)) return []
      const invented = found.args.some((arg) => {
        const text = literalText(arg)
        return text !== undefined && occurrences(text) === 1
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
