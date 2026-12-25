import ts from 'typescript'

import { descendants } from './conditions.js'
import { blocker, type Issue } from './model.js'

/** The text of a literal or of a plain regular expression that stops right after the colon. */
function stopsAtLabel(node: ts.Expression | undefined) {
  if (!node) return false
  if (ts.isRegularExpressionLiteral(node)) return /:(?:\\s[*+?]?|\s)*\/[a-z]*$/.test(node.text)
  return ts.isStringLiteralLike(node) && /:\s*$/.test(node.text)
}

/** Finding "Total:" alone breaks as soon as the value moves to an element of its own. */
export function checkLocators(file: string, text: string): Issue[] {
  if (!/^(?:tests|src\/telas)\//.test(file)) return []
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true)
  return descendants(source)
    .filter(ts.isCallExpression)
    .filter(
      ({ expression, arguments: [wanted] }) =>
        ts.isPropertyAccessExpression(expression) &&
        expression.name.text === 'getByText' &&
        stopsAtLabel(wanted),
    )
    .map((call) =>
      blocker(
        'rotulo-sozinho',
        `${file}:${source.getLineAndCharacterOfPosition(call.getEnd()).line + 1}`,
        'Achar só o rótulo dá falso positivo quando o valor muda de elemento. Localize o grupo ou a ' +
          'linha e use toContainText("Total: R$ 5,00"), ou receba o valor: getByText(`Total: ${valor}`).',
      ),
    )
}
