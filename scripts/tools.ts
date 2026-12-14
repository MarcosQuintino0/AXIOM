import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'

import { checkOutput, writeArtifact } from '../src/core/persistence/artifacts.js'
import { discover, type ToolCatalog, toolCatalog } from './tool-catalog/catalog.js'
import { recordUsage, usageSummary } from './tool-catalog/metrics.js'

function argumentsFor(args: string[]) {
  const [command = 'list', ...options] = args
  const named = command === 'show' || command === 'record'
  const id = named ? options.shift() : undefined
  if (named && !id) throw new Error('Expected a tool ID')
  const { values } = parseArgs({
    args: options,
    options: {
      skill: { type: 'string' },
      capability: { type: 'string' },
      outcome: { type: 'string' },
      'duration-ms': { type: 'string' },
    },
  })
  if (command !== 'list' && (values.skill !== undefined || values.capability !== undefined))
    throw new Error('Filters are only valid for list')
  if (command !== 'record' && (values.outcome !== undefined || values['duration-ms'] !== undefined))
    throw new Error('Metrics are only valid for record')
  return { command, id, values }
}

function saveValidation(root: string, result: unknown) {
  const output = join(root, 'artifacts', 'engineering')
  checkOutput(join(root, 'artifacts'), true)
  checkOutput(output, true)
  mkdirSync(output, { recursive: true })
  writeArtifact(join(output, 'tools.json'), JSON.stringify(result, null, 2) + '\n')
}

function validate(root: string) {
  try {
    const catalog = toolCatalog(root)
    const counts = {
      tools: catalog.tools.length,
      skills: catalog.skills.length,
      capabilities: catalog.capabilities.length,
      bindings: catalog.tools.reduce((total, tool) => total + tool.skills.length, 0),
    }
    saveValidation(root, { status: 'passed', counts, ...catalog })
    return { status: 'passed', counts }
  } catch (error) {
    saveValidation(root, {
      status: 'failed',
      error: error instanceof Error ? error.message : 'Tool validation failed',
    })
    throw error
  }
}

function list(catalog: ToolCatalog, filters: ReturnType<typeof argumentsFor>['values']) {
  const tools = discover(catalog, filters).map(({ id, kind, capabilities, skills, output }) => ({
    id,
    kind,
    capabilities,
    skills,
    output,
  }))
  return { capabilities: catalog.capabilities, skills: catalog.skills, tools }
}

function run(root: string, args: string[]) {
  const { command, id, values } = argumentsFor(args)
  if (command === 'validate') return validate(root)
  const catalog = toolCatalog(root)
  if (command === 'list') return list(catalog, values)
  if (command === 'stats') return { source: 'manual', observations: usageSummary(root, catalog) }
  if (command !== 'record' && command !== 'show')
    throw new Error('Use list, show, validate, record or stats')
  const tool = catalog.tools.find((item) => item.id === id)
  if (!tool) throw new Error('Unknown tool ID')
  if (command === 'show') return tool
  const duration = values['duration-ms']
  if (!duration || !/^\d+$/.test(duration))
    throw new Error('Expected duration-ms as a whole number')
  return recordUsage(root, catalog, {
    tool: id,
    version: tool.version,
    outcome: values.outcome,
    durationMs: Number(duration),
  })
}

try {
  console.log(JSON.stringify(run(process.cwd(), process.argv.slice(2)), null, 2))
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Tool catalog unavailable')
  process.exitCode = 1
}
