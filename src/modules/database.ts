import type { JsonObject } from '../core/types.js'
import { stat } from 'node:fs/promises'
import { safeRelative, scopedPath, redact } from '../context/safety.js'
import { requireThat as check } from '../core/store.js'

function identifier(name: string) {
  check(
    typeof name === 'string' &&
      /^[A-Za-z_][a-zA-Z0-9_]{0,63}$/.test(name) &&
      !/^sqlite_/i.test(name),
    'Identificador inválido',
  )
  return '"' + name + '"'
}

// No arbitrary SQL. The trusted operator grants an explicit projection in the mission.
export function databaseReader({
  mission,
  root,
}: {
  root: string
  mission: { database?: JsonObject }
}) {
  const grant = mission.database
  if (!grant) return undefined
  return async (step: JsonObject) => {
    const { table, columns, where, limit = 10 } = step
    check(
      Object.keys(step).every((k) =>
        ['action', 'table', 'columns', 'where', 'limit', 'saveAs'].includes(k),
      ),
      'Parâmetro de banco não aceito',
    )
    const path = safeRelative(grant.path)
    check(path && !path.startsWith('.qa/'), 'Base fora do escopo')
    check(grant.tables && Object.hasOwn(grant.tables, table), 'Tabela não autorizada')
    const allowed = grant.tables[table]
    check(
      Array.isArray(allowed) &&
        Array.isArray(columns) &&
        columns.length >= 1 &&
        columns.length <= 12,
      'Escolha entre 1 e 12 colunas',
    )
    check(
      where &&
        typeof where === 'object' &&
        !Array.isArray(where) &&
        Object.keys(where).length > 0 &&
        Object.keys(where).length <= 6,
      'Use de 1 a 6 filtros de igualdade',
    )
    check(Number.isSafeInteger(limit) && limit >= 1 && limit <= 30, 'Limite de registros inválido')
    const keys = Object.keys(where)
    for (const k of [...columns, ...keys]) {
      identifier(k)
      check(allowed.includes(k), 'Coluna não autorizada')
    }
    const params = Object.values(where)
    check(
      params.every(
        (v): v is string | number =>
          Number.isSafeInteger(v) || (typeof v === 'string' && v.length <= 200),
      ),
      'Valor do filtro inválido',
    )
    const target = await scopedPath(root, path)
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
        columns.map(identifier).join(', ') +
        ' FROM main.' +
        identifier(table) +
        ' WHERE ' +
        keys.map((k) => identifier(k) + ' = ?').join(' AND ') +
        ' LIMIT ?'
      const rows = db.prepare(query).all(...params, limit + 1)
      const output = rows.slice(0, limit).map((row) =>
        Object.fromEntries(
          Object.entries(row).map(([k, v]) => {
            check(
              v === null || typeof v === 'number' || (typeof v === 'string' && v.length <= 2000),
              'Campo binário ou grande demais',
            )
            return [k, typeof v === 'string' ? redact(v) : v]
          }),
        ),
      )
      check(JSON.stringify(output).length <= 32000, 'Resultado grande demais')
      return { rows: output, hasMore: rows.length > limit }
    } finally {
      db.close()
    }
  }
}
