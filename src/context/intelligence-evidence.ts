import { stat } from 'node:fs/promises'
import path from 'node:path'
import type { DatabaseSync } from 'node:sqlite'

import { arrayOf } from '../core/shared/assertions.js'
import { digest } from '../core/shared/hash.js'
import type {
  EvidenceGap,
  FileKind,
  IndexStats,
  MissionSources,
  SignalDefinition,
} from './evidence-types.js'
import { analyzeLines } from './impact-signals.js'
import type { IntelligenceStore } from './intelligence-store.js'
import { cachedIndex, contentId } from './intelligence-store.js'
import type { RelativePathOptions } from './safety.js'
import { boundedText, isRecord, redact, safeLabel, safeRelative, scopedPath } from './safety.js'
import { isTest, words } from './sources.js'
export { arrayOf } from '../core/shared/assertions.js'

export type IndexedSignal = SignalDefinition & {
  value: string
  line: number
  startLine?: number | undefined
  endLine?: number | undefined
}

export interface Excerpt {
  summary: string
  line: number
  endLine: number
}
export interface Dependency {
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

interface RuleInput {
  subject?: unknown
  statement?: unknown
  value?: unknown
  scope?: unknown
  source?: unknown
  line?: unknown
  expires?: unknown
  version?: unknown
}

interface MissionRules extends Pick<MissionSources, 'mode' | 'ticket'> {
  rules?: readonly RuleInput[]
}

export interface RuleEvidence {
  subject: string
  statement: string
  value: string
  scope: string
  source: string
  line?: number | undefined
  field?: string
  revision: string
  sourceHash?: string | undefined
  expires?: string | undefined
  origin: 'mission-rule' | 'ticket-criterion' | 'confirmed-rule'
  reportHash?: string
  reviewedAt?: string
  finding?: string
}

interface SchemaGrant {
  path?: unknown
  tables?: unknown
}

export interface SchemaColumn {
  name: string
  affinity: ReturnType<typeof affinity>
  required: boolean
  primaryKey: boolean
}

export interface SchemaEvidence {
  source: string
  table: string
  columns: SchemaColumn[]
  hash: string
}

const maxSources = 80
const fileLimit = 256 * 1024
const termsLimit = 80
const semanticIdentifier = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/
const dependencyName = /^(?:@[a-z\d._-]+\/)?[a-z\d][a-z\d._-]{0,137}$/i

/** Deduplicate values in first-seen order. */
export const distinct = <T>(values: Iterable<T>) => [...new Set(values)]
/** Restrict declared sources to project files outside the QA session. */
export const projectPath = (source: unknown, options?: RelativePathOptions) => {
  const value = safeRelative(source, options)
  return value && !value.split('/').some((part) => part.toLowerCase() === '.qa') ? value : null
}
/** Normalize a label for the evidence index and limit its size. */
export const text = (value: unknown, limit: number) => safeLabel(value, limit).trim()
/** Keep a bounded set of unique search terms. */
export const tokens = (value: string) => distinct(words(value)).slice(0, termsLimit)
/** Index code terms after dropping quoted literals. */
export const codeTokens = (value: string) =>
  tokens(value.replace(/(["'\x60])(?:\\.|(?!\1).)*\1/g, ' '))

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
      const source = projectPath(candidate)
      if (!source) gaps.push({ code: 'source-path-omitted' })
      else if (!files.has(source))
        files.set(source, kind === 'file' && isTest(source) ? 'test' : kind)
    }
  }
  if (files.size > maxSources) gaps.push({ code: 'source-limit' })
  return new Map([...files].slice(0, maxSources))
}

function extractFile(source: string, kind: FileKind, content: string): FileContent {
  const rows = content.split('\n')
  if (rows.at(-1) === '') rows.pop()
  const signals: IndexedSignal[] = []
  const excerpts: Excerpt[] = []
  const dependencies: Dependency[] = []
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
  if (kind === 'document') {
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
  }
  if (path.posix.basename(source) === 'package.json') {
    try {
      const manifest: unknown = JSON.parse(content)
      if (!isRecord(manifest)) throw new Error('Manifesto inválido')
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
            return { signals, excerpts, dependencies, gaps, lines: rows.length }
          }
          const constraint =
            typeof raw === 'string' && /^[0-9xXvV.*^~<>= |+-]{1,50}$/.test(raw) ? raw : undefined
          dependencies.push({ name, constraint, field })
        }
      }
    } catch {
      gaps.push({ code: 'dependency-manifest-unavailable', source })
    }
  }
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
  store: IntelligenceStore | null,
  stats: IndexStats,
  gaps: EvidenceGap[],
) {
  const indexed: IndexedFile[] = []
  for (const [source, kind] of files) {
    try {
      const raw = await boundedText(await scopedPath(root, source), fileLimit)
      const content = redact(raw).replace(/\r\n?/g, '\n')
      const hash = digest(content)
      const extracted = await cachedIndex(
        store,
        stats,
        gaps,
        contentId(['file', source, kind, hash]),
        () => extractFile(source, kind, content),
        decodeFile,
      )
      gaps.push(...extracted.gaps)
      indexed.push({ source, kind, hash, ...extracted })
    } catch {
      gaps.push({ code: 'source-unavailable', source })
    }
  }
  return indexed
}

/** Collect explicit mission rules and ticket acceptance criteria. */
export function declaredRules(
  mission: MissionRules,
  files: ReadonlyMap<string, IndexedFile>,
  version: string | null,
  gaps: EvidenceGap[],
) {
  const items: readonly RuleInput[] = Array.isArray(mission.rules) ? mission.rules : []
  const criteria =
    Array.isArray(mission.ticket?.acceptanceCriteria) && mission.mode === 'ticket'
      ? mission.ticket.acceptanceCriteria
      : []
  if (items.length > 60 || criteria.length > 20) gaps.push({ code: 'rule-limit' })
  const rules: RuleEvidence[] = []
  for (const item of items.slice(0, 60)) {
    const subject = text(item?.subject, 160)
    const statement = text(item?.statement, 450)
    const value = text(item?.value, 180)
    const scope = text(item?.scope, 100)
    const source = item?.source === undefined ? 'mission.json' : projectPath(item.source)
    const anchor = source ? files.get(source) : undefined
    if (
      !subject ||
      !statement ||
      !source ||
      (source !== 'mission.json' && !anchor) ||
      (item.line !== undefined &&
        (typeof item.line !== 'number' ||
          !Number.isSafeInteger(item.line) ||
          item.line < 1 ||
          (anchor && item.line > anchor.lines))) ||
      (item.expires !== undefined &&
        (typeof item.expires !== 'string' || !Number.isFinite(Date.parse(item.expires))))
    ) {
      gaps.push({ code: 'rule-invalid' })
      continue
    }
    if (item.version !== undefined && item.version !== version) {
      gaps.push({ code: 'rule-version-mismatch', source })
      continue
    }
    if (
      typeof item.expires === 'string' &&
      item.expires &&
      Date.parse(item.expires) <= Date.now()
    ) {
      gaps.push({ code: 'rule-expired', source })
      continue
    }
    rules.push({
      subject,
      statement,
      value,
      scope,
      source,
      line: item.line,
      revision: contentId([subject, scope, statement, value, source, item.line, item.expires]),
      sourceHash: anchor?.hash,
      expires: item.expires,
      origin: 'mission-rule',
    })
  }
  for (const [index, item] of criteria.slice(0, 20).entries()) {
    const statement = text(item, 450)
    if (statement)
      rules.push({
        subject: 'Critério ' + (index + 1),
        statement,
        value: '',
        scope: text(mission.ticket?.id, 100),
        source: 'mission.json',
        field: 'ticket.acceptanceCriteria.' + index,
        origin: 'ticket-criterion',
        revision: contentId([mission.ticket?.id, index, statement]),
      })
  }
  return rules
}

function affinity(type: string) {
  if (/INT/i.test(type)) return 'INTEGER'
  if (/CHAR|CLOB|TEXT/i.test(type)) return 'TEXT'
  if (/BLOB/i.test(type) || !type) return 'BLOB'
  if (/REAL|FLOA|DOUB/i.test(type)) return 'REAL'
  return 'NUMERIC'
}

/** Collect column definitions only for the explicitly authorized SQLite schema. */
export async function schemaDefinitions(
  root: string,
  grant: SchemaGrant | undefined,
  gaps: EvidenceGap[],
): Promise<SchemaEvidence[]> {
  if (!grant) return []
  const source = projectPath(grant.path)
  if (!source || !isRecord(grant.tables)) {
    gaps.push({ code: 'database-schema-grant-invalid' })
    return []
  }
  let db: DatabaseSync | undefined
  const metadata: Omit<SchemaEvidence, 'hash'>[] = []
  try {
    const file = await scopedPath(root, source)
    const info = await stat(file)
    if (!info.isFile() || info.size > 128 * 1024 * 1024) throw Error('Base indisponível')
    const { DatabaseSync } = await import('node:sqlite')
    db = new DatabaseSync(file, { readOnly: true, timeout: 1000 })
    db.exec('PRAGMA query_only=ON; PRAGMA trusted_schema=OFF;')
    const allowed = db.prepare(
      "SELECT type FROM pragma_table_list WHERE schema = 'main' AND name = ?",
    )
    const column = db.prepare(`SELECT name, type, "notnull" AS required, pk
      FROM pragma_table_xinfo(?, 'main') WHERE name = ? AND hidden = 0`)
    const tableNames = Object.keys(grant.tables)
    if (tableNames.length > 30) gaps.push({ code: 'database-schema-limit', source })
    for (const table of tableNames.slice(0, 30)) {
      const projection = grant.tables[table]
      if (
        !semanticIdentifier.test(table) ||
        /^sqlite_/i.test(table) ||
        !Array.isArray(projection) ||
        allowed.get(table)?.type !== 'table'
      ) {
        gaps.push({ code: 'database-schema-table-unavailable', source })
        continue
      }
      if (projection.length > 40) gaps.push({ code: 'database-schema-limit', source })
      const columns: SchemaColumn[] = []
      for (const name of distinct(projection.slice(0, 40))) {
        const item =
          typeof name === 'string' && semanticIdentifier.test(name) ? column.get(table, name) : null
        if (!item || typeof item.name !== 'string' || typeof item.type !== 'string') {
          gaps.push({ code: 'database-schema-column-unavailable', source })
          continue
        }
        columns.push({
          name: item.name,
          affinity: affinity(item.type),
          required: Boolean(item.required),
          primaryKey: !!item.pk,
        })
      }
      metadata.push({ source, table, columns })
    }
    return metadata.map((item) => ({ ...item, hash: contentId([item.columns, item.table]) }))
  } catch {
    gaps.push({ code: 'database-schema-unavailable', source })
    return []
  } finally {
    db?.close()
  }
}
