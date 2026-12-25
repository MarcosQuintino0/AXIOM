import ts from 'typescript'

import { descendants } from './conditions.js'
import { blocker, caseOf, type Issue } from './model.js'

const PARTS = ['Preparação', 'Ação', 'Validação']

const PARTS_HELP =
  'Divida o teste com os comentários "// Preparação", "// Ação" e "// Validação", nesta ordem, para ele ser lido como uma história.'

const TITLE_HELP =
  'Comece com "deve" ou "não deve" e diga a condição: "deve recusar o cadastro quando o SKU já existe".'

const LIST_HELP =
  'Lista de casos leva só valor simples. Quando muda o que se faz ou o que se confere, escreva um teste para cada caso.'

const lineOf = (node: ts.Node) => {
  const source = node.getSourceFile()
  return `${source.fileName}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}`
}

/** The fixed start of a title, before any value of a list. */
function titleStart(node: ts.Expression | undefined) {
  if (!node) return ''
  if (ts.isTemplateExpression(node)) return node.head.text
  return ts.isStringLiteralLike(node) ? node.text : ''
}

function inOrder(body: string) {
  const places = PARTS.map((part) => body.search(new RegExp(`^\\s*// ${part}(?:: .*)?\\s*$`, 'm')))
  return places.every((place, index) => place >= 0 && place > (places[index - 1] ?? -1))
}

function testIssues(source: ts.SourceFile): Issue[] {
  return descendants(source)
    .filter(ts.isCallExpression)
    .filter((call) => call.expression.getText() === 'test')
    .flatMap((call) => {
      const [title] = call.arguments
      const body = call.arguments.at(-1)
      const where = `${lineOf(call)} ${caseOf(call) ?? ''}`.trim()
      return [
        ...(/^(?:deve|não deve) \S/.test(titleStart(title))
          ? []
          : [blocker('titulo-do-teste', where, TITLE_HELP)]),
        ...(body && inOrder(body.getText()) ? [] : [blocker('tres-partes', where, PARTS_HELP)]),
      ]
    })
}

function listIssues(source: ts.SourceFile): Issue[] {
  return descendants(source)
    .filter(ts.isArrayLiteralExpression)
    .filter((list) =>
      list.elements.some(
        (item) =>
          ts.isObjectLiteralExpression(item) &&
          item.properties.some(
            (property) =>
              ts.isMethodDeclaration(property) ||
              (ts.isPropertyAssignment(property) && ts.isFunctionLike(property.initializer)),
          ),
      ),
    )
    .map((list) => blocker('funcao-na-lista', lineOf(list), LIST_HELP))
}

/** A one-letter name makes the reader look for what it means. */
function nameIssues(source: ts.SourceFile): Issue[] {
  return descendants(source)
    .filter((node) => ts.isVariableDeclaration(node) || ts.isParameter(node))
    .flatMap(({ name }) => (ts.isIdentifier(name) && /^\p{L}$/u.test(name.text) ? [name] : []))
    .map((name) =>
      blocker(
        'nome-curto',
        lineOf(name),
        `Troque "${name.text}" por um nome que diga o que ele é.`,
      ),
    )
}

/** How the code reads. A person must follow a test without opening another file. */
export function checkWriting(file: string, text: string): Issue[] {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true)
  if (!file.endsWith('.spec.ts')) return nameIssues(source)
  return [...testIssues(source), ...listIssues(source), ...nameIssues(source)]
}
