import path from 'node:path'

import { arrayOf } from '../core/shared/assertions.js'
import { digest } from '../core/shared/hash.js'
import type {
  EvidenceGap,
  FileKind,
  MissionSources,
  SignalDefinition,
  SourceLine,
} from './evidence-types.js'
import { analyzeLines } from './impact-signals.js'
import { projectPath } from './intelligence/terms.js'
import type { IndexContext } from './intelligence-store.js'
import { cachedIndex, contentId } from './intelligence-store.js'
import { boundedText, isRecord, redact, scopedPath } from './safety.js'
import { isTest } from './sources.js'

export { arrayOf } from '../core/shared/assertions.js'
export { declaredRules, type RuleEvidence } from './intelligence/rules.js'
export { schemaDefinitions, type SchemaEvidence } from './intelligence/schema.js'
export { codeTokens, distinct, projectPath, text, tokens } from './intelligence/terms.js'

export type IndexedSignal = SignalDefinition & {
  value: string
  line: number
  startLine?: number | undefined
  endLine?: number | undefined
}

interface Excerpt {
  summary: string
  line: number
  endLine: number
}
interface Dependency {
  name: string
  constraint: string | undefined
  field: string
}

export interface FileContent {
  signals: IndexedSignal[]
  excerpts: Excerpt[]
  dependencies: Dependency[]
  gaps: EvidenceGap[]
  lines: number
}

export interface IndexedFile extends FileContent {
  source: string
  kind: FileKind
  hash: string
}

const maxSources = 80
const fileLimit = 256 * 1024
const dependencyName = /^(?:@[a-z\d._-]+\/)?[a-z\d][a-z\d._-]{0,137}$/i

function registerFile(
  files: Map<string, FileKind>,
  candidate: unknown,
  kind: FileKind,
  gaps: EvidenceGap[],
) {
  const source = projectPath(candidate)
  if (!source) gaps.push({ code: 'source-path-omitted' })
  else if (!files.has(source)) files.set(source, kind === 'file' && isTest(source) ? 'test' : kind)
}

/** Return declared files eligible for indexing. */
export function declaredFiles(mission: MissionSources, gaps: EvidenceGap[]) {
  const files = new Map<string, FileKind>()
  for (const [field, kind] of [
    ['documents', 'document'],
    ['sources', 'file'],
  ] as const) {
    const values = mission[field]
    if (!Array.isArray(values)) continue
    if (values.length > maxSources) gaps.push({ code: 'source-limit' })
    for (const candidate of values.slice(0, maxSources)) {
      registerFile(files, candidate, kind, gaps)
    }
  }
  if (files.size > maxSources) gaps.push({ code: 'source-limit' })
  return new Map([...files].slice(0, maxSources))
}

function documentExcerpts(source: string, clipped: SourceLine[], gaps: EvidenceGap[]) {
  const excerpts: Excerpt[] = []
  for (let offset = 0; offset < clipped.length; offset += 6) {
    const chunk = clipped.slice(offset, offset + 6)
    if (!chunk.some((row) => row.text.trim())) continue
    if (excerpts.length >= 48) {
      gaps.push({ code: 'document-excerpt-limit', source })
      break
    }
    const summary = chunk
      .map((row) => row.text.slice(0, 150))
      .join('\n')
      .trim()
    excerpts.push({ summary, line: offset + 1, endLine: offset + chunk.length })
  }
  return excerpts
}

function versionConstraint(value: unknown) {
  return typeof value === 'string' && /^[0-9xXvV.*^~<>= |+-]{1,50}$/.test(value) ? value : undefined
}

function collectDependencies(
  manifest: Record<string, unknown>,
  dependencies: Dependency[],
  source: string,
  gaps: EvidenceGap[],
) {
  for (const field of [
    'dependencies',
    'optionalDependencies',
    'peerDependencies',
    'devDependencies',
  ]) {
    for (const [name, raw] of Object.entries(manifest[field] ?? {})) {
      if (!dependencyName.test(name)) continue
      if (dependencies.length === 60) {
        gaps.push({ code: 'dependency-limit', source })
        return
      }
      const constraint = versionConstraint(raw)
      dependencies.push({ name, constraint, field })
    }
  }
}

function manifestDependencies(source: string, content: string, gaps: EvidenceGap[]) {
  const dependencies: Dependency[] = []
  try {
    const manifest: unknown = JSON.parse(content)
    if (!isRecord(manifest)) throw new Error('Manifesto inválido')
    collectDependencies(manifest, dependencies, source, gaps)
  } catch {
    gaps.push({ code: 'dependency-manifest-unavailable', source })
  }
  return dependencies
}

function extractFile(source: string, kind: FileKind, content: string): FileContent {
  const rows = content.split('\n')
  if (rows.at(-1) === '') rows.pop()
  const signals: IndexedSignal[] = []
  const gaps: EvidenceGap[] = []
  const clipped = rows
    .slice(0, 12_000)
    .map((row, index) => ({ text: row.slice(0, 3000), line: index + 1 }))
  if (rows.length > clipped.length || rows.some((row) => row.length > 3000))
    gaps.push({ code: 'source-content-clipped', source })
  analyzeLines(clipped, source, kind, ({ type, value, role, line, startLine, endLine }) => {
    const identity = { type, value, role }
    if (redact(value) !== value || !isSignalDefinition(identity)) return
    if (signals.length < 120) signals.push({ ...identity, line, startLine, endLine })
    else if (signals.length === 120 && !gaps.some((gap) => gap.code === 'source-signal-limit'))
      gaps.push({ code: 'source-signal-limit', source })
  })

  const excerpts = kind === 'document' ? documentExcerpts(source, clipped, gaps) : []
  const dependencies =
    path.posix.basename(source) === 'package.json'
      ? manifestDependencies(source, content, gaps)
      : []
  return { signals, excerpts, dependencies, gaps, lines: rows.length }
}

function decodeFile(value: unknown): FileContent | null {
  if (
    !isRecord(value) ||
    typeof value.lines !== 'number' ||
    !arrayOf(value.signals, isIndexedSignal) ||
    !arrayOf(value.excerpts, isExcerpt) ||
    !arrayOf(value.dependencies, isDependency) ||
    !arrayOf(value.gaps, isEvidenceGap)
  )
    return null
  return {
    lines: value.lines,
    signals: value.signals,
    excerpts: value.excerpts,
    dependencies: value.dependencies,
    gaps: value.gaps,
  }
}

/** Check an evidence gap decoded from a cached index. */
export function isEvidenceGap(value: unknown): value is EvidenceGap {
  return (
    isRecord(value) &&
    typeof value.code === 'string' &&
    (value.source === undefined || typeof value.source === 'string') &&
    (value.line === undefined || typeof value.line === 'number') &&
    (value.version === undefined ||
      value.version === 'base' ||
      value.version === 'head' ||
      value.version === 'workspace')
  )
}

/** Check a cached definition before reusing its source coordinates. */
export function isSignalDefinition(
  value: Record<string, unknown>,
): value is Record<string, unknown> & SignalDefinition {
  switch (value.type) {
    case 'import':
      return value.role === 'import'
    case 'symbol':
      return value.role === 'declaration'
    case 'endpoint':
      return value.role === 'consumer' || value.role === 'provider' || value.role === 'document'
    case 'table':
      return value.role === 'read' || value.role === 'write' || value.role === 'schema'
    default:
      return false
  }
}

function isIndexedSignal(value: unknown): value is IndexedSignal {
  return (
    isRecord(value) &&
    isSignalDefinition(value) &&
    typeof value.value === 'string' &&
    typeof value.line === 'number' &&
    (value.startLine === undefined || typeof value.startLine === 'number') &&
    (value.endLine === undefined || typeof value.endLine === 'number')
  )
}

function isExcerpt(value: unknown): value is Excerpt {
  return (
    isRecord(value) &&
    typeof value.summary === 'string' &&
    typeof value.line === 'number' &&
    typeof value.endLine === 'number'
  )
}

function isDependency(value: unknown): value is Dependency {
  return (
    isRecord(value) &&
    typeof value.name === 'string' &&
    typeof value.field === 'string' &&
    (value.constraint === undefined || typeof value.constraint === 'string')
  )
}

/** Index the redacted content of the declared files. */
export async function indexFiles(
  root: string,
  files: ReadonlyMap<string, FileKind>,
  context: IndexContext,
) {
  const { gaps } = context
  const indexed: IndexedFile[] = []
  for (const [source, kind] of files) {
    try {
      const raw = await boundedText(await scopedPath(root, source), fileLimit)
      const content = redact(raw).replace(/\r\n?/g, '\n')
      const hash = digest(content)
      const extracted = await cachedIndex(context, contentId(['file', source, kind, hash]), {
        build: () => extractFile(source, kind, content),
        decode: decodeFile,
      })
      gaps.push(...extracted.gaps)
      indexed.push({ source, kind, hash, ...extracted })
    } catch {
      gaps.push({ code: 'source-unavailable', source })
    }
  }
  return indexed
}
