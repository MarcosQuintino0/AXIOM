import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

import type { Comparacao, Equivalencia } from '../../../contracts/performance.js'
import { save } from '../../../core/persistence/json.js'
import { nextTransaction, resetStatements } from '../../../tools/performance/postgres.js'
import { healthUrl, type LoadedPerformanceMission } from '../shared/mission.js'
import { withServer } from '../shared/versions.js'
import type { CompareOptions } from './compare.js'
import { countCall, diagnoseRunning, type RequestDiagnosis } from './diagnose.js'
import {
  apiSupport,
  type Collected,
  collectResponses,
  compareResponses,
  loginUsers,
  refusalDetails,
  rejectBrokenResponses,
  skippedWrites,
  succeeded,
} from './equivalence.js'
import { assertObservedFields } from './observed-fields.js'
import { isRead, matchesApi, type ProbeFile, type ProbeRequest } from './requests.js'
import type { QueryCounts } from './verdict.js'

export interface ProbeResult {
  equivalencia: Equivalencia | null
  consultas: Comparacao['consultas']
  counts: QueryCounts | null
  tempo?: Comparacao['tempo_no_banco']
  primeira?: Comparacao['consultas_na_primeira_chamada']
  notes: Record<string, string>
  /** The API under test is not a GET, was declared as a read and wrote nothing. */
  leitura?: boolean
}

export type Diagnoses = Map<ProbeRequest, RequestDiagnosis>

/** Requests of the measured API worth counting: a refused case has no queries to compare. */
export function countable(
  file: ProbeFile,
  responses: readonly Collected[],
  api: string,
): ProbeRequest[] {
  const refused = new Set(
    responses.filter(({ resposta }) => !succeeded(resposta)).map(({ item }) => item),
  )
  return file.requisicoes.filter((item) => matchesApi(item, api) && !refused.has(item))
}

/** Reads of the measured API counted before any other call, while the caches are still empty. */
async function firstCalls(
  loaded: LoadedPerformanceMission,
  file: ProbeFile,
  api: string,
  env: NodeJS.ProcessEnv,
): Promise<Map<ProbeRequest, number>> {
  const target = { base: loaded.mission.api.endereco, database: loaded.mission.banco! }
  const reads = file.requisicoes.filter((item) => isRead(item) && matchesApi(item, api))
  const tokens = await loginUsers(file, target.base, env)
  const counts = new Map<ProbeRequest, number>()
  for (const item of reads) counts.set(item, (await countCall(target, item, tokens)).consultas)
  return counts
}

/** The diagnosis runs after the responses are read, so its own first call is no longer one. */
export function withFirstCalls(
  requests: readonly ProbeRequest[],
  diagnosis: readonly RequestDiagnosis[],
  first: ReadonlyMap<ProbeRequest, number>,
): Diagnoses {
  const pairs = requests.map((item, index): [ProbeRequest, RequestDiagnosis] => {
    const count = first.get(item)
    const found = diagnosis[index]!
    return [item, count === undefined ? found : { ...found, consultas_na_primeira_chamada: count }]
  })
  return new Map(pairs)
}

interface Probed {
  /** Next transaction when the version was up and nothing had been called. */
  transaction: string
  responses: Collected[]
  diagnosis: Diagnoses
}

/** Same mission without returning the data to the starting state. */
export const withoutRestore = (loaded: LoadedPerformanceMission): LoadedPerformanceMission => ({
  ...loaded,
  mission: { ...loaded.mission, restaurar: [] },
})

/** Data restored only once must stay as they were, or the second version would find other data. */
function refuseKeptWrites(loaded: LoadedPerformanceMission, before: string): void {
  if (nextTransaction(loaded.mission.banco!) !== before)
    throw new Error(
      'Algo gravou no banco durante a conferência (a API, o login ou a subida de uma versão). Rode sem --restaurar-uma-vez.',
    )
}

/** True when the measured API is not a GET and every call to it is declared as a read. */
export function declaredRead(file: ProbeFile, api: string): boolean {
  const others = file.requisicoes.filter((item) => matchesApi(item, api) && item.metodo !== 'GET')
  return others.length > 0 && others.every(isRead)
}

async function probeOne(
  loaded: LoadedPerformanceMission,
  options: CompareOptions,
  file: ProbeFile,
  version: string,
): Promise<Probed> {
  const id = `${options.id}-${version}`
  const log = join(loaded.dir, 'diagnosticos', id + '.servidor.log')
  const base = loaded.mission.api.endereco
  return withServer(loaded, version, log, async (env) => {
    // Creates the extension after a restore, which would look like a write of the version.
    resetStatements(loaded.mission.banco!)
    const transaction = nextTransaction(loaded.mission.banco!)
    const first = await firstCalls(loaded, file, options.api, env)
    const responses = await collectResponses(file, base, env)
    rejectBrokenResponses(responses, options.api, version)
    const requests = countable(file, responses, options.api)
    const database = loaded.mission.banco!
    const found = requests.length
      ? await diagnoseRunning({
          file,
          requests,
          base,
          database,
          env,
          first,
          ...(options.rapida ? { repetitions: 1 } : {}),
        })
      : []
    const diagnosis = withFirstCalls(requests, found, first)
    mkdirSync(join(loaded.dir, 'diagnosticos'), { recursive: true })
    save(join(loaded.dir, 'diagnosticos', id + '.json'), {
      id,
      versao: version,
      saude: healthUrl(loaded.mission.api),
      requisicoes: [...diagnosis.values()],
    })
    return { transaction, responses, diagnosis }
  })
}

/** Time in the database where the original spends the most, whatever the number of queries. */
function slowestInDatabase(
  original: readonly RequestDiagnosis[],
  changed: readonly RequestDiagnosis[],
): NonNullable<Comparacao['tempo_no_banco']> {
  const times = original.map((item, index) => ({
    requisicao: item.requisicao,
    original_ms: item.tempo_sql_por_requisicao_ms,
    alterada_ms: changed[index]!.tempo_sql_por_requisicao_ms,
  }))
  return times.reduce((best, item) => (item.original_ms > best.original_ms ? item : best))
}

/** Largest first call of each version, among the reads both of them answered. */
function heaviestFirst(
  original: readonly RequestDiagnosis[],
  changed: readonly RequestDiagnosis[],
): Pick<ProbeResult, 'primeira'> {
  const largest = (items: readonly RequestDiagnosis[]) =>
    Math.max(...items.flatMap((item) => item.consultas_na_primeira_chamada ?? []))
  const primeira = { original: largest(original), alterada: largest(changed) }
  return Object.values(primeira).every(Number.isFinite) ? { primeira } : {}
}

/** Queries of the heaviest request of the original, plus the totals of every request. */
export function queries(before: Diagnoses, after: Diagnoses): Omit<ProbeResult, 'equivalencia'> {
  // Only requests that succeeded in both versions have counts to compare.
  const both = [...before.keys()].filter((item) => after.has(item))
  const original = both.map((item) => before.get(item)!)
  const changed = both.map((item) => after.get(item)!)
  if (!original.length) return { consultas: null, counts: null, notes: {} }
  const heaviest = original.reduce(
    (best, item, index) =>
      item.consultas_por_requisicao > (original[best]?.consultas_por_requisicao ?? 0)
        ? index
        : best,
    0,
  )
  const list = (items: RequestDiagnosis[]) =>
    items.map((item) => `${item.requisicao}: ${item.consultas_por_requisicao}`).join('; ')
  return {
    consultas: {
      original: original[heaviest]!.consultas,
      alterada: changed[heaviest]!.consultas,
    },
    counts: {
      original: original.map((item) => item.consultas_por_requisicao),
      alterada: changed.map((item) => item.consultas_por_requisicao),
    },
    tempo: slowestInDatabase(original, changed),
    ...heaviestFirst(original, changed),
    notes: {
      consultas_medidas_em: original[heaviest]!.requisicao,
      consultas_por_requisicao_original: list(original),
      consultas_por_requisicao_alterada: list(changed),
    },
  }
}

/** Responses and queries of both versions, collected outside the measured time. */
export async function probeVersions(
  loaded: LoadedPerformanceMission,
  options: CompareOptions,
): Promise<ProbeResult> {
  const file = options.requisicoes
  if (!file) return { equivalencia: null, consultas: null, counts: null, notes: {} }
  const writes = skippedWrites(file)
  if (writes)
    options.progress?.(
      `atenção: ${writes} chamada(s) que gravam ficam fora da comparação de respostas e não preparam dados para as outras`,
    )
  const original = await probeOne(loaded, options, file, options.original)
  const changed = await probeOne(
    options.restaurarUmaVez ? withoutRestore(loaded) : loaded,
    options,
    file,
    options.alterada,
  )
  if (options.restaurarUmaVez) refuseKeptWrites(loaded, original.transaction)
  const support = apiSupport(original.responses, changed.responses, options.api)
  const reads = file.requisicoes.filter((item) => matchesApi(item, options.api) && isRead(item))
  // Only reads are compared by response; a write is never proven, so it needs no support.
  if (!support && (reads.length || /^\s*GET\s/i.test(options.api)))
    throw new Error(
      `Nenhuma requisição de --api "${options.api}" respondeu com sucesso (2xx) nas duas versões. Confira o caminho, o usuário e a massa. ${refusalDetails(original.responses, changed.responses, options.api)}`,
    )
  const compared = compareResponses(original.responses, changed.responses, file.ignorar)
  // A real difference is reported as it is. Only equal answers can hide a field that both lack.
  if (compared.iguais === compared.comparadas)
    assertObservedFields(file, options.api, original.responses, changed.responses)
  return {
    equivalencia: { ...compared, da_api: support },
    leitura: declaredRead(file, options.api),
    ...queries(original.diagnosis, changed.diagnosis),
  }
}
