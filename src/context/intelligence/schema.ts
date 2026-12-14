import { stat } from 'node:fs/promises'
import type { DatabaseSync, StatementSync } from 'node:sqlite'

import type { EvidenceGap } from '../evidence-types.js'
import { contentId } from '../intelligence-store.js'
import { isRecord, scopedPath } from '../safety.js'
import { distinct, projectPath } from './terms.js'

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

const semanticIdentifier = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/
function affinity(type: string) {
  if (/INT/i.test(type)) return 'INTEGER'
  if (/CHAR|CLOB|TEXT/i.test(type)) return 'TEXT'
  if (/BLOB/i.test(type) || !type) return 'BLOB'
  if (/REAL|FLOA|DOUB/i.test(type)) return 'REAL'
  return 'NUMERIC'
}

interface SchemaReader {
  source: string
  column: StatementSync
  gaps: EvidenceGap[]
}

function selectedColumns(
  { source, column, gaps }: SchemaReader,
  table: string,
  projection: unknown[],
) {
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

  return columns
}

function collectMetadata(
  db: DatabaseSync,
  source: string,
  tables: Record<string, unknown>,
  gaps: EvidenceGap[],
) {
  const metadata: Omit<SchemaEvidence, 'hash'>[] = []
  const allowed = db.prepare(
    "SELECT type FROM pragma_table_list WHERE schema = 'main' AND name = ?",
  )
  const column = db.prepare(`SELECT name, type, "notnull" AS required, pk
      FROM pragma_table_xinfo(?, 'main') WHERE name = ? AND hidden = 0`)
  const tableNames = Object.keys(tables)
  if (tableNames.length > 30) gaps.push({ code: 'database-schema-limit', source })
  for (const table of tableNames.slice(0, 30)) {
    const projection = tables[table]
    if (
      !semanticIdentifier.test(table) ||
      /^sqlite_/i.test(table) ||
      !Array.isArray(projection) ||
      allowed.get(table)?.type !== 'table'
    ) {
      gaps.push({ code: 'database-schema-table-unavailable', source })
      continue
    }
    const columns = selectedColumns({ source, column, gaps }, table, projection)
    metadata.push({ source, table, columns })
  }
  return metadata.map((item) => ({ ...item, hash: contentId([item.columns, item.table]) }))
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
  try {
    const file = await scopedPath(root, source)
    const info = await stat(file)
    if (!info.isFile() || info.size > 128 * 1024 * 1024) throw Error('Base indisponível')
    const { DatabaseSync } = await import('node:sqlite')
    db = new DatabaseSync(file, { readOnly: true, timeout: 1000 })
    db.exec('PRAGMA query_only=ON; PRAGMA trusted_schema=OFF;')
    return collectMetadata(db, source, grant.tables, gaps)
  } catch {
    gaps.push({ code: 'database-schema-unavailable', source })
    return []
  } finally {
    db?.close()
  }
}
