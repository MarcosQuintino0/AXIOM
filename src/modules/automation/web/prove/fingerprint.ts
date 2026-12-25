import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseEnv } from 'node:util'

import ts from 'typescript'

import { digest } from '../../../../core/shared/hash.js'
import { inventoryCases } from '../../standards/inventory.js'
import { descendants } from '../check/conditions.js'
import { MECHANISM, SELECTION, sharedFiles } from '../files.js'

/** Files whose change can alter every test. */
const GLOBAL = ['package.json', 'package-lock.json', 'playwright.config.ts', ...MECHANISM]

/** Which system the suite tests. A proof of one environment says nothing about another. */
const ENVIRONMENT = ['QA_BASE_URL', 'QA_HOSTS_DE_TESTE']

/** A named piece of shared code. `always` marks what runs without being called by name. */
interface Piece {
  name: string
  text: string
  uses: Set<string>
  always: boolean
}

const printer = ts.createPrinter({ removeComments: true })

const parse = (file: string, text: string) =>
  ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true)

function piece(name: string, node: ts.Node, always = false): Piece {
  // Printed again without comments: a comment or a line break does not ask for a new proof.
  const text = printer.printNode(ts.EmitHint.Unspecified, node, node.getSourceFile())
  const uses = new Set(
    descendants(node)
      .filter(ts.isIdentifier)
      .map((item) => item.text),
  )
  return { name, text, uses, always }
}

const nameOf = (node: ts.NamedDeclaration, fallback: string) => node.name?.getText() ?? fallback

/** Fields and the constructor belong to the class; each method stands alone. */
function classPieces(node: ts.ClassDeclaration): Piece[] {
  const owner = nameOf(node, 'default')
  const parts = node.members.map((member) => {
    const callable = ts.isMethodDeclaration(member) || ts.isAccessor(member)
    return piece(callable ? member.name.getText() : owner, member)
  })
  return [...parts, ...(node.heritageClauses ?? []).map((clause) => piece(owner, clause))]
}

/** `base.extend({ ... })` gives each fixture its own piece, so that a new one changes no test. */
function fixturePieces(value: ts.Expression | undefined): Piece[] | undefined {
  if (!value || !ts.isCallExpression(value)) return undefined
  const [fixtures] = value.arguments
  const callee = value.expression
  if (!ts.isPropertyAccessExpression(callee) || callee.name.text !== 'extend') return undefined
  if (!fixtures || !ts.isObjectLiteralExpression(fixtures)) return undefined
  const own = fixtures.properties.map((item) => {
    const automatic = !item.name || /\bauto:\s*true\b/.test(item.getText())
    return piece(item.name?.getText() ?? '', item, automatic)
  })
  // `base.extend({ ... }).extend({ ... })`: what comes before is read too, or kept whole.
  const before = fixturePieces(callee.expression) ?? [piece('', callee.expression, true)]
  return [...before, ...own]
}

const alias = (name: string, original: string): Piece => ({
  name,
  text: '',
  uses: new Set([original]),
  always: false,
})

/** `import { criar as criarCliente }`: the new name leads to the piece with the original one. */
function aliases(source: ts.SourceFile): Piece[] {
  return descendants(source).flatMap((node) => {
    if (ts.isImportSpecifier(node) || ts.isExportSpecifier(node))
      return node.propertyName ? [alias(node.name.text, node.propertyName.text)] : []
    if (ts.isImportClause(node) && node.name) return [alias(node.name.text, 'default')]
    const main =
      (ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node)) &&
      node.modifiers?.some(({ kind }) => kind === ts.SyntaxKind.DefaultKeyword)
    return main && node.name ? [alias('default', node.name.text)] : []
  })
}

function statementPieces(node: ts.Statement): Piece[] {
  // Types and imports have no effect on what a test does.
  if (ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node)) return []
  if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) return []
  if (ts.isClassDeclaration(node)) return classPieces(node)
  if (ts.isFunctionDeclaration(node)) return [piece(nameOf(node, 'default'), node)]
  if (!ts.isVariableStatement(node)) return [piece('', node, true)]
  return node.declarationList.declarations.flatMap((item) => {
    if (!ts.isIdentifier(item.name)) return [piece('', item, true)]
    return fixturePieces(item.initializer) ?? [piece(item.name.text, item)]
  })
}

/** Everything the starting names reach, by name. A shared name includes too much, never too little. */
function reached(pieces: Piece[], start: Set<string>) {
  const names = new Set(start)
  const found = new Set<Piece>()
  for (let size = -1; size !== found.size;) {
    size = found.size
    for (const item of pieces) {
      if (found.has(item) || !(item.always || names.has(item.name))) continue
      found.add(item)
      for (const used of item.uses) names.add(used)
    }
  }
  return [...found].map(({ name, text }) => name + text).sort()
}

/** The spec without the tests of the other cases. */
function ownText(source: ts.SourceFile, start: number, starts: Set<number>) {
  const others = descendants(source)
    .filter((node) => ts.isCallExpression(node) && starts.has(node.getStart()))
    .filter((node) => node.getStart() !== start)
    .map((node) => [node.getStart(), node.getEnd()] as const)
    .sort(([left], [right]) => right - left)
  let text = source.text
  for (const [from, to] of others) text = text.slice(0, from) + 'null' + text.slice(to)
  const own = piece('', parse(source.fileName, text), true)
  // Importing is not using: each case reaches only the names that its own code mentions.
  const mentioned = parse(source.fileName, text)
    .statements.filter((node) => !ts.isImportDeclaration(node))
    .flatMap((node) => [...piece('', node).uses])
  // The emptied calls leave no trace, so that adding or removing a neighbor changes nothing.
  return { uses: new Set(mentioned), text: own.text.replace(/^\s*null;\r?\n?/gm, '') }
}

/** The address in use, as the suite reads it: the process first and then the `.env` file. */
function environment(suite: string) {
  const file = join(suite, '.env')
  const written = existsSync(file) ? parseEnv(readFileSync(file, 'utf8')) : {}
  return ENVIRONMENT.map((name) => process.env[name] ?? written[name] ?? '')
}

/**
 * What can change the result of each case: its test, the shared code it reaches and the settings.
 * A case whose fingerprint is the same keeps the evidence of its last proof.
 */
export function fingerprints(suite: string): Map<string, string> {
  const read = (file: string) => readFileSync(join(suite, file), 'utf8')
  const shared = sharedFiles(suite)
  const code = shared.filter((file) => file.endsWith('.ts') && !MECHANISM.includes(file))
  const whole = [...GLOBAL, ...shared.filter((file) => !file.endsWith('.ts'))]
  const base = [
    ...whole.map((file) => (existsSync(join(suite, file)) ? digest(read(file)) : '')),
    ...environment(suite),
  ]
  const parsed = code.map((file) => parse(file, read(file)))
  const { cases } = inventoryCases(suite, SELECTION)
  const sources = new Map(cases.map(({ file }) => [file, parse(file, read(file))]))
  const pieces = [
    ...parsed.flatMap(({ statements }) => statements.flatMap(statementPieces)),
    ...[...parsed, ...sources.values()].flatMap(aliases),
  ]
  const positions = cases.flatMap(({ id, file, line = 1, column = 1 }) => {
    const source = sources.get(file)
    if (!source) return []
    return [{ id, source, start: source.getPositionOfLineAndCharacter(line - 1, column - 1) }]
  })
  return new Map(
    positions.map(({ id, source, start }) => {
      const mine = positions.filter((item) => item.source === source)
      const own = ownText(source, start, new Set(mine.map((item) => item.start)))
      return [id, digest(JSON.stringify([base, own.text, reached(pieces, own.uses)]))]
    }),
  )
}
