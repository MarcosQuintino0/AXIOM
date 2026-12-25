import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import type { Rodada } from '../../../contracts/performance.js'
import { save } from '../../../core/persistence/json.js'
import type { K6Run } from '../../../tools/performance/k6.js'
import { median, round2 } from '../shared/statistics.js'
import { loginUsers, send, succeeded } from './equivalence.js'
import { isRead, matchesApi, type ProbeFile, type ProbeRequest } from './requests.js'
import { QUICK_TEST } from './statistics.js'

/** Fewest timed calls of one round: its median drops an isolated spike. */
const MIN_CALLS = 6
/** A fast API is called until this time passes, so the median rests on more calls. */
const MIN_ROUND_MS = 5_000
/** A very slow API needs fewer calls: the pairs already repeat them, and the wait would be long. */
const SLOW = { calls: 3, ms: 15_000 }

/** True when the calls of a round already support its typical time. */
export const enoughCalls = (calls: number, elapsedMs: number): boolean =>
  (calls >= MIN_CALLS && elapsedMs >= MIN_ROUND_MS) || (calls >= SLOW.calls && elapsedMs >= SLOW.ms)

/** What a quick round sends: one call of the API under test, repeated one at a time. */
export interface QuickCalls {
  file: ProbeFile
  request: ProbeRequest
}

/** The first read of the measured API in the file is the one timed; the others compare responses. */
export function timedRequest(file: ProbeFile, api: string): ProbeRequest {
  const found = file.requisicoes.find((item) => matchesApi(item, api) && isRead(item))
  if (found) return found
  throw new Error(
    `Nenhuma leitura do arquivo de requisições casa com --api "${api}". Se a API é um POST que só consulta (como um relatório), marque a requisição com "leitura": true.`,
  )
}

/** Time below which `share` of the calls ended. */
function percentile(sorted: readonly number[], share: number): number {
  return sorted[Math.max(0, Math.ceil(sorted.length * share) - 1)]!
}

type Metrics = Omit<Rodada, 'id' | 'versao' | 'inicio' | 'log' | 'resumo' | 'teste'>

/** The figures k6 would give, from the calls of one round. */
export function metricsOf(times: readonly number[], failures: number, elapsedMs: number): Metrics {
  const sorted = [...times].sort((left, right) => left - right)
  const failed = round2((failures / times.length) * 100)
  return {
    respostas: times.length,
    requisicoes_por_segundo: round2((times.length * 1000) / Math.max(elapsedMs, 1)),
    erros_percentual: failed,
    conferencias_percentual: round2(100 - failed),
    descartadas: 0,
    mediana_ms: round2(median(sorted)),
    p95_ms: round2(percentile(sorted, 0.95)),
    p99_ms: round2(percentile(sorted, 0.99)),
    maximo_ms: round2(sorted.at(-1)!),
  }
}

export interface QuickInput {
  calls: QuickCalls
  base: string
  env: NodeJS.ProcessEnv
  dir: string
  /** Authorized rate, which spaces the calls of a very fast API. */
  rps: number
  timeoutMs: number
}

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms))

/** One warm-up call, then timed calls one after the other against a running backend. */
export async function runQuick(input: QuickInput): Promise<K6Run> {
  const { calls, base, env, dir, rps, timeoutMs } = input
  const tokens = await loginUsers(calls.file, base, env)
  const start = performance.now()
  const opening = await send(calls.request, base, tokens)
  if (!succeeded(opening))
    throw new Error(`A primeira chamada da rodada respondeu ${opening.status}`)
  const first = round2(performance.now() - start)
  const times: number[] = []
  const lines = [`primeira chamada: ${first} ms`]
  let failures = 0
  const measured = performance.now()
  const elapsed = () => performance.now() - measured
  while (!enoughCalls(times.length, elapsed())) {
    if (performance.now() - start > timeoutMs)
      throw new Error('A rodada passou do limite de minutos da missão')
    const before = performance.now()
    const response = await send(calls.request, base, tokens)
    const time = performance.now() - before
    times.push(time)
    if (!succeeded(response)) failures++
    lines.push(`chamada ${times.length}: ${response.status} em ${round2(time)} ms`)
    await pause(Math.max(0, 1000 / rps - time))
  }
  const metrics = { ...metricsOf(times, failures, elapsed()), primeira_ms: first }
  mkdirSync(dir, { recursive: true })
  const summaryFile = join(dir, 'resumo.json')
  const logFile = join(dir, 'chamadas.log')
  // Same summary as the k6 project, so the report checks both kinds of round with one rule.
  save(summaryFile, { formato: 'k6-resumo-v1', cenario: 'medicao', origem: QUICK_TEST, ...metrics })
  writeFileSync(logFile, lines.join('\n') + '\n')
  return { metrics, exitCode: 0, logFile, summaryFile }
}
