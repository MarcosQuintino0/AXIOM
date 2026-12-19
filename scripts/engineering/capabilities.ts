import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, posix, relative, sep } from 'node:path'

import { isRecord } from '../../src/contracts/record.js'
import {
  type ArchitectureIssue,
  type CapabilityCode,
  type Dependency,
  inspectArchitecture,
  layer,
} from '../architecture.js'
import { layerRules } from './policy.js'

/** Name of the declaration file each module owns inside its own directory. */
const DECLARATION = 'capability.json'
/** Generated common index, compared with the declarations by `lint:architecture`. */
export const INDEX_PATH = 'quality/capabilities.json'

const PERMISSIONS = [
  'read-mission',
  'read-knowledge',
  'read-local-git',
  'read-qa-area',
  'write-qa-area',
  'run-lab-tests',
] as const
const COSTS = ['low', 'medium', 'high'] as const
const FIELDS = new Set([
  'id',
  'version',
  'purpose',
  'inputs',
  'outputs',
  'uses',
  'dependsOn',
  'permissions',
  'cost',
])
const ID = /^[a-z][a-z0-9-]*$/
const VERSION = /^\d+\.\d+\.\d+$/

type Permission = (typeof PERMISSIONS)[number]
type Cost = (typeof COSTS)[number]

/** One validated module declaration, with its owner directory derived from the file location. */
export interface CapabilityEntry {
  id: string
  version: string
  owner: string
  purpose: string
  inputs: string[]
  outputs: string[]
  uses: string[]
  dependsOn: string[]
  permissions: Permission[]
  cost: Cost
}

/** Result of discovering and validating every declaration under one source root. */
export interface CapabilityReview {
  entries: CapabilityEntry[]
  issues: ArchitectureIssue[]
}

function texts(value: unknown): value is string[] {
  return (
    Array.isArray(value) &&
    value.every((item) => typeof item === 'string' && item.trim() !== '') &&
    new Set(value).size === value.length
  )
}

function names(value: unknown): value is string[] {
  return texts(value) && value.every((item) => ID.test(item))
}

function member<T extends string>(options: readonly T[], value: unknown): value is T {
  return options.some((option) => option === value)
}

function permissions(value: unknown): value is Permission[] {
  return texts(value) && value.every((item) => member(PERMISSIONS, item))
}

function filled(value: unknown): value is string[] {
  return texts(value) && value.length > 0
}

function text(value: unknown, pattern: RegExp): value is string {
  return typeof value === 'string' && pattern.test(value)
}

function identity(value: Record<string, unknown>, owner: string) {
  const { id, version, purpose, cost } = value
  if (!text(id, ID)) return 'id must be kebab-case'
  if (!text(version, VERSION)) return 'version must be MAJOR.MINOR.PATCH'
  if (!text(purpose, /\S/)) return 'purpose is required'
  if (!member(COSTS, cost)) return 'cost must be low, medium or high'
  return { id, version, owner, purpose, cost }
}

/** Validate one parsed declaration without trusting its location or any undeclared field. */
export function parseDeclaration(value: unknown, owner: string): CapabilityEntry | string {
  if (!isRecord(value)) return 'declaration must be an object'
  const extra = Object.keys(value).filter((key) => !FIELDS.has(key))
  if (extra.length > 0) return 'unknown field ' + extra.join(', ')
  const head = identity(value, owner)
  if (typeof head === 'string') return head
  const { inputs, outputs, uses, dependsOn } = value
  if (!filled(inputs)) return 'inputs must list authorized inputs'
  if (!filled(outputs)) return 'outputs must list results'
  if (!names(uses)) return 'uses must list layer names'
  if (!names(dependsOn)) return 'dependsOn must list capability ids'
  if (!permissions(value.permissions)) return 'permissions has an unknown operation'
  return { ...head, inputs, outputs, uses, dependsOn, permissions: value.permissions }
}

function issue(code: CapabilityCode, file: string, message: string): ArchitectureIssue {
  return { code: `capability-${code}`, file, line: 1, message }
}

/** List declaration files below `modules/`, relative to the source root, in stable order. */
function declarationFiles(sourceRoot: string): string[] {
  const modules = join(sourceRoot, 'modules')
  if (!existsSync(modules)) return []
  return readdirSync(modules, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name === DECLARATION)
    .map((entry) => relative(sourceRoot, join(entry.parentPath, entry.name)).split(sep).join('/'))
    .sort()
}

function readDeclaration(sourceRoot: string, file: string): CapabilityEntry | string {
  try {
    const value: unknown = JSON.parse(readFileSync(join(sourceRoot, file), 'utf8'))
    return parseDeclaration(value, posix.dirname(file))
  } catch {
    return 'declaration is not valid JSON'
  }
}

function declarationOf(entry: CapabilityEntry) {
  return entry.owner + '/' + DECLARATION
}

function references(entries: CapabilityEntry[]): ArchitectureIssue[] {
  const ids = new Set(entries.map((entry) => entry.id))
  return entries.flatMap((entry) =>
    entry.dependsOn
      .filter((target) => !ids.has(target))
      .map((target) =>
        issue('reference', declarationOf(entry), entry.id + ' depends on unknown ' + target),
      ),
  )
}

function cycles(entries: CapabilityEntry[]): ArchitectureIssue[] {
  const byId = new Map(entries.map((entry) => [entry.id, entry]))
  const found: ArchitectureIssue[] = []
  const done = new Set<string>()
  function visit(entry: CapabilityEntry, path: string[]): void {
    const start = path.indexOf(entry.id)
    if (start >= 0) {
      const cycle = [...path.slice(start), entry.id].join(' -> ')
      found.push(issue('cycle', declarationOf(entry), 'capability cycle ' + cycle))
      return
    }
    if (done.has(entry.id)) return
    for (const target of entry.dependsOn) {
      const next = byId.get(target)
      if (next) visit(next, [...path, entry.id])
    }
    done.add(entry.id)
  }
  for (const entry of entries) visit(entry, [])
  return found
}

function usedLayers(owner: string, sources: ReadonlyMap<string, Dependency[]>): Set<string> {
  const inside = (path: string) => path.startsWith(owner + '/')
  // Imports leaving `src` are reported by the evaluation gate, not as a layer.
  const external = (path: string) => inside(path) || path.startsWith('../')
  const used = new Set<string>()
  for (const [origin, edges] of sources) {
    if (!inside(origin)) continue
    for (const edge of edges) if (!external(edge.target)) used.add(layer(edge.target))
  }
  return used
}

function boundaries(
  entries: CapabilityEntry[],
  allowed: readonly string[],
  sources: ReadonlyMap<string, Dependency[]>,
): ArchitectureIssue[] {
  return entries.flatMap((entry) => {
    const file = declarationOf(entry)
    const forbidden = entry.uses.filter((name) => !allowed.includes(name))
    const used = usedLayers(entry.owner, sources)
    const hidden = [...used].filter((name) => !entry.uses.includes(name)).sort()
    return [
      ...forbidden.map((name) => issue('boundary', file, entry.id + ' cannot use ' + name)),
      ...hidden.map((name) => issue('undeclared', file, entry.id + ' imports ' + name)),
    ]
  })
}

/**
 * Discover module-owned declarations and check identity, references, cycles and the layers each
 * module actually imports. `allowed` is the policy of the `modules` layer.
 */
function reviewCapabilities(
  sourceRoot: string,
  allowed: readonly string[],
  sources: ReadonlyMap<string, Dependency[]>,
): CapabilityReview {
  const entries: CapabilityEntry[] = []
  const issues: ArchitectureIssue[] = []
  for (const file of declarationFiles(sourceRoot)) {
    const parsed = readDeclaration(sourceRoot, file)
    if (typeof parsed === 'string') issues.push(issue('invalid', file, parsed))
    else if (entries.some((entry) => entry.id === parsed.id))
      issues.push(issue('duplicate', file, 'duplicate capability id ' + parsed.id))
    else entries.push(parsed)
  }
  entries.sort((left, right) => left.id.localeCompare(right.id))
  issues.push(...references(entries), ...cycles(entries), ...boundaries(entries, allowed, sources))
  return { entries, issues }
}

/** Render the generated common index deterministically. */
export function renderIndex(entries: readonly CapabilityEntry[]): string {
  const index = { generatedFrom: 'src/modules/**/' + DECLARATION, capabilities: entries }
  return JSON.stringify(index, null, 2) + '\n'
}

/** Compare the committed index with the declarations, ignoring line-ending differences only. */
function staleIndex(root: string, expected: string): ArchitectureIssue[] {
  const path = join(root, INDEX_PATH)
  const current = existsSync(path) ? readFileSync(path, 'utf8').replace(/\r\n/g, '\n') : ''
  if (current === expected) return []
  return [issue('index', '../' + INDEX_PATH, 'run npm run architecture:index to regenerate')]
}

/**
 * Review the declarations of a checkout against its own policy and source graph. With `write`,
 * regenerate the index only when every declaration is valid, so a broken module never publishes.
 */
export function capabilityGate(root: string, write = false): CapabilityReview {
  const sourceRoot = join(root, 'src')
  const allowed = layerRules(root).find((rule) => rule.name === 'modules')?.allows ?? []
  const review = reviewCapabilities(sourceRoot, allowed, inspectArchitecture(sourceRoot).sources)
  const expected = renderIndex(review.entries)
  if (write && review.issues.length === 0) {
    mkdirSync(join(root, 'quality'), { recursive: true })
    writeFileSync(join(root, INDEX_PATH), expected)
  }
  return { entries: review.entries, issues: [...review.issues, ...staleIndex(root, expected)] }
}
