import ts from 'typescript'

import { alert, blocker, type Issue } from './model.js'

const SAME_SHAPE = 3
/** Two copies already cost when they are long. In shorter pairs a table may hide the scenario. */
const LONG_PAIR = 12
const NOTED_PAIR = 6

export interface Spec {
  file: string
  text: string
}

interface WrittenTest {
  id: string
  line: number
  body: ts.Node
}

function descendants(root: ts.Node): ts.Node[] {
  const children: ts.Node[] = []
  ts.forEachChild(root, (child) => {
    children.push(child)
  })
  return [root, ...children.flatMap(descendants)]
}

function writtenTests(source: ts.SourceFile): WrittenTest[] {
  return descendants(source).flatMap((node) => {
    if (!ts.isCallExpression(node) || node.expression.getText() !== 'test') return []
    const [title, body] = [node.arguments[0], node.arguments.at(-1)]
    if (!title || !body || !ts.isStringLiteralLike(title) || !ts.isFunctionLike(body)) return []
    const id = /\[([^\]]+)\]\s*$/.exec(title.text)?.[1] ?? title.text
    const line = source.getLineAndCharacterOfPosition(node.getStart()).line + 1
    return [{ id, line, body }]
  })
}

/** The body with every literal erased, so that tests differing only in data look the same. */
function shape(node: ts.Node): string {
  if (ts.isLiteralExpression(node)) return '#'
  if (ts.isPrefixUnaryExpression(node) && ts.isNumericLiteral(node.operand)) return '#'
  const children: string[] = []
  ts.forEachChild(node, (child) => {
    children.push(shape(child))
  })
  const name = ts.isIdentifier(node) ? node.text : ''
  return `${node.kind}${name}(${children.join()})`
}

const statements = (node: ts.Node) =>
  ts.isFunctionLike(node) && 'body' in node && node.body && ts.isBlock(node.body)
    ? node.body.statements.length
    : 0

function groups<T>(items: T[], key: (item: T) => string) {
  const found = new Map<string, T[]>()
  for (const item of items) found.set(key(item), [...(found.get(key(item)) ?? []), item])
  return [...found.values()]
}

function copiedTests(file: string, tests: WrittenTest[], invariant: Set<string>): Issue[] {
  // An invariant case cannot live in a table, so repeating it is not a mistake.
  const comparable = tests.filter(({ id }) => !invariant.has(id))
  return groups(comparable, ({ body }) => shape(body)).flatMap((same) => {
    const [first] = same
    if (!first || same.length < 2) return []
    const steps = statements(first.body)
    if (same.length < SAME_SHAPE && steps < NOTED_PAIR) return []
    const report = same.length >= SAME_SHAPE || steps >= LONG_PAIR ? blocker : alert
    return report(
      'testes-iguais',
      `${file}:${first.line}`,
      `Só o dado muda entre ${same.map(({ id }) => id).join(', ')}. Use uma tabela de valores.`,
    )
  })
}

const LOCATOR = /^page\.(?:getBy[A-Z]\w*|locator)$/

/** The same page locator written in more than one test belongs to the page object. */
function repeatedLocators(specs: { file: string; tests: WrittenTest[] }[]): Issue[] {
  const uses = specs.flatMap(({ file, tests }) =>
    tests.flatMap(({ body, line }) => {
      const locators = descendants(body)
        .filter(ts.isCallExpression)
        .filter((call) => LOCATOR.test(call.expression.getText()))
      const texts = new Set(locators.map((call) => call.getText().replace(/\s+/g, ' ')))
      return [...texts].map((text) => ({ text, where: `${file}:${line}` }))
    }),
  )
  return groups(uses, ({ text }) => text)
    .filter((same) => same.length > 1)
    .map((same) =>
      blocker(
        'localizador-repetido',
        same[0]?.where ?? '',
        `${same[0]?.text ?? ''} aparece em ${same.length} testes. Ponha em src/telas.`,
      ),
    )
}

/** Repetition that would make one screen change break many tests. */
export function checkStructure(specs: Spec[], invariant: Set<string>): Issue[] {
  const parsed = specs.map(({ file, text }) => ({
    file,
    tests: writtenTests(ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true)),
  }))
  return [
    ...parsed.flatMap(({ file, tests }) => copiedTests(file, tests, invariant)),
    ...repeatedLocators(parsed),
  ]
}
