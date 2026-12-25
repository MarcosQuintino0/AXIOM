import { execFileSync } from 'node:child_process'

import { isRecord } from '../../contracts/record.js'

export interface DatabaseTarget {
  conteiner: string
  base: string
  usuario: string
}

export interface ContainerState {
  running: boolean
  /** Host ports published for the PostgreSQL port of the container. */
  ports: number[]
}

function docker(args: string[], input?: string): string {
  return execFileSync('docker', args, {
    encoding: 'utf8',
    timeout: 120_000,
    maxBuffer: 20_000_000,
    stdio: ['pipe', 'pipe', 'pipe'],
    ...(input === undefined ? {} : { input }),
  })
}

/** True for a socket, a local pipe or TCP on exactly a loopback host. */
export function isLocalDockerHost(host: string): boolean {
  return /^(unix:\/\/\/|npipe:\/{4}\.\/|tcp:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?\/?$)/.test(
    host,
  )
}

/** True when the Docker engine in use is on this machine (socket, pipe or loopback). */
export function dockerIsLocal(): boolean {
  const configured = process.env.DOCKER_HOST
  if (configured) return isLocalDockerHost(configured)
  try {
    return isLocalDockerHost(
      docker(['context', 'inspect', '--format', '{{.Endpoints.docker.Host}}']).trim(),
    )
  } catch {
    return false
  }
}

const record = (value: unknown) => (isRecord(value) ? value : {})

/** Read the published ports from `docker inspect` data. */
export function parseContainerState(json: string): ContainerState {
  const data: unknown = JSON.parse(json)
  const item = record(Array.isArray(data) ? data[0] : data)
  const published = record(record(item.NetworkSettings).Ports)['5432/tcp']
  const bindings: unknown[] = Array.isArray(published) ? published : []
  return {
    running: record(item.State).Running === true,
    ports: bindings.map((binding) => Number(record(binding).HostPort)).filter(Boolean),
  }
}

/** State of a container, or undefined when it does not exist. */
export function inspectContainer(name: string): ContainerState | undefined {
  try {
    return parseContainerState(docker(['inspect', '--type', 'container', name]))
  } catch {
    return undefined
  }
}

/** Run SQL with psql inside the container. The script goes through stdin, never a shell. */
function psql(target: DatabaseTarget, script: string): string {
  const args = ['exec', '-i', target.conteiner, 'psql', '-X', '-q', '-A', '-t']
  args.push('-v', 'ON_ERROR_STOP=1', '-U', target.usuario, '-d', target.base, '-f', '-')
  try {
    return docker(args, script)
  } catch (error) {
    const stderr = record(error).stderr
    const detail = typeof stderr === 'string' ? stderr.trim().slice(0, 500) : undefined
    throw new Error('psql falhou: ' + (detail ?? 'sem detalhe'), { cause: error })
  }
}

/** Create the extension when possible and clear the statement counters. */
export function resetStatements(target: DatabaseTarget): void {
  psql(
    target,
    'CREATE EXTENSION IF NOT EXISTS pg_stat_statements;\nSELECT pg_stat_statements_reset();',
  )
}

export interface StatementRow {
  query: string
  calls: number
  total_ms: number
  rows: number
}

const SCHEMA_STATE = `
SELECT md5(coalesce(string_agg(item, '|' ORDER BY item), '')) FROM (
  SELECT indexdef AS item FROM pg_indexes WHERE schemaname NOT IN ('pg_catalog', 'information_schema')
  UNION ALL
  SELECT concat_ws(':', table_schema, table_name, column_name, data_type, column_default, is_nullable)
  FROM information_schema.columns WHERE table_schema NOT IN ('pg_catalog', 'information_schema')
  UNION ALL
  SELECT concat_ws(':', c.relname, c.relkind, array_to_string(c.reloptions, ',')) FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname NOT IN ('pg_catalog', 'information_schema') AND n.nspname NOT LIKE 'pg_t%'
  UNION ALL
  SELECT pg_get_triggerdef(oid) FROM pg_trigger WHERE NOT tgisinternal
  UNION ALL
  SELECT md5(prosrc) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname NOT IN ('pg_catalog', 'information_schema')
) AS items;
SELECT coalesce(sum(n_tup_ins + n_tup_upd + n_tup_del), 0) FROM pg_stat_user_tables;`

/**
 * Schema and number of rows written since the data was restored. Two versions that leave the same
 * state did not change the database differently, for example with a migration or an index.
 */
export const databaseState = (target: DatabaseTarget): string => psql(target, SCHEMA_STATE).trim()

/** True when a statement changes data, wherever the change is written in it. */
export const writesData = (sql: string): boolean =>
  /\b(insert\s+into|delete\s+from|merge\s+into|truncate|update\s+(only\s+)?[\w".]+(\s+(as\s+)?\w+)?\s+set)\b/i.test(
    sql,
  )

const NOT_COUNTED =
  /^\s*(begin|commit|rollback|set|reset|show|savepoint|release|discard|deallocate)\b/i
const OWN_QUERY = /pg_stat_statements/i

/** Keep the application statements: the collection itself and transaction control are dropped. */
export function applicationStatements(json: string): StatementRow[] {
  const data: unknown = JSON.parse(json.trim() || '[]')
  if (!Array.isArray(data)) return []
  // type rationale: the query of readStatements builds each row with exactly these four columns.
  return (data as StatementRow[]).filter(
    (row) => !OWN_QUERY.test(row.query) && !NOT_COUNTED.test(row.query),
  )
}

/** Application statements counted since the last reset. */
export function readStatements(target: DatabaseTarget): StatementRow[] {
  const sql =
    "SELECT coalesce(json_agg(json_build_object('query', query, 'calls', calls, " +
    "'total_ms', total_exec_time, 'rows', rows) ORDER BY total_exec_time DESC), '[]') " +
    'FROM pg_stat_statements WHERE dbid = (SELECT oid FROM pg_database WHERE datname = current_database());'
  return applicationStatements(psql(target, sql))
}

export interface Plan {
  tipo: 'executado' | 'generico'
  plano: string
}

/**
 * Plan of a SELECT. Parameterised texts use a generic plan, which does not execute them.
 * Everything else runs inside a read-only transaction that is rolled back.
 */
export function explain(target: DatabaseTarget, query: string): Plan | undefined {
  const sql = query.trim()
  // Only one plain SELECT: a semicolon or backslash could smuggle another command into psql.
  if (!/^select\b/i.test(sql) || /[;\\]/.test(sql)) return undefined
  const generic = /\$\d+/.test(sql) || /\bfor\s+(update|no key update|share)\b/i.test(sql)
  const options = generic ? 'GENERIC_PLAN' : 'ANALYZE, BUFFERS'
  const script = `BEGIN READ ONLY;\nEXPLAIN (${options}) ${sql};\nROLLBACK;`
  try {
    return { tipo: generic ? 'generico' : 'executado', plano: psql(target, script).trim() }
  } catch {
    return generic ? preparedPlan(target, sql) : undefined
  }
}

/** Same plan on PostgreSQL 15 and older, which do not know GENERIC_PLAN. Nothing is executed. */
function preparedPlan(target: DatabaseTarget, sql: string): Plan | undefined {
  const total = Math.max(0, ...[...sql.matchAll(/\$(\d+)/g)].map((match) => Number(match[1])))
  if (!total) return undefined
  const values = Array.from({ length: total }, () => 'NULL').join(', ')
  const script = `SET plan_cache_mode = force_generic_plan;\nPREPARE qa_plan AS ${sql};\nEXPLAIN EXECUTE qa_plan(${values});`
  try {
    return { tipo: 'generico', plano: psql(target, script).trim() }
  } catch {
    return undefined // Some generated statements cannot be planned without real parameter types.
  }
}
