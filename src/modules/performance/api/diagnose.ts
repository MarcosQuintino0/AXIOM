import type { Consulta } from '../../../contracts/performance.js'
import {
  type DatabaseTarget,
  explain,
  nextTransaction,
  type Plan,
  readStatements,
  resetStatements,
  type StatementRow,
} from '../../../tools/performance/postgres.js'
import { round2 } from '../shared/statistics.js'
import { loginUsers, send } from './equivalence.js'
import { isRead, type ProbeFile, type ProbeRequest } from './requests.js'
import { cacheHides } from './statistics.js'

const DEFAULT_REPETITIONS = 10
const EXPLAINED = 3

export interface RequestDiagnosis {
  requisicao: string
  chamadas: number
  consultas_por_requisicao: number
  /** Absent for a write, which is not repeated just to be counted. */
  consultas_na_primeira_chamada?: number
  /** A call declared as a read, during which the database wrote nothing. */
  sem_gravacao?: true
  tempo_sql_por_requisicao_ms: number
  consultas: Consulta[]
  planos: (Plan & { sql: string })[]
}

/** Turn accumulated counters into per-request figures. */
export function perRequest(rows: readonly StatementRow[], calls: number): Consulta[] {
  return rows.map((row) => ({
    sql: row.query,
    chamadas_por_requisicao: round2(row.calls / calls),
    tempo_medio_ms: round2(row.total_ms / row.calls),
    linhas_por_requisicao: round2(row.rows / calls),
  }))
}

/** Queries of one request, adding every statement. */
export const totalQueries = (consultas: readonly Consulta[]): number =>
  round2(consultas.reduce((total, item) => total + item.chamadas_por_requisicao, 0))

/** A case of invalid input, refused on purpose. A refused login or a server error is not one. */
const refusedCase = (item: ProbeRequest, status: number) =>
  isRead(item) && status >= 400 && status < 500 && status !== 401 && status !== 403

async function call(item: ProbeRequest, base: string, tokens: ReadonlyMap<string, string>) {
  const { status } = await send(item, base, tokens)
  if (status >= 300)
    throw new Error(`${item.metodo} ${item.caminho} respondeu ${status}: diagnóstico não é válido`)
}

/** One line for the terminal, with a warning when a cache hides queries. */
export function describeDiagnosis(item: RequestDiagnosis): string {
  const { requisicao, consultas_por_requisicao: calls, tempo_sql_por_requisicao_ms: time } = item
  const first = item.consultas_na_primeira_chamada
  const line = `${requisicao}: ${calls} consultas por chamada, ${time} ms de SQL`
  return first !== undefined && cacheHides(first, calls)
    ? `${line}. ATENÇÃO: foram ${first} na primeira chamada; procure um cache no código`
    : line
}

/**
 * Run calls of one request and refuse a declared read that writes: its effect would not be compared.
 * `transaction` reads the next transaction number, which only a write advances.
 */
export async function refusingWrites<T>(
  item: ProbeRequest,
  transaction: () => string,
  calls: () => Promise<T>,
): Promise<T> {
  if (item.metodo === 'GET' || !item.leitura) return calls()
  const before = transaction()
  const result = await calls()
  if (transaction() === before) return result
  throw new Error(
    `${item.metodo} ${item.caminho} está marcada como "leitura", mas o banco gravou ou travou registros durante a chamada. Se outra tarefa usava o banco, pare-a e repita. Se é a própria API que grava, tire a marca: a mudança não pode ser comprovada.`,
  )
}

/** Status and queries of one call. The first one of an address finds the caches empty. */
export async function countCall(
  input: Pick<DiagnoseInput, 'base' | 'database'>,
  item: ProbeRequest,
  tokens: ReadonlyMap<string, string>,
): Promise<{ status: number; consultas: number }> {
  resetStatements(input.database)
  const { status } = await refusingWrites(
    item,
    () => nextTransaction(input.database),
    () => send(item, input.base, tokens),
  )
  return { status, consultas: totalQueries(perRequest(readStatements(input.database), 1)) }
}

export interface DiagnoseInput {
  file: ProbeFile
  requests: readonly ProbeRequest[]
  base: string
  database: DatabaseTarget
  env: NodeJS.ProcessEnv
  repetitions?: number
  /** Reads whose first call was already counted, so they are not called once more for it. */
  first?: ReadonlyMap<ProbeRequest, number>
  /** Told about each GET that answers 4xx, which has no queries worth counting. */
  onRefused?: (request: string, status: number) => void
}

async function diagnoseOne(
  input: DiagnoseInput,
  item: ProbeRequest,
  tokens: ReadonlyMap<string, string>,
): Promise<RequestDiagnosis> {
  const calls = input.repetitions ?? DEFAULT_REPETITIONS
  resetStatements(input.database)
  await refusingWrites(
    item,
    () => nextTransaction(input.database),
    async () => {
      for (let index = 0; index < calls; index++) await call(item, input.base, tokens)
    },
  )
  const rows = readStatements(input.database)
  const consultas = perRequest(rows, calls)
  const slowest = rows.filter((row) => /^\s*select/i.test(row.query)).slice(0, EXPLAINED)
  return {
    requisicao: `${item.metodo} ${item.caminho}`,
    chamadas: calls,
    consultas_por_requisicao: totalQueries(consultas),
    ...(item.metodo !== 'GET' && item.leitura ? { sem_gravacao: true as const } : {}),
    tempo_sql_por_requisicao_ms: round2(rows.reduce((sum, row) => sum + row.total_ms, 0) / calls),
    consultas,
    planos: slowest.flatMap((row) => {
      const plan = explain(input.database, row.query)
      return plan ? [{ sql: row.query, ...plan }] : []
    }),
  }
}

/** Sequential calls against a running backend, counted by pg_stat_statements. */
export async function diagnoseRunning(input: DiagnoseInput): Promise<RequestDiagnosis[]> {
  const tokens = await loginUsers(input.file, input.base, input.env)
  const results: RequestDiagnosis[] = []
  for (const item of input.requests) {
    if (input.first?.has(item)) {
      results.push(await diagnoseOne(input, item, tokens))
      continue
    }
    // Counted apart: the first call may run metadata queries only once, or fill a cache.
    const { status, consultas } = await countCall(input, item, tokens)
    if (input.onRefused && refusedCase(item, status))
      input.onRefused(`${item.metodo} ${item.caminho}`, status)
    else
      results.push({
        ...(await diagnoseOne(input, item, tokens)),
        ...(isRead(item) ? { consultas_na_primeira_chamada: consultas } : {}),
      })
  }
  if (!results.length) throw new Error('Nenhuma requisição respondeu com sucesso para diagnosticar')
  return results
}
