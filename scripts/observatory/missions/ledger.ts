import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { isRecord } from '../../../src/contracts/record.js'
import { checked, closed, count, loadData, textValue } from '../validation.js'
import {
  gaps,
  legacySchema,
  type LegacySummary,
  type MissionRecord,
  missionSchema,
  stages,
} from './types.js'

const metric = { anyOf: [{ type: 'number', minimum: 0 }, { enum: [...gaps] }] }
const usage = closed({ input: metric, output: metric, cacheRead: metric, cacheWrite: metric })
const nullableText = { anyOf: [textValue, { type: 'null' }] }
const stage = closed({
  stage: { enum: [...stages] },
  objective: textValue,
  permission: textValue,
  action: textValue,
  proof: nullableText,
  result: { enum: ['pass', 'fail', ...gaps] },
  durationMs: metric,
  usage,
  failures: { type: 'array', items: textValue },
})
const record = closed({
  schema: { const: missionSchema },
  date: { type: 'string', pattern: '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' },
  protocol: textValue,
  sha: { type: 'string', pattern: '^[0-9a-f]{7,64}$' },
  package: textValue,
  client: textValue,
  model: textValue,
  effort: closed({ requested: textValue, observed: textValue }),
  configuration: textValue,
  product: textValue,
  delivery: textValue,
  family: textValue,
  mission: textValue,
  arm: textValue,
  pair: nullableText,
  attempt: { ...count, minimum: 1 },
  agent: textValue,
  role: { enum: ['operator', 'judge', 'preparation'] },
  stages: { type: 'array', items: stage, minItems: 1 },
  verdict: { enum: ['correct', 'incorrect', 'abandoned', ...gaps] },
  proven: { type: 'boolean' },
  humanMs: metric,
  interventions: metric,
  clientCost: closed({ amount: metric, currency: nullableText }),
})

/** Serialize with sorted keys so the same content always yields the same digest. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']'
  if (!isRecord(value)) return JSON.stringify(value)
  const keys = Object.keys(value).sort()
  return '{' + keys.map((key) => JSON.stringify(key) + ':' + canonical(value[key])).join(',') + '}'
}

/** Hash canonical UTF-8 text for duplicate detection. */
export function digest(text: string): string {
  return createHash('sha256').update(text).digest('hex')
}

/** Validate one attempt record, including canonical stage order and a real calendar date. */
export function parseRecord(value: unknown): MissionRecord {
  const entry = checked<MissionRecord>(value, record, 'Mission record')
  const stamp = new Date(entry.date + 'T00:00:00Z')
  if (!Number.isFinite(stamp.getTime()) || stamp.toISOString().slice(0, 10) !== entry.date)
    throw new Error('Invalid calendar date: ' + entry.date)
  const order = entry.stages.map((item) => stages.indexOf(item.stage))
  if (order.some((position, index) => index > 0 && position <= (order[index - 1] ?? -1)))
    throw new Error('Stages must be unique and in canonical order for ' + entry.mission)
  if (order.some((index) => (entry.role === 'judge') !== index >= stages.indexOf('judge-material')))
    throw new Error('Stage outside role: ' + entry.role)
  return entry
}

/** The identity never includes results, so a changed result for the same attempt is a conflict. */
function identity(entry: MissionRecord): string {
  const { protocol, sha, package: bundle, client, product, delivery, family } = entry
  const { mission, arm, pair, attempt, agent, role } = entry
  const parts = [
    protocol,
    sha,
    bundle,
    client,
    entry.model,
    entry.effort.requested,
    entry.effort.observed,
    entry.configuration,
    product,
    delivery,
    family,
    mission,
    arm,
    pair,
  ]
  return digest(canonical([...parts, attempt, agent, role]))
}

function checkMissionKeys(records: MissionRecord[]) {
  const bindings = new Map<string, string>()
  for (const entry of records) {
    const key = canonical([
      entry.protocol,
      entry.client,
      entry.model,
      entry.effort,
      entry.configuration,
      entry.product,
      entry.delivery,
      entry.package,
      entry.sha,
      entry.arm,
      entry.mission,
    ])
    const value = canonical([entry.family, entry.pair])
    if (bindings.has(key) && bindings.get(key) !== value)
      throw new Error('Ambiguous mission ID within a series: ' + entry.mission)
    bindings.set(key, value)
  }
}

export interface ImportResult {
  added: number
  duplicates: number
}

function stored(folder: string, name: string, content: string): boolean {
  const file = join(folder, name)
  if (!existsSync(file)) return false
  if (readFileSync(file, 'utf8') === content) return true
  throw new Error('Conflicting record ' + name + '. Register a new attempt instead.')
}

function writeOnce(folder: string, name: string, content: string): 'added' | 'duplicate' {
  if (stored(folder, name, content)) return 'duplicate'
  writeFileSync(join(folder, name), content, { flag: 'wx' })
  return 'added'
}

/**
 * Append validated attempts. Identical reimports are skipped, nothing is ever overwritten,
 * and any conflict is detected before the first file is written.
 */
export function importRecords(folder: string, data: unknown): ImportResult {
  const items = Array.isArray(data) ? data : [data]
  const files = new Map<string, string>()
  const entries = items.map(parseRecord)
  for (const entry of entries) {
    const name = 'mission-' + identity(entry) + '.json'
    if (files.has(name)) throw new Error('Duplicate attempt in import: ' + entry.mission)
    files.set(name, canonical(entry) + '\n')
  }
  mkdirSync(folder, { recursive: true })
  checkMissionKeys([...readStore(folder).records, ...entries])
  const fresh = [...files].filter(([name, content]) => !stored(folder, name, content))
  for (const [name, content] of fresh) writeFileSync(join(folder, name), content, { flag: 'wx' })
  return { added: fresh.length, duplicates: files.size - fresh.length }
}

/** Store a published aggregate under its content digest. */
export function storeLegacy(folder: string, summary: LegacySummary): 'added' | 'duplicate' {
  mkdirSync(folder, { recursive: true })
  const name = 'legacy-' + summary.digest + '.json'
  const path = join(folder, name)
  if (existsSync(path)) {
    const saved = loadData(path)
    if (isLegacy(saved) && canonical({ ...saved, source: summary.source }) === canonical(summary))
      return 'duplicate'
  }
  return writeOnce(folder, name, canonical(summary) + '\n')
}

export interface Store {
  records: MissionRecord[]
  legacy: LegacySummary[]
  incompatible: { file: string; schema: string }[]
}

function isLegacy(value: unknown): value is LegacySummary {
  return isRecord(value) && value.schema === legacySchema && Array.isArray(value.indicators)
}

/** Read every stored file. Unknown schema versions are listed apart instead of being merged. */
export function readStore(folder: string): Store {
  const store: Store = { records: [], legacy: [], incompatible: [] }
  if (!existsSync(folder)) return store
  for (const file of readdirSync(folder)
    .filter((name) => name.endsWith('.json'))
    .sort()) {
    readEntry(folder, file, store)
  }
  return store
}

function readEntry(folder: string, file: string, store: Store) {
  let value: unknown
  try {
    value = loadData(join(folder, file))
    if (isRecord(value) && value.schema === missionSchema) {
      store.records.push(parseRecord(value))
      return
    }
  } catch (cause) {
    throw new Error('Invalid mission record: ' + file, { cause })
  }
  const schema = isRecord(value) && typeof value.schema === 'string' ? value.schema : 'unknown'
  if (isLegacy(value)) store.legacy.push(value)
  else store.incompatible.push({ file, schema })
}
