import { existsSync, mkdirSync } from 'node:fs'
import { cpus, platform, release, totalmem } from 'node:os'
import { join } from 'node:path'

import type { Comparacao, Par, Rodada } from '../../contracts/performance.js'
import { read, save } from '../../core/persistence/json.js'
import { digest } from '../../core/shared/hash.js'
import { k6Image } from '../../tools/performance/k6.js'
import { saveDiff, staleBinaryWarnings, versionDiff } from './diff.js'
import { fingerprint } from './fingerprint.js'
import type { LoadedPerformanceMission } from './mission.js'
import { type ProbeResult, probeVersions } from './probe.js'
import { type ProbeFile, requireApiRequest } from './requests.js'
import { checkId, checkPlannedRate, roundDir, runRound, thresholdsMet } from './rounds.js'
import { assertSafeToLoad, K6_IMAGE } from './safety.js'
import { chooseMeasure, stabilityOf, summarizePairs } from './statistics.js'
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
  progress?: (message: string) => void
}

/** Position of each arm per round: A B, B A, A B... */
export const armOrder = (index: number): readonly ['a' | 'b', 'a' | 'b'] =>
  index % 2 === 0 ? ['a', 'b'] : ['b', 'a']

const file = (loaded: LoadedPerformanceMission, id: string) =>
  join(loaded.dir, 'comparacoes', id + '.json')

function checkResume(loaded: LoadedPerformanceMission, id: string, print: string): void {
  const marker = join(loaded.dir, 'rodadas', id + '.impressao.json')
  if (existsSync(marker) && read<{ impressao: string }>(marker).impressao !== print)
    throw new Error(`A comparação "${id}" já tem rodadas de outro teste ou versão. Use outro --id.`)
  mkdirSync(join(loaded.dir, 'rodadas'), { recursive: true })
  save(marker, { impressao: print })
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

async function runPair(
  loaded: LoadedPerformanceMission,
  options: CompareOptions,
  index: number,
): Promise<Par> {
  const names = { a: options.original, b: options.alterada }
  const rounds: Record<string, Rodada> = {}
  for (const arm of armOrder(index)) {
    options.progress?.(`par ${index + 1}/${options.pares}: ${names[arm]}`)
    rounds[arm] = await runRound(loaded, {
      id: `${options.id}-p${index + 1}-${arm === 'a' ? 'original' : 'alterada'}`,
      versao: names[arm],
      teste: options.teste,
    })
  }
  return {
    ordem: index % 2 === 0 ? 'original-alterada' : 'alterada-original',
    original: rounds.a!,
    alterada: rounds.b!,
  }
}

function environment(probe: ProbeResult, options: CompareOptions): Record<string, string> {
  return {
    sistema: `${platform()} ${release()}`,
    processador: `${cpus()[0]?.model ?? 'desconhecido'} (${cpus().length} núcleos)`,
    memoria_gb: String(Math.round(totalmem() / 2 ** 30)),
    k6: k6Image(K6_IMAGE),
    campos_ignorados: options.requisicoes?.ignorar.join(', ') || 'nenhum',
    ...probe.notes,
  }
}

interface State {
  estabilidade: Comparacao['estabilidade']
  probe: ProbeResult
  pares: Par[]
  mudanca: NonNullable<Comparacao['mudanca']>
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
  const { pares, probe, estabilidade, mudanca } = state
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
    ...(probe.counts ? { consultas_totais: totals(probe.counts) } : {}),
    meta_alcancada: targetReached(loaded, pares),
    mudanca,
    ambiente: environment(probe, options),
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
    const pair = await runPair(loaded, options, index)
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

/** Everything that can refuse a comparison without starting a backend. Returns the diff. */
function prepare(loaded: LoadedPerformanceMission, options: CompareOptions) {
  checkId(options.id)
  if (!Number.isInteger(options.pares) || options.pares < 1)
    throw new Error('--pares precisa ser um número inteiro maior que zero')
  if (options.original === options.alterada)
    throw new Error('A versão original e a alterada precisam ser diferentes')
  assertSafeToLoad(loaded, [options.original, options.alterada])
  checkPlannedRate(loaded)
  if (options.requisicoes) requireApiRequest(options.requisicoes, options.api)
  const diff = versionDiff(loaded, options.original, options.alterada)
  checkResume(loaded, options.id, `${fingerprint(loaded, options)}-${digest(diff)}`)
  for (const version of [options.original, options.alterada])
    staleBinaryWarnings(loaded, version).forEach((warning) => options.progress?.(warning))
  return saveDiff(loaded, options.id, diff)
}

async function checkStability(loaded: LoadedPerformanceMission, options: CompareOptions) {
  const check = await stability(loaded, options)
  if (check.result && !check.result.estavel) {
    const detail = join(roundDir(loaded, options.id + '-estabilidade'), 'estabilidade.json')
    mkdirSync(join(detail, '..'), { recursive: true })
    save(detail, { ...check.result, rodadas: [...check.arms.a, ...check.arms.b] })
    throw new Error(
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
  const mudanca = prepare(loaded, options)
  options.progress?.('conferindo respostas e consultas')
  const probe = await probeVersions(loaded, options)
  const estabilidade = await checkStability(loaded, options)
  return measurePairs(loaded, options, { estabilidade, probe, mudanca, pares: [] })
}
