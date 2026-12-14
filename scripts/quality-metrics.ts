import type { Linter } from 'eslint'
import ts from 'typescript'

const measurements = new Map([
  ['complexity', /complexity of (\d+)\./],
  ['max-lines-per-function', /too many lines \((\d+)\)/],
  ['max-lines', /too many lines \((\d+)\)/],
  ['max-depth', /too deeply \((\d+)\)/],
])

function functionName(node: ts.SignatureDeclaration, source: ts.SourceFile): string {
  if (node.name) return node.name.getText(source)
  if (ts.isVariableDeclaration(node.parent) || ts.isPropertyAssignment(node.parent)) {
    return node.parent.name.getText(source)
  }
  return '<callback#' + callbackIndex(node) + '>'
}

// Anonymous callbacks in the same scope need separate limits, even on the same line.
function callbackIndex(target: ts.Node): number {
  let parent = target.parent
  while (parent.parent && !ts.isFunctionLike(parent)) parent = parent.parent
  let index = 0
  function count(node: ts.Node): void {
    if (node.pos > target.pos) return
    if (ts.isFunctionLike(node)) {
      if (!node.name) index++
      return
    }
    ts.forEachChild(node, count)
  }
  ts.forEachChild(parent, count)
  return index
}

function enclosingScope(source: ts.SourceFile, offset: number): string {
  const path: string[] = []
  function visit(node: ts.Node): void {
    if (node.getStart(source) > offset || offset >= node.end) return
    if (ts.isFunctionLike(node)) path.push(functionName(node, source))
    ts.forEachChild(node, visit)
  }
  visit(source)
  return path.join('/') || '<file>'
}

/** Measure a structural violation in its lexical scope. Unknown rules and messages fail closed. */
export function measure(source: ts.SourceFile, issue: Linter.LintMessage) {
  const rule = issue.ruleId
  if (!rule) return undefined
  const amount = Number(measurements.get(rule)?.exec(issue.message)?.[1])
  if (!Number.isSafeInteger(amount) || amount <= 0) return undefined
  const offset = source.getPositionOfLineAndCharacter(issue.line - 1, issue.column - 1)
  const scope = rule === 'max-lines' ? '<file>' : enclosingScope(source, offset)
  return { key: rule + ':' + scope, amount }
}
