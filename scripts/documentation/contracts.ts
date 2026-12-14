import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import ts from 'typescript'

import { read } from '../../src/core/persistence/json.js'

interface PackageInfo {
  name: string
  version: string
  scripts: Record<string, string>
  bin: { qa: string }
  exports: { './regression': { types: string; default: string } }
}

function source(root: string, path: string) {
  return ts.createSourceFile(
    path,
    readFileSync(join(root, path), 'utf8'),
    ts.ScriptTarget.Latest,
    true,
  )
}

function standaloneCommands(root: string) {
  const commands: string[] = []
  function inspect(node: ts.Node) {
    if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken &&
      ts.isIdentifier(node.left) &&
      node.left.text === 'command' &&
      ts.isStringLiteral(node.right)
    ) {
      commands.push(node.right.text)
    }
    ts.forEachChild(node, inspect)
  }
  const file = source(root, 'src/cli.ts')
  for (const statement of file.statements) {
    if (ts.isFunctionDeclaration(statement) && statement.name?.text === 'main' && statement.body)
      inspect(statement.body)
  }
  if (!commands.includes('help')) throw new Error('Cannot locate main() command dispatch')
  return commands
}

function workspaceCommands(root: string) {
  const file = source(root, 'src/cli/workspace.ts')
  const entries = file.statements
    .filter(ts.isVariableStatement)
    .flatMap((item) => [...item.declarationList.declarations])
  const registry = entries.find(
    (entry) => entry.name.getText() === 'workspaceCommands',
  )?.initializer
  if (!registry || !ts.isObjectLiteralExpression(registry))
    throw new Error('Cannot locate workspaceCommands')
  return registry.properties.map((property) => {
    if (!property.name || !(ts.isIdentifier(property.name) || ts.isStringLiteral(property.name)))
      throw new Error('Unsupported workspace command declaration')
    return property.name.text
  })
}

function regressionInput(root: string, manifest: PackageInfo) {
  const entry = manifest.exports['./regression']
  if (
    entry.default !== './dist/modules/lifecycle-regression.js' ||
    entry.types !== entry.default.replace(/\.js$/, '.d.ts')
  )
    throw new Error('Check regression entry point and types')
  const file = source(root, 'src/modules/lifecycle-regression.ts')
  const contract = file.statements
    .filter(ts.isInterfaceDeclaration)
    .find((item) => item.name.text === 'RegressionInput')
  const implementation = file.statements
    .filter(ts.isFunctionDeclaration)
    .find((item) => item.name?.text === 'runRegression')
  if (
    !contract ||
    !implementation ||
    ![contract, implementation].every((item) =>
      item.modifiers?.some((mod) => mod.kind === ts.SyntaxKind.ExportKeyword),
    )
  )
    throw new Error('Missing exported regression contract')
  return contract.members.map((item) => item.getText().replace(/\s+/g, ' '))
}

/** Read the two actual dispatch tables and the published regression contract without running commands. */
export function readContracts(root: string) {
  const manifest = read<PackageInfo>(join(root, 'package.json'))
  if (manifest.bin.qa !== './src/cli.mjs' || manifest.scripts.qa !== 'node src/cli.mjs')
    throw new Error('Check the public CLI launcher and npm run qa')
  const standalone = standaloneCommands(root)
  const workspace = workspaceCommands(root)
  const commands = new Set([...standalone, ...workspace])
  if (commands.size !== standalone.length + workspace.length)
    throw new Error('Ambiguous command routing')
  return { manifest, standalone, workspace, commands, regression: regressionInput(root, manifest) }
}
export type Contracts = ReturnType<typeof readContracts>
