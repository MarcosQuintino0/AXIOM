import { stat } from 'node:fs/promises'
import path from 'node:path'
import { digest } from '../core/store.mjs'
import { analyzeLines } from './impact-signals.mjs'
import { cachedIndex, contentId } from './intelligence-store.mjs'
import { boundedText, redact, safeLabel, safeRelative, scopedPath } from './safety.mjs'
import { isTest, words } from './sources.mjs'

const maxSources = 80
const fileLimit = 256 * 1024
const termsLimit = 80
const semanticIdentifier = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/
const dependencyName = /^(?:@[a-z\d._-]+\/)?[a-z\d][a-z\d._-]{0,137}$/i

export const distinct = (values) => [...new Set(values)]
export const projectPath = (source, options) => {
  const value = safeRelative(source, options)
  return value && !value.split('/').some((part) => part.toLowerCase() === '.qa') ? value : null
}
export const text = (value, limit) => safeLabel(value, limit).trim()
export const tokens = (value) => distinct(words(value)).slice(0, termsLimit)
export const codeTokens = (value) => tokens(value.replace(/(["'\x60])(?:\\.|(?!\1).)*\1/g, ' '))

export function declaredFiles(mission, gaps) {
  const files = new Map()
  for (const [field, kind] of [['documents', 'document'], ['sources', 'file']]) {
    if (!Array.isArray(mission[field])) continue
    if (mission[field].length > maxSources) gaps.push({ code: 'source-limit' })
    for (const candidate of mission[field].slice(0, maxSources)) {
      const source = projectPath(candidate)
      if (!source) gaps.push({ code: 'source-path-omitted' })
      else if (!files.has(source)) files.set(source, kind === 'file' && isTest(source) ? 'test' : kind)
    }
  }
  if (files.size > maxSources) gaps.push({ code: 'source-limit' })
  return new Map([...files].slice(0, maxSources))
}

function extractFile(source, kind, content) {
  const rows = content.split('\n')
  if (rows.at(-1) === '') rows.pop()
  const signals = []
  const excerpts = []
  const dependencies = []
  const gaps = []
  const clipped = rows.slice(0, 12_000).map((row, index) => ({ text: row.slice(0, 3000), line: index + 1 }))
  if (rows.length > clipped.length || rows.some((row) => row.length > 3000)) gaps.push({ code: 'source-content-clipped', source })
  analyzeLines(clipped, source, kind, ({ type, value, role, line, startLine, endLine }) => {
    if (redact(value) !== value) return
    if (signals.length < 120) signals.push({ type, value, role, line, startLine, endLine })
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
      const summary = chunk.map((row) => row.text.slice(0, 150)).join('\n').trim()
      excerpts.push({ summary, line: offset + 1, endLine: offset + chunk.length })
    }
  }
  if (path.posix.basename(source) === 'package.json') {
    try {
      const manifest = JSON.parse(content)
      for (const field of ['dependencies', 'optionalDependencies', 'peerDependencies', 'devDependencies']) {
        for (const [name, raw] of Object.entries(manifest[field] ?? {})) {
          if (!dependencyName.test(name)) continue
          if (dependencies.length === 60) {
            gaps.push({ code: 'dependency-limit', source })
            return { signals, excerpts, dependencies, gaps, lines: rows.length }
          }
          const constraint = typeof raw === 'string' && /^[0-9xXvV.*^~<>= |+-]{1,50}$/.test(raw) ? raw : undefined
          dependencies.push({ name, constraint, field })
        }
      }
    } catch {
      gaps.push({ code: 'dependency-manifest-unavailable', source })
    }
  }
  return { signals, excerpts, dependencies, gaps, lines: rows.length }
}

export async function indexFiles(root, files, store, stats, gaps) {
  const indexed = []
  for (const [source, kind] of files) {
    try {
      const raw = await boundedText(await scopedPath(root, source), fileLimit)
      const content = redact(raw).replace(/\r\n?/g, '\n')
      const hash = digest(content)
      const extracted = await cachedIndex(store, stats, gaps, contentId(['file', source, kind, hash]),
        () => extractFile(source, kind, content))
      gaps.push(...extracted.gaps)
      indexed.push({ source, kind, hash, ...extracted })
    } catch {
      gaps.push({ code: 'source-unavailable', source })
    }
  }
  return indexed
}

export function declaredRules(mission, files, version, gaps) {
  const items = Array.isArray(mission.rules) ? mission.rules : []
  const criteria = Array.isArray(mission.ticket?.acceptanceCriteria) && mission.mode === 'ticket'
    ? mission.ticket.acceptanceCriteria : []
  if (items.length > 60 || criteria.length > 20) gaps.push({ code: 'rule-limit' })
  const rules = []
  for (const item of items.slice(0, 60)) {
    const subject = text(item?.subject, 160)
    const statement = text(item?.statement, 450)
    const value = text(item?.value, 180)
    const scope = text(item?.scope, 100)
    const source = item?.source === undefined ? 'mission.json' : projectPath(item.source)
    const anchor = files.get(source)
    if (!subject || !statement || !source || (source !== 'mission.json' && !anchor) ||
      (item.line !== undefined && (!Number.isSafeInteger(item.line) || item.line < 1 || (anchor && item.line > anchor.lines))) ||
      (item.expires !== undefined && (typeof item.expires !== 'string' || !Number.isFinite(Date.parse(item.expires))))) {
      gaps.push({ code: 'rule-invalid' })
      continue
    }
    if (item.version !== undefined && item.version !== version) {
      gaps.push({ code: 'rule-version-mismatch', source })
      continue
    }
    if (item.expires && Date.parse(item.expires) <= Date.now()) {
      gaps.push({ code: 'rule-expired', source })
      continue
    }
    rules.push({
      subject, statement, value, scope, source, line: item.line,
      revision: contentId([subject, scope, statement, value, source, item.line, item.expires]),
      sourceHash: anchor?.hash, expires: item.expires, origin: 'mission-rule',
    })
  }
  for (const [index, item] of criteria.slice(0, 20).entries()) {
    const statement = text(item, 450)
    if (statement) rules.push({
      subject: 'Critério ' + (index + 1), statement, value: '', scope: text(mission.ticket?.id, 100),
      source: 'mission.json', field: 'ticket.acceptanceCriteria.' + index, origin: 'ticket-criterion',
      revision: contentId([mission.ticket?.id, index, statement]),
    })
  }
  return rules
}

function affinity(type) {
  if (/INT/i.test(type)) return 'INTEGER'
  if (/CHAR|CLOB|TEXT/i.test(type)) return 'TEXT'
  if (/BLOB/i.test(type) || !type) return 'BLOB'
  if (/REAL|FLOA|DOUB/i.test(type)) return 'REAL'
  return 'NUMERIC'
}

export async function schemaDefinitions(root, grant, gaps) {
  if (!grant) return []
  const source = projectPath(grant.path)
  if (!source || !grant.tables || typeof grant.tables !== 'object' || Array.isArray(grant.tables)) {
    gaps.push({ code: 'database-schema-grant-invalid' })
    return []
  }
  let db
  const metadata = []
  try {
    const file = await scopedPath(root, source)
    const info = await stat(file)
    if (!info.isFile() || info.size > 128 * 1024 * 1024) throw Error('Base indisponível')
    const { DatabaseSync } = await import('node:sqlite')
    db = new DatabaseSync(file, { readOnly: true, timeout: 1000 })
    db.exec('PRAGMA query_only=ON; PRAGMA trusted_schema=OFF;')
    const allowed = db.prepare("SELECT type FROM pragma_table_list WHERE schema = 'main' AND name = ?")
    const column = db.prepare(`SELECT name, type, "notnull" AS required, pk
      FROM pragma_table_xinfo(?, 'main') WHERE name = ? AND hidden = 0`)
    const tableNames = Object.keys(grant.tables)
    if (tableNames.length > 30) gaps.push({ code: 'database-schema-limit', source })
    for (const table of tableNames.slice(0, 30)) {
      const projection = grant.tables[table]
      if (!semanticIdentifier.test(table) || /^sqlite_/i.test(table) || !Array.isArray(projection)
        || allowed.get(table)?.type !== 'table') {
        gaps.push({ code: 'database-schema-table-unavailable', source })
        continue
      }
      if (projection.length > 40) gaps.push({ code: 'database-schema-limit', source })
      const columns = []
      for (const name of distinct(projection.slice(0, 40))) {
        const item = typeof name === 'string' && semanticIdentifier.test(name) ? column.get(table, name) : null
        if (!item) {
          gaps.push({ code: 'database-schema-column-unavailable', source })
          continue
        }
        columns.push({ name: item.name, affinity: affinity(item.type), required: Boolean(item.required), primaryKey: !!item.pk })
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
