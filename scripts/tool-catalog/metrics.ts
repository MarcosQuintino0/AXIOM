import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { checkOutput } from '../../src/core/persistence/artifacts.js'
import { checked, closed } from '../observatory/validation.js'
import type { ToolCatalog } from './catalog.js'

const outcomes = ['passed', 'failed', 'blocked'] as const
type Outcome = (typeof outcomes)[number]

interface Sample {
  tool: string
  version: number
  outcome: Outcome
  durationMs: number
}

const sampleSchema = closed({
  tool: { type: 'string', minLength: 1, maxLength: 80 },
  version: { type: 'integer', minimum: 1, maximum: Number.MAX_SAFE_INTEGER },
  outcome: { enum: outcomes },
  durationMs: { type: 'integer', minimum: 0, maximum: 86_400_000 },
})

function location(root: string) {
  const directory = join(root, 'artifacts', 'tool-metrics')
  const file = join(directory, 'usage.jsonl')
  checkOutput(join(root, 'artifacts'), true)
  checkOutput(directory, true)
  checkOutput(file)
  return { directory, file }
}

function validateSample(raw: unknown, catalog: ToolCatalog) {
  const sample = checked<Sample>(raw, sampleSchema, 'Invalid tool metric')
  const definition = catalog.tools.find((entry) => entry.id === sample.tool)
  if (!definition || sample.version > definition.version)
    throw new Error('Unknown tool or contract version')
  return sample
}

/** Accept only an explicit, bounded observation. Never capture arguments, outputs or session data. */
export function recordUsage(root: string, catalog: ToolCatalog, input: unknown) {
  if (process.env.QA_TOOL_METRICS !== '1')
    throw new Error('Manual metrics require QA_TOOL_METRICS=1')
  const sample = validateSample(input, catalog)
  const { directory, file } = location(root)
  mkdirSync(directory, { recursive: true })
  appendFileSync(file, JSON.stringify(sample) + '\n', { mode: 0o600 })
  return sample
}

function parseLine(line: string, index: number, catalog: ToolCatalog) {
  try {
    const raw: unknown = JSON.parse(line)
    return validateSample(raw, catalog)
  } catch {
    throw new Error('Invalid local tool metric on line ' + (index + 1))
  }
}

interface Summary {
  tool: string
  version: number
  samples: number
  outcomes: Record<Outcome, number>
  totalDurationMs: number
}

/** Keep contract versions separate. No recorded events means no observed average. */
export function usageSummary(root: string, catalog: ToolCatalog) {
  const { file } = location(root)
  if (!existsSync(file)) return []
  const lines = readFileSync(file, 'utf8').split(/\r?\n/)
  if (lines.at(-1) === '') lines.pop()
  const totals = new Map<string, Summary>()
  for (const [index, line] of lines.entries()) {
    const { tool, version, outcome, durationMs } = parseLine(line, index, catalog)
    const key = tool + '@' + version
    const item = totals.get(key) ?? {
      tool,
      version,
      samples: 0,
      outcomes: { passed: 0, failed: 0, blocked: 0 },
      totalDurationMs: 0,
    }
    item.samples++
    item.outcomes[outcome]++
    item.totalDurationMs += durationMs
    totals.set(key, item)
  }
  return [...totals.values()].map((item) => ({
    ...item,
    averageDurationMs: item.totalDurationMs / item.samples,
  }))
}
