import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

import { checked, closed, loadData, textValue } from '../observatory/validation.js'

const kinds = ['qa', 'script', 'module', 'library', 'external'] as const
const modes = ['fixed', 'stateful', 'environment'] as const
const effects = [
  'session-log',
  'session-write',
  'artifacts',
  'local-server',
  'cache',
  'optional-remote-read',
  'optional-remote-write',
  'lab-actions',
  'library-write',
  'generated-test',
  'script-effects',
]

export interface Descriptor {
  id: string
  kind: (typeof kinds)[number]
  symbol?: string
  version: number
  capabilities: string[]
  determinism: (typeof modes)[number]
  resources: string[]
  effects: string[]
  input: string
  output: string
  example: string
}

const identifier = {
  type: 'string',
  pattern: '^(?:--version|[a-z][a-z0-9-]*(?::[a-z][a-z0-9-]*)*)$',
  maxLength: 80,
}
const tags = {
  type: 'array',
  minItems: 1,
  uniqueItems: true,
  items: { type: 'string', pattern: '^[a-z][a-z0-9-]*$', maxLength: 80 },
}
const descriptor = closed(
  {
    id: identifier,
    kind: { enum: kinds },
    symbol: { type: 'string', pattern: '^[a-zA-Z][a-zA-Z0-9]*$' },
    version: { type: 'integer', minimum: 1, maximum: Number.MAX_SAFE_INTEGER },
    capabilities: tags,
    determinism: { enum: modes },
    resources: tags,
    effects: { type: 'array', uniqueItems: true, items: { enum: effects } },
    input: textValue,
    output: textValue,
    example: { type: 'string', minLength: 2, maxLength: 300, pattern: '^[^\\r\\n]+$' },
  },
  ['symbol'],
)
const registry = closed({
  schema: { const: 1 },
  tools: { type: 'array', minItems: 1, items: descriptor },
})
const binding = {
  type: 'object',
  required: ['name', 'tools'],
  properties: {
    name: identifier,
    tools: { type: 'array', items: identifier, minItems: 1, uniqueItems: true },
  },
}

function extensions(root: string) {
  const tools: Descriptor[] = []
  const folder = join(root, 'quality', 'tools')
  if (existsSync(folder)) {
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.endsWith('.json'))
        throw new Error('Expected one local JSON descriptor per tool')
      const file = join(folder, entry.name)
      const tool = checked<Descriptor>(loadData(file), descriptor, file)
      if (entry.name !== tool.id + '.json')
        throw new Error('Mismatched tool filename: ' + entry.name)
      tools.push(tool)
    }
  }
  return tools
}

/** New tools may add one reviewed descriptor without editing the shared base file. */
export function descriptors(root: string) {
  const path = join(root, 'quality', 'tools.json')
  const { tools } = checked<{ tools: Descriptor[] }>(loadData(path), registry, path)
  tools.push(...extensions(root))
  const seen = new Set<string>()
  for (const tool of tools) {
    if (seen.has(tool.id)) throw new Error('Duplicate tool: ' + tool.id)
    if ((tool.kind === 'module') !== Boolean(tool.symbol))
      throw new Error('Invalid module symbol: ' + tool.id)
    seen.add(tool.id)
  }
  return tools.sort((left, right) => left.id.localeCompare(right.id, 'en'))
}

/** Build the reverse index from the active skills, preserving their declared scope. */
export function skillBindings(root: string, tools: Descriptor[]) {
  const bindings = new Map<string, string[]>(tools.map((tool) => [tool.id, []]))
  const folder = join(root, 'skills')
  const skills = readdirSync(folder, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort()
  if (!skills.length) throw new Error('Expected installed skill contracts')
  for (const name of skills) {
    const path = join(folder, name, 'contracts', 'capabilities.json')
    const profile = checked<{ name: string; tools: string[] }>(loadData(path), binding, path)
    if (profile.name !== name) throw new Error('Skill name mismatch: ' + name)
    for (const id of profile.tools) {
      const consumers = bindings.get(id)
      if (!consumers) throw new Error('Unknown tool ' + id + ' in ' + name)
      consumers.push(name)
    }
  }
  return { bindings, skills }
}
