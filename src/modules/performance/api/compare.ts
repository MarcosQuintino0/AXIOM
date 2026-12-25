import { existsSync, mkdirSync, readdirSync } from 'node:fs'
import { cpus, platform, release, totalmem } from 'node:os'
import { join } from 'node:path'

import type { Comparacao, Par, Rodada } from '../../../contracts/performance.js'
import { read, save } from '../../../core/persistence/json.js'
import { digest } from '../../../core/shared/hash.js'
import { k6Image } from '../../../tools/performance/k6.js'
import { saveDiff, staleBinaryWarnings, versionDiff } from '../shared/diff.js'
import type { LoadedPerformanceMission } from '../shared/mission.js'
import { checkId } from '../shared/versions.js'
import { fingerprint } from './fingerprint.js'
import { hasObservedFields } from './observed-fields.js'
import { type ProbeResult, probeVersions, withoutRestore } from './probe.js'
import { type QuickCalls, timedRequest } from './quick.js'
import { type ProbeFile, requireApiRequest } from './requests.js'
import { checkPlannedRate, roundDir, runRound, thresholdsMet } from './rounds.js'
import { assertSafeToLoad, K6_IMAGE } from './safety.js'
import {
  chooseMeasure,
  pairStability,
  QUICK_TEST,
  stabilityOf,
  summarizePairs,
} from './statistics.js'
import { type QueryCounts, verdictOf } from './verdict.js'

export const DEFAULT_PAIRS = 5
export const DEFAULT_STABILITY_ROUNDS = 2

export interface CompareOptions {
  id: string
  teste: string
  api: string
  original: string
  alterada: string
  pares: number
  /** Rounds of the original in each arm of the stability check; 0 skips it. */
  estabilidade: number
  requisicoes?: ProbeFile
  /** Quick proof: a few calls sent by the CLI, without k6. Needs `requisicoes`. */
  rapida?: boolean
  /** Restore only before the first version. Refused when something writes to the database. */
  restaurarUmaVez?: boolean
  progress?: (message: string) => void
}

/** Position of each arm per round: A B, B A, A B... */
export const armOrder = (index: number): readonly ['a' | 'b', 'a' | 'b'] =>
  index % 2 === 0 ? ['a', 'b'] : ['b', 'a']

const file = (loaded: LoadedPerformanceMission, id: string) =>
  join(loaded.dir, 'comparacoes', id + '.json')

/** What the responses were compared with in one attempt. */
export interface Attempt {
  ignorados: string
  requisicoes: string[]
}

interface Marker {
  impressao: string
  /** Every different attempt with this ID, in order. */
  tentativas?: Attempt[]
}

const markerFile = (loaded: LoadedPerformanceMission, id: string) =>
  join(loaded.dir, 'rodadas', id + '.impressao.json')

function saveMarker(loaded: LoadedPerformanceMission, id: string, marker: Marker): void {
  mkdirSync(join(loaded.dir, 'rodadas'), { recursive: true })
  save(markerFile(loaded, id), marker)
}

/** Refuses rounds of other code and records what each attempt compared. Returns the earlier ones. */
export function checkResume(
  loaded: LoadedPerformanceMission,
  id: string,
  print: string,
  attempt: Attempt,
): Attempt[] {
  const marker = markerFile(loaded, id)
  const known = existsSync(marker) ? read<Marker>(marker) : null
  if (known && known.impressao !== print)
    throw new Error(`A comparação "${id}" já tem rodadas de outro teste ou versão. Use outro --id.`)
  const tentativas = [...(known?.tentativas ?? [])]
  if (JSON.stringify(tentativas.at(-1)) !== JSON.stringify(attempt)) tentativas.push(attempt)
  saveMarker(loaded, id, { impressao: print, tentativas })
  return tentativas.slice(0, -1)
}

type Compared = Pick<CompareOptions, 'requisicoes'>

const ignoredFields = (options: Compared) => options.requisicoes?.ignorar.join(', ') || 'nenhum'

const attemptOf = (options: Compared): Attempt => ({
  ignorados: ignoredFields(options),
  requisicoes: (options.requisicoes?.requisicoes ?? []).map(
    ({ metodo, caminho, usuario }) => `${metodo} ${caminho}${usuario ? ` (${usuario})` : ''}`,
  ),
})

type Identified = Compared & Pick<CompareOptions, 'id'>

/** Never equal to the print of an ordinary comparison, so `checkResume` refuses the ID later. */
const OBSERVED_PRINT = 'campos-observados-v1:'

/**
 * A comparison that also requires observed fields never reuses an ID. If it failed, the result of
 * an earlier run would stay in the usual path and look like its own.
 */
function hasExistingRounds(loaded: LoadedPerformanceMission, id: string): boolean {
  const folder = join(loaded.dir, 'rodadas')
  if (!existsSync(folder)) return false
  const prefix = id.toLowerCase() + '-'
  return readdirSync(folder).some((entry) => {
    const name = entry.toLowerCase()
    return (
      name.startsWith(prefix) &&
      /^(?:p\d+-(?:original|alterada)|estab-\d+[ab])$/.test(name.slice(prefix.length))
    )
  })
}

function refuseObservedReuse(loaded: LoadedPerformanceMission, options: Identified): void {
  if (!hasObservedFields(options.requisicoes)) return
  if (
    existsSync(markerFile(loaded, options.id)) ||
    existsSync(file(loaded, options.id)) ||
    hasExistingRounds(loaded, options.id)
  )
    throw new Error(
      `A comparação "${options.id}" já foi usada. A conferência dos campos exigidos precisa de um ID novo. Use outro --id.`,
    )
}

/**
 * Take the ID of a comparison and return its earlier attempts. With observed fields the marker
 * holds only the print: no field, request or rule.
 */
export function registerAttempt(
  loaded: LoadedPerformanceMission,
  options: Identified,
  print: string,
): Attempt[] {
  if (!hasObservedFields(options.requisicoes))
    return checkResume(loaded, options.id, print, attemptOf(options))
  refuseObservedReuse(loaded, options)
  saveMarker(loaded, options.id, { impressao: OBSERVED_PRINT + print })
  return []
}

/** Ignored fields that changed and requests that were taken out since an earlier attempt. */
export function earlierAttempts(
  earlier: readonly Attempt[],
  current: Attempt,
): Record<string, string> {
  const ignored = earlier.map((item) => item.ignorados).filter((item) => item !== current.ignorados)
  const removed = earlier
    .flatMap((item) => item.requisicoes)
    .filter((item) => !current.requisicoes.includes(item))
  const text = (items: string[]) => [...new Set(items)].join(' | ')
  return {
    ...(ignored.length ? { campos_ignorados_em_tentativas_anteriores: text(ignored) } : {}),
    ...(removed.length ? { chamadas_retiradas_da_comparacao: text(removed) } : {}),
  }
}

/** One more round per arm lets the median drop a single spike, such as a system update. */
const EXTRA_STABILITY_ROUNDS = 1

async function stabilityRounds(
  loaded: LoadedPerformanceMission,
  options: CompareOptions,
  arms: Record<'a' | 'b', Rodada[]>,
  index: number,
): Promise<void> {
  for (const arm of armOrder(index)) {
    options.progress?.(`estabilidade ${index + 1} (${arm})`)
    arms[arm].push(
      await runRound(loaded, {
        id: `${options.id}-estab-${index + 1}${arm}`,
        versao: options.original,
        teste: options.teste,
      }),
    )
  }
}

async function stability(loaded: LoadedPerformanceMission, options: CompareOptions) {
  const arms: Record<'a' | 'b', Rodada[]> = { a: [], b: [] }
  if (!options.estabilidade) return { arms, result: null }
  for (let index = 0; index < options.estabilidade; index++)
    await stabilityRounds(loaded, options, arms, index)
  const judged = () => stabilityOf(arms.a, arms.b, chooseMeasure([...arms.a, ...arms.b]))
  let result = judged()
  for (let extra = 0; !result.estavel && extra < EXTRA_STABILITY_ROUNDS; extra++) {
    options.progress?.('houve um pico na máquina: mais uma rodada de cada lado')
    await stabilityRounds(loaded, options, arms, options.estabilidade + extra)
    result = judged()
  }
  return { arms, result }
}

/** Calls of a quick proof; undefined when k6 measures. */
function quickCalls({ rapida, requisicoes, api }: CompareOptions): QuickCalls | undefined {
  if (!rapida) return undefined
  if (!requisicoes) throw new Error('A prova rápida precisa do arquivo de requisições')
  return { file: requisicoes, request: timedRequest(requisicoes, api) }
}

async function runPair(
  loaded: LoadedPerformanceMission,
  options: CompareOptions,
  index: number,
): Promise<Par> {
  const chamadas = quickCalls(options)
  const names = { a: options.original, b: options.alterada }
  const rounds: Record<string, Rodada> = {}
  for (const arm of armOrder(index)) {
    options.progress?.(`par ${index + 1}/${options.pares}: ${names[arm]}`)
    rounds[arm] = await runRound(loaded, {
      id: `${options.id}-p${index + 1}-${arm === 'a' ? 'original' : 'alterada'}`,
      versao: names[arm],
      teste: options.teste,
      ...(chamadas ? { chamadas } : {}),
    })
  }
  return {
    ordem: index % 2 === 0 ? 'original-alterada' : 'alterada-original',
    original: rounds.a!,
    alterada: rounds.b!,
  }
}

function measuredWith(options: CompareOptions): Record<string, string> {
  const request = quickCalls(options)?.request
  if (!request) return { k6: k6Image(K6_IMAGE) }
  return { chamada_cronometrada: `${request.metodo} ${request.caminho}, uma por vez, sem carga` }
}

function environment(state: State, options: CompareOptions): Record<string, string> {
  const { probe } = state
  return {
    sistema: `${platform()} ${release()}`,
    processador: `${cpus()[0]?.model ?? 'desconhecido'} (${cpus().length} núcleos)`,
    memoria_gb: String(Math.round(totalmem() / 2 ** 30)),
    ...measuredWith(options),
    campos_ignorados: ignoredFields(options),
    ...earlierAttempts(state.anteriores, attemptOf(options)),
    ...probe.notes,
  }
}

interface State {
  estabilidade: Comparacao['estabilidade']
  probe: ProbeResult
  pares: Par[]
  mudanca: NonNullable<Comparacao['mudanca']>
  /** Earlier attempts with the same ID, so a loosened comparison stays visible. */
  anteriores: Attempt[]
}

/**
 * Every original round missed a k6 threshold and every altered round met all of them. Errors,
 * checks and dropped calls are judged apart, so what is left is the latency target.
 */
function targetReached(loaded: LoadedPerformanceMission, pairs: readonly Par[]): boolean {
  const clean = (round: Rodada) =>
    round.erros_percentual < 1 && (round.conferencias_percentual ?? 0) > 99
  return pairs.every(
    ({ original, alterada }) =>
      clean(original) &&
      thresholdsMet(loaded, original.id) === false &&
      thresholdsMet(loaded, alterada.id) === true,
  )
}

const totals = ({ original, alterada }: QueryCounts) => ({
  original: [...original],
  alterada: [...alterada],
})

/** The result is rebuilt and saved after every pair, so an interrupted run stays readable. */
function assemble(
  loaded: LoadedPerformanceMission,
  options: CompareOptions,
  state: State,
): Comparacao {
  const { pares, probe, mudanca } = state
  const estabilidade = options.rapida ? pairStability(pares) : state.estabilidade
  const rounds = pares.flatMap((pair) => [pair.original, pair.alterada])
  const medida = chooseMeasure(rounds)
  const result: Comparacao = {
    formato: 'performance-comparacao-v1',
    id: options.id,
    teste: options.teste,
    api: options.api,
    medida_principal: medida,
    original: options.original,
    alterada: options.alterada,
    estabilidade,
    pares,
    resumo: summarizePairs(pares, medida),
    equivalencia: probe.equivalencia,
    consultas: probe.consultas,
    veredito: { situacao: 'inconclusivo', motivos: [] },
    ...(probe.leitura ? { leitura_conferida: true } : {}),
    ...(probe.counts ? { consultas_totais: totals(probe.counts) } : {}),
    ...(probe.tempo ? { tempo_no_banco: probe.tempo } : {}),
    ...(probe.primeira ? { consultas_na_primeira_chamada: probe.primeira } : {}),
    meta_alcancada: targetReached(loaded, pares),
    mudanca,
    ambiente: environment(state, options),
  }
  const erroMaximoPercentual = loaded.mission.limites.erro_maximo_percentual
  return { ...result, veredito: verdictOf(result, { erroMaximoPercentual }) }
}

const overLimit = (loaded: LoadedPerformanceMission, pair: Par) =>
  [pair.original, pair.alterada].some(
    (round) => round.erros_percentual > loaded.mission.limites.erro_maximo_percentual,
  )

async function measurePairs(
  loaded: LoadedPerformanceMission,
  options: CompareOptions,
  state: State,
): Promise<Comparacao> {
  let result: Comparacao | undefined
  for (let index = 0; index < options.pares; index++) {
    const pair = await runPair(
      options.restaurarUmaVez ? withoutRestore(loaded) : loaded,
      options,
      index,
    )
    state.pares.push(pair)
    result = assemble(loaded, options, state)
    mkdirSync(join(loaded.dir, 'comparacoes'), { recursive: true })
    save(file(loaded, options.id), result)
    if (overLimit(loaded, pair)) {
      options.progress?.('parada: erros acima do limite autorizado')
      break
    }
  }
  return result!
}

/** Everything that can refuse a comparison without starting a backend. */
function prepare(loaded: LoadedPerformanceMission, options: CompareOptions) {
  checkId(options.id)
  refuseObservedReuse(loaded, options)
  if (!Number.isInteger(options.pares) || options.pares < 1)
    throw new Error('--pares precisa ser um número inteiro maior que zero')
  if (options.original === options.alterada)
    throw new Error('A versão original e a alterada precisam ser diferentes')
  if (options.rapida) quickCalls(options)
  assertSafeToLoad(loaded, [options.original, options.alterada], !options.rapida)
  checkPlannedRate(loaded)
  if (options.requisicoes) requireApiRequest(options.requisicoes, options.api)
  const diff = versionDiff(loaded, options.original, options.alterada, (message) =>
    options.progress?.('atenção: ' + message),
  )
  const chamadas = options.rapida ? options.requisicoes : undefined
  const print = `${fingerprint(loaded, { ...options, chamadas })}-${digest(diff)}`
  const anteriores = registerAttempt(loaded, options, print)
  for (const version of [options.original, options.alterada])
    staleBinaryWarnings(loaded, version).forEach((warning) => options.progress?.(warning))
  return { mudanca: saveDiff(loaded, options.id, diff), anteriores }
}

/** The machine oscillated too much to say anything about the change. */
export class UnstableEnvironment extends Error {}

async function checkStability(loaded: LoadedPerformanceMission, options: CompareOptions) {
  const check = await stability(loaded, options)
  if (check.result && !check.result.estavel) {
    const detail = join(roundDir(loaded, options.id + '-estabilidade'), 'estabilidade.json')
    mkdirSync(join(detail, '..'), { recursive: true })
    save(detail, { ...check.result, rodadas: [...check.arms.a, ...check.arms.b] })
    throw new UnstableEnvironment(
      `Ambiente instável: a versão original variou ${check.result.diferenca_percentual}% contra ela mesma (limite ${check.result.limite_percentual}%). A comparação parou. Feche outros programas e use outro --id. Detalhes: ${detail}`,
    )
  }
  return check.result
}

/** Probes outside the measured time, stability, then alternating pairs. */
export async function compareVersions(
  loaded: LoadedPerformanceMission,
  options: CompareOptions,
): Promise<Comparacao> {
  const prepared = prepare(loaded, options)
  options.progress?.('conferindo respostas e consultas')
  const probe = await probeVersions(loaded, options)
  const estabilidade = options.rapida ? null : await checkStability(loaded, options)
  return measurePairs(loaded, options, { ...prepared, estabilidade, probe, pares: [] })
}

/** Quick before and after: the CLI times a few calls of each version, without load. */
export const proveQuickly = (
  loaded: LoadedPerformanceMission,
  options: Pick<
    CompareOptions,
    'id' | 'api' | 'original' | 'alterada' | 'progress' | 'restaurarUmaVez'
  > & {
    requisicoes: ProbeFile
  },
): Promise<Comparacao> =>
  compareVersions(loaded, {
    ...options,
    teste: QUICK_TEST,
    pares: DEFAULT_PAIRS,
    estabilidade: 0,
    rapida: true,
  })
