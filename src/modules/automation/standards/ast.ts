import ts from 'typescript'

import { finding, type Location, type Source } from './model.js'

/** Runner bindings that verified local modules export, keyed by the import specifier in the spec. */
export type Fixtures = ReadonlyMap<string, ReadonlyMap<string, 'test' | 'expect'>>

/** A source parsed in isolation, with its own binder. */
export interface ParsedSource {
  source: ts.SourceFile
  diagnostics: readonly ts.Diagnostic[]
  checker: ts.TypeChecker
}

/** Case data modules that a spec may import, keyed by the specifier written in the spec. */
export type DataModules = (specifier: string) => ParsedSource | undefined

/**
 * Parse only the bytes supplied by the inventory. The compiler host cannot read imports or libraries.
 * The returned `fixtures` and `data` stay empty unless a project-aware parser resolves them.
 */
export function syntax({ file, text }: Source): Syntax {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true)
  const program = ts.createProgram({
    rootNames: [file],
    options: { noLib: true, noResolve: true, allowJs: true, types: [] },
    host: {
      getSourceFile: (name) => (name === file ? source : undefined),
      getDefaultLibFileName: () => '',
      writeFile: () => undefined,
      getCurrentDirectory: () => '',
      getDirectories: () => [],
      fileExists: (name) => name === file,
      readFile: (name) => (name === file ? text : undefined),
      getCanonicalFileName: (name) => name,
      useCaseSensitiveFileNames: () => true,
      getNewLine: () => '\n',
    },
  })
  const diagnostics = program.getSyntacticDiagnostics(source)
  const fixtures: Fixtures = new Map()
  const checker = program.getTypeChecker()
  return { source, diagnostics, checker, fixtures, data: undefined }
}

export interface Syntax extends ParsedSource {
  fixtures: Fixtures
  data: DataModules | undefined
  /** The suite writes the case ID as a runner tag, `{ tag: '@BUS-01' }`, and not in the title. */
  caseTags?: boolean | undefined
}

/** The `tag` option of a runner declaration, when the call has one. */
export function tagOf(call: ts.CallExpression): ts.Expression | undefined {
  const options = call.arguments[1]
  if (!options || !ts.isObjectLiteralExpression(options)) return undefined
  const tag = options.properties.find(
    (item): item is ts.PropertyAssignment =>
      ts.isPropertyAssignment(item) && item.name.getText() === 'tag',
  )
  return tag?.initializer
}

/** Give a tagged case the form every rule already reads: the behavior and then the ID. */
export const withCaseTag = (title: string, tag: string) => `${title} [${tag.replace(/^@/, '')}]`

/** Share parse failures between the standards report and the case inventory. */
export function syntaxProblem(parsed: Syntax) {
  const [invalid] = parsed.diagnostics
  if (!invalid) return undefined
  return finding(
    {
      rule: 'QA-25',
      code: 'invalid-spec-syntax',
      severity: 'blocker',
      message: 'Unable to parse spec (TS' + invalid.code + ')',
    },
    at(parsed.source, invalid.start ?? 0),
  )
}

/** Attach one-based source coordinates. */
export function at(source: ts.SourceFile, offset: number): Location {
  const point = source.getLineAndCharacterOfPosition(offset)
  return { file: source.fileName, line: point.line + 1, column: point.character + 1 }
}

/** Unwrap transparent parentheses and type syntax without evaluating a value. */
export function unwrapped(node: ts.Expression): ts.Expression {
  let value = node
  while (
    ts.isParenthesizedExpression(value) ||
    ts.isAsExpression(value) ||
    ts.isTypeAssertionExpression(value) ||
    ts.isNonNullExpression(value) ||
    ts.isSatisfiesExpression(value)
  )
    value = value.expression
  return value
}

/** Accept only strings whose value is encoded in one literal. */
export function literal(node: ts.Expression | undefined) {
  if (!node) return undefined
  const value = unwrapped(node)
  return ts.isStringLiteralLike(value) ? value.text : undefined
}

interface Member {
  base: ts.Expression
  name: string
}

function member(node: ts.Expression): Member | undefined {
  if (ts.isPropertyAccessExpression(node)) return { base: node.expression, name: node.name.text }
  if (!ts.isElementAccessExpression(node)) return undefined
  const name = literal(node.argumentExpression)
  return name === undefined ? undefined : { base: node.expression, name }
}

/** Split a direct property chain while preserving the root expression and property order. */
export function members(expression: ts.Expression) {
  let base = unwrapped(expression)
  const names: string[] = []
  for (let part = member(base); part; part = member(base)) {
    names.unshift(part.name)
    base = unwrapped(part.base)
  }
  return { base, names }
}

/** Yield call sites without executing or importing the inspected source. */
export function* calls(source: ts.SourceFile) {
  const pending: ts.Node[] = [source]
  for (let node = pending.pop(); node; node = pending.pop()) {
    if (ts.isCallExpression(node)) yield node
    const children: ts.Node[] = []
    ts.forEachChild(node, (child) => {
      children.push(child)
    })
    pending.push(...children.reverse())
  }
}
