import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import ts from 'typescript'

import { type Contracts, readContracts } from '../documentation/contracts.js'
import { usage } from '../documentation/usage.js'
import { type Descriptor, descriptors, skillBindings } from './descriptors.js'

function invocation(tool: Descriptor, symbol: string) {
  const syntax = ts.transpileModule(tool.example, {
    reportDiagnostics: true,
    compilerOptions: { target: ts.ScriptTarget.Latest },
  })
  if (syntax.diagnostics?.length) throw new Error('Invalid example syntax: ' + tool.id)
  const source = ts.createSourceFile('example.ts', tool.example, ts.ScriptTarget.Latest, true)
  const [first] = source.statements
  const call = first && ts.isExpressionStatement(first) ? first.expression : undefined
  if (
    source.statements.length !== 1 ||
    !call ||
    !ts.isCallExpression(call) ||
    call.expression.getText() !== symbol ||
    !tool.example.endsWith(')')
  ) {
    throw new Error('Expected a call to ' + symbol + ' in ' + tool.id)
  }
  return call.arguments
}

function moduleEntry(root: string, tool: Descriptor) {
  if (!tool.symbol || !/^[a-z][a-z0-9-]*$/.test(tool.id))
    throw new Error('Invalid module identifier')
  const path = 'src/tools/' + tool.id + '.ts'
  const text = readFileSync(join(root, path), 'utf8')
  if (text.includes('QA_SCAFFOLD_INCOMPLETE')) throw new Error('Incomplete tool: ' + tool.id)
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true)
  const declaration = source.statements
    .filter(ts.isFunctionDeclaration)
    .find(
      (item) =>
        item.name?.text === tool.symbol &&
        item.body &&
        item.modifiers?.some((mod) => mod.kind === ts.SyntaxKind.ExportKeyword),
    )
  if (!declaration) throw new Error('Missing exported function ' + tool.symbol + ' in ' + path)
  const args = invocation(tool, tool.symbol)
  const params = declaration.parameters
  const required = params.filter(
    (param) => !param.initializer && !param.questionToken && !param.dotDotDotToken,
  )
  if (
    args.length < required.length ||
    (!params.at(-1)?.dotDotDotToken && args.length > params.length)
  )
    throw new Error('Invalid example arity: ' + tool.id)
  return path + '#' + tool.symbol
}

function cliExample(tool: Descriptor) {
  const contract = usage[tool.id]
  if (!contract) throw new Error('Missing CLI usage: ' + tool.id)
  const expected = contract[0].match(/\[[^\]]+\]|\S+/g) ?? []
  const args = tool.example.trim().split(/\s+/).slice(2)
  const required = expected.filter((token) => !token.startsWith('['))
  if (args.length < required.length || args.length > expected.length)
    throw new Error('Invalid CLI arguments: ' + tool.id)
  expected.forEach((token, index) => {
    const value = args[index]
    if (!value) return
    if (token.includes('.json') && !value.endsWith('.json'))
      throw new Error('Expected a JSON example: ' + tool.id)
    if (token.includes('F1') && !/^F[1-9]\d*$/.test(value))
      throw new Error('Expected a finding ID: ' + tool.id)
    if (token.includes('E1') && !/^E[1-9]\d*$/.test(value))
      throw new Error('Expected an execution ID: ' + tool.id)
  })
}

function commandEntry(tool: Descriptor, contracts: Contracts) {
  const { kind, id } = tool
  let command = id
  if (kind === 'qa') {
    if (!contracts.commands.has(id)) throw new Error('Missing QA command: ' + id)
    if (
      contracts.workspace.includes(id) &&
      (!tool.resources.includes('mission') || !tool.effects.includes('session-log'))
    )
      throw new Error('Missing session requirements: ' + id)
    cliExample(tool)
    command = 'qa ' + id
  } else if (kind === 'script') {
    if (!Object.hasOwn(contracts.manifest.scripts, id)) throw new Error('Missing npm script: ' + id)
    command = 'npm run ' + id
  }
  if (tool.example !== command && !tool.example.startsWith(command + ' '))
    throw new Error('Mismatched example: ' + id)
  return command
}

function verifyEntry(root: string, tool: Descriptor, contracts: Contracts) {
  if (tool.kind === 'module') return moduleEntry(root, tool)
  if (tool.kind === 'library') {
    if (tool.id !== 'regression' || invocation(tool, 'runRegression').length !== 1)
      throw new Error('Invalid regression entry')
    return contracts.manifest.name + '/regression#runRegression'
  }
  return commandEntry(tool, contracts)
}

/** Cross-check all QA commands, reusable functions, package scripts and skill bindings without executing them. */
export function toolCatalog(root: string) {
  const contracts = readContracts(root)
  const specs = descriptors(root)
  const { bindings, skills } = skillBindings(root, specs)
  const tools = specs.map((tool) => ({
    ...tool,
    entry: verifyEntry(root, tool, contracts),
    ...(tool.kind === 'qa' && { arguments: usage[tool.id]?.[0] }),
    ...(tool.kind === 'library' && { parameters: contracts.regression }),
    skills: bindings.get(tool.id) ?? [],
  }))
  for (const command of contracts.commands) {
    if (!tools.some((tool) => tool.id === command && tool.kind === 'qa'))
      throw new Error('Unregistered QA command: ' + command)
  }
  if (!tools.some((tool) => tool.kind === 'library' && tool.id === 'regression'))
    throw new Error('Unregistered regression API')
  const capabilities = [...new Set(tools.flatMap((tool) => tool.capabilities))].sort()
  return { schema: 1, packageVersion: contracts.manifest.version, skills, capabilities, tools }
}

export type ToolCatalog = ReturnType<typeof toolCatalog>

/** Apply exact filters together. A skill association is a declaration, never an operating permission. */
export function discover(
  catalog: ToolCatalog,
  filters: { skill?: string | undefined; capability?: string | undefined },
) {
  const { skill, capability } = filters
  if (skill !== undefined && !catalog.skills.includes(skill))
    throw new Error('Unknown skill filter')
  if (capability !== undefined && !/^[a-z][a-z0-9-]*$/.test(capability))
    throw new Error('Invalid capability filter')
  return catalog.tools.filter(
    (tool) =>
      (!skill || tool.skills.includes(skill)) &&
      (!capability || tool.capabilities.includes(capability)),
  )
}
