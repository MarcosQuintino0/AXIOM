import { stat } from 'node:fs/promises'
import type { SQLOutputValue } from 'node:sqlite'

import { redact, safeRelative, scopedPath } from '../context/safety.js'
import { isRecord, requireThat as check } from '../core/shared/assertions.js'
import type { ExperimentStep } from '../tools/browser.js'

const stepFields = new Set(['action', 'table', 'columns', 'where', 'limit', 'saveAs'])

function identifier(name: unknown): string {
  check(
    typeof name === 'string' &&
      /^[A-Za-z_][a-zA-Z0-9_]{0,63}$/.test(name) &&
      !/^sqlite_/i.test(name),
    'Identificador inválido',
  )
  return '"' + name + '"'
}

function authorizedTable(grant: unknown, table: unknown) {
  const relative = isRecord(grant) ? safeRelative(grant.path) : null
  check(relative && !relative.startsWith('.qa/'), 'Base fora do escopo')
  const tables = isRecord(grant) ? grant.tables : undefined
  check(
    typeof table === 'string' && isRecord(tables) && Object.hasOwn(tables, table),
    'Tabela não autorizada',
  )
  return { relative, table, allowed: tables[table] }
}

function selectedColumns(columns: unknown, allowed: unknown) {
  check(
    Array.isArray(allowed) && Array.isArray(columns) && columns.length >= 1 && columns.length <= 12,
    'Escolha entre 1 e 12 colunas',
  )
  const selected: readonly unknown[] = columns
  const permitted: readonly unknown[] = allowed
  return { selected, permitted }
}

function equalityFilters(where: unknown) {
  check(isRecord(where), 'Use de 1 a 6 filtros de igualdade')
  const keys = Object.keys(where)
  check(keys.length >= 1 && keys.length <= 6, 'Use de 1 a 6 filtros de igualdade')
  return { where, keys }
}

function filterValues(where: Record<string, unknown>) {
  const params = Object.values(where)
  check(
    params.every(
      (value): value is string | number =>
        Number.isSafeInteger(value) || (typeof value === 'string' && value.length <= 200),
    ),
    'Valor do filtro inválido',
  )
  return params
}

function approvedIdentifier(name: unknown, allowed: readonly unknown[]): string {
  const quoted = identifier(name)
  check(allowed.includes(name), 'Coluna não autorizada')
  return quoted
}

function readProjection(step: ExperimentStep, grant: unknown) {
  check(
    Object.keys(step).every((key) => stepFields.has(key)),
    'Parâmetro de banco não aceito',
  )
  const { relative, table, allowed } = authorizedTable(grant, step.table)
  const { selected, permitted } = selectedColumns(step.columns, allowed)
  const { where, keys } = equalityFilters(step.where)
  const { limit = 10 } = step
  check(
    typeof limit === 'number' && Number.isSafeInteger(limit) && limit >= 1 && limit <= 30,
    'Limite de registros inválido',
  )
  const columns = Array.from(selected, (name) => approvedIdentifier(name, permitted))
  const filters = keys.map((name) => approvedIdentifier(name, permitted) + ' = ?')
  const params = filterValues(where)
  return { relative, table, columns, filters, params, limit }
}

function outputValue(value: SQLOutputValue): number | string | null {
  check(
    value === null ||
      typeof value === 'number' ||
      (typeof value === 'string' && value.length <= 2000),
    'Campo binário ou grande demais',
  )
  return typeof value === 'string' ? redact(value) : value
}

async function queryProjection(root: string, projection: ReturnType<typeof readProjection>) {
  const { relative, table, columns, filters, params, limit } = projection
  const target = await scopedPath(root, relative)
  const info = await stat(target)
  check(info.isFile() && info.size <= 128 * 1024 * 1024, 'Base inválida ou grande demais')
  const { DatabaseSync } = await import('node:sqlite')
  const db = new DatabaseSync(target, {
    readOnly: true,
    enableDoubleQuotedStringLiterals: false,
    timeout: 1000,
  })
  try {
    db.exec('PRAGMA query_only=ON; PRAGMA trusted_schema=OFF;')
    check(
      db.prepare("SELECT type FROM pragma_table_list WHERE schema='main' AND name=?").get(table)
        ?.type === 'table',
      'Use somente tabelas físicas',
    )
    const query =
      'SELECT ' +
      columns.join(', ') +
      ' FROM main.' +
      identifier(table) +
      ' WHERE ' +
      filters.join(' AND ') +
      ' LIMIT ?'
    const rows = db.prepare(query).all(...params, limit + 1)
    const output = rows
      .slice(0, limit)
      .map((row) =>
        Object.fromEntries(Object.entries(row).map(([key, value]) => [key, outputValue(value)])),
      )
    check(JSON.stringify(output).length <= 32000, 'Resultado grande demais')
    return { rows: output, hasMore: rows.length > limit }
  } finally {
    db.close()
  }
}

/** Builds a read-only SQLite reader limited to projections declared in the mission. */
export function databaseReader({
  mission,
  root,
}: {
  root: string
  mission: { database?: unknown }
}) {
  const grant = mission.database
  if (!grant) return undefined
  return async (step: ExperimentStep) => queryProjection(root, readProjection(step, grant))
}
