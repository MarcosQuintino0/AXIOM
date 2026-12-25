import type { Comparacao, Par, Rodada, Situacao } from '../../../contracts/performance.js'
import { gainPercent, median } from '../shared/statistics.js'
import { chooseMeasure, pairGain, stabilityLimit, summarizePairs } from './statistics.js'

export const MIN_GAIN_PERCENT = 10
/** Below this the tail alone could move by luck, so the typical time must improve too. */
const CLEAR_GAIN_PERCENT = 20
const MIN_GAIN_MS = 50
/** Database time saved in each call: at least half of it, and enough to stand out from noise. */
const MIN_DATABASE_CUT_PERCENT = 50
const MIN_DATABASE_CUT_MS = 5
const MIN_PAIRS = 5
const MIN_CHECKS_PERCENT = 99
/** Noise of the original against itself raises the required gain by this factor. */
const NOISE_FACTOR = 2

export interface QueryCounts {
  /** Total queries per request, one entry for each distinct request diagnosed. */
  original: readonly number[]
  alterada: readonly number[]
}

export interface VerdictInput {
  pares: readonly Par[]
  resumo: Comparacao['resumo']
  estabilidade: Comparacao['estabilidade']
  equivalencia: Comparacao['equivalencia']
  consultas: QueryCounts | null
  /** Queries of the heaviest first call, before any cache is filled. */
  primeira?: Comparacao['consultas_na_primeira_chamada']
  tempoNoBanco?: Comparacao['tempo_no_banco']
  /** HTTP method of the API under test. A write is never proven by timing and responses. */
  metodo?: string
  erroMaximoPercentual: number
  /** Latency target that the original missed and the change meets, when targets exist. */
  metaAlcancada?: boolean
  /** Extra requests per second sustained within the target, when capacity was measured. */
  capacidadeGanhoPercentual?: number
}

export type Verdict = Comparacao['veredito']

/** 10%, or twice the noise of the original version when the machine oscillates more. */
export const requiredGain = (stability: Comparacao['estabilidade']): number =>
  Math.max(MIN_GAIN_PERCENT, (stability?.diferenca_percentual ?? 0) * NOISE_FACTOR)

const format = (value: number) => value.toFixed(1).replace('.', ',')

/** Growth with the data is gone when the original varies between requests and the change does not. */
function growthEliminated(counts: QueryCounts): boolean {
  const spread = (values: readonly number[]) => Math.max(...values) - Math.min(...values)
  return counts.original.length > 1 && spread(counts.original) >= 2 && spread(counts.alterada) <= 1
}

/** An index reads fewer rows with the same number of queries, so only its database time shows it. */
function databaseRelief(input: VerdictInput): string[] {
  if (!input.tempoNoBanco) return []
  const { requisicao, original_ms: before, alterada_ms: after } = input.tempoNoBanco
  if (before - after < MIN_DATABASE_CUT_MS) return []
  if (gainPercent(before, after) < MIN_DATABASE_CUT_PERCENT) return []
  return [
    `o banco trabalha menos em cada chamada (${format(before)} ms para ${format(after)} ms em ${requisicao})`,
  ]
}

function relevance(input: VerdictInput): string[] {
  const found: string[] = []
  const { consultas, resumo } = input
  if (resumo.ganho_ms >= MIN_GAIN_MS)
    found.push(`economiza ${format(resumo.ganho_ms)} ms por chamada (mínimo ${MIN_GAIN_MS} ms)`)
  if (consultas?.original.length) {
    const before = Math.max(...consultas.original)
    const after = Math.max(...consultas.alterada)
    if (after < before && growthEliminated(consultas))
      found.push(
        `faz menos consultas por chamada (${format(before)} para ${format(after)}) e elas não crescem mais com os dados`,
      )
  }
  found.push(...databaseRelief(input))
  if (input.metaAlcancada) found.push('passa a cumprir uma meta que antes falhava')
  if ((input.capacidadeGanhoPercentual ?? 0) >= MIN_GAIN_PERCENT)
    found.push(`suporta pelo menos ${MIN_GAIN_PERCENT}% mais requisições dentro da meta`)
  return found
}

const healthy = (round: Rodada, limit: number) =>
  round.erros_percentual <= limit &&
  round.conferencias_percentual !== null &&
  round.conferencias_percentual >= MIN_CHECKS_PERCENT

/** Problems of the change itself: they discard it whatever the timing says. */
function behaviorProblems(input: VerdictInput): string[] {
  const reasons: string[] = []
  const { equivalencia, pares, erroMaximoPercentual: limit } = input
  const changed = equivalencia ? equivalencia.comparadas - equivalencia.iguais : 0
  if (equivalencia && (changed > 0 || equivalencia.diferencas.length))
    reasons.push(
      `as respostas mudaram em ${Math.max(changed, 1)} de ${equivalencia.comparadas} chamadas comparadas`,
    )
  const originalOk = pares.every((pair) => healthy(pair.original, limit))
  if (originalOk && !pares.every((pair) => healthy(pair.alterada, limit)))
    reasons.push('a versão alterada teve erros ou conferências falhando')
  return reasons
}

/** Problems of the measurement: without solving them nothing can be concluded. */
function measurementProblems(input: VerdictInput): string[] {
  const reasons: string[] = []
  const { estabilidade, pares, erroMaximoPercentual: limit } = input
  if (!estabilidade) reasons.push('não foi feito o teste de estabilidade do ambiente')
  else if (!estabilidade.estavel)
    reasons.push(
      `ambiente instável: a mesma versão variou ${format(estabilidade.diferenca_percentual)}% (limite ${estabilidade.limite_percentual}%)`,
    )
  if (pares.some((pair) => pair.original.descartadas + pair.alterada.descartadas > 0))
    reasons.push('houve requisições descartadas: a carga planejada não foi entregue')
  if (!pares.every((pair) => healthy(pair.original, limit)))
    reasons.push('a versão original teve erros ou conferências falhando')
  return reasons
}

const inconclusive = (reason: string): Verdict => ({
  situacao: 'inconclusivo',
  motivos: [reason],
})

/** The gain must hold both between the medians shown and in the median of the pairs. */
function gains(input: VerdictInput) {
  const rounds = input.pares.flatMap((pair) => [pair.original, pair.alterada])
  const medians = input.resumo.ganho_percentual
  const paired = pairGain(input.pares, chooseMeasure(rounds))
  // One gain for the reader: the pairs are only mentioned when they are what holds the change back.
  const text = paired < medians ? `${format(paired)}% na mediana dos pares` : `${format(medians)}%`
  return { lowest: Math.min(medians, paired), shown: `${format(medians)}%`, text }
}

/** Gain of the typical (median) time, which oscillates far less than p99. */
function typicalGain(pares: readonly Par[]): number {
  const middle = (arm: 'original' | 'alterada') => median(pares.map((pair) => pair[arm].mediana_ms))
  return gainPercent(middle('original'), middle('alterada'))
}

/** Least part of the gain that the first call of each round must also show. */
const FIRST_CALL_SHARE = 0.5
const CACHE_ADVICE = 'pode ser um cache. Use o teste de carga com chamadas variadas'

/**
 * A quick proof repeats the same call, so a cache added by the change looks like a gain that a
 * person who opens the page once never sees. The first call after starting tells them apart.
 */
function onlyRepeated({ pares, consultas, primeira }: VerdictInput): string | undefined {
  const rounds = pares.flatMap((pair) => [pair.original, pair.alterada])
  if (chooseMeasure(rounds) !== 'mediana') return undefined
  if (rounds.some((round) => round.primeira_ms === undefined))
    return 'o tempo da primeira chamada não foi gravado'
  // The count does not oscillate like the first call, whose time includes the start of the backend.
  if (primeira && consultas?.original.length) {
    const fewer = Math.max(...consultas.alterada) < Math.max(...consultas.original)
    if (fewer && primeira.alterada >= primeira.original)
      return `a primeira chamada faz as mesmas consultas (${primeira.original} e ${primeira.alterada}), só a repetição faz menos: ${CACHE_ADVICE}`
  }
  const saved = (time: (round: Rodada) => number) =>
    median(pares.map((pair) => time(pair.original))) -
    median(pares.map((pair) => time(pair.alterada)))
  const first = saved((round) => round.primeira_ms!)
  if (first >= saved((round) => round.mediana_ms) * FIRST_CALL_SHARE) return undefined
  return `o ganho não apareceu na primeira chamada (diferença de ${format(first)} ms), só ao repetir a mesma: ${CACHE_ADVICE}`
}

/** Reasons why a repeated and relevant gain still does not prove the change. */
function missingProof(input: VerdictInput, gain: ReturnType<typeof gains>): string | undefined {
  const { pares, equivalencia, metodo = 'GET' } = input
  if (pares.length < MIN_PAIRS) return `foram feitos ${pares.length} pares; o mínimo é ${MIN_PAIRS}`
  const required = requiredGain(input.estabilidade)
  if (gain.lowest < required)
    return `ganho de ${gain.text}, mas a oscilação deste ambiente exige pelo menos ${format(required)}%`
  const typical = typicalGain(pares)
  if (gain.lowest < CLEAR_GAIN_PERCENT && typical < MIN_GAIN_PERCENT)
    return `ganho de ${gain.text} só nas chamadas mais lentas: o tempo típico mudou ${format(typical)}%, e um ganho pequeno precisa aparecer também nele`
  if (metodo.toUpperCase() !== 'GET')
    return 'a API grava dados e o efeito da escrita no banco não foi comparado'
  if (!equivalencia || equivalencia.comparadas === 0)
    return 'as respostas das duas versões não foram comparadas'
  if (!equivalencia.da_api)
    return 'nenhuma resposta com sucesso da API medida foi comparada entre as versões'
  return onlyRepeated(input)
}

function judgeSpeed(input: VerdictInput): Verdict {
  const { resumo, pares, equivalencia } = input
  const gain = gains(input)
  if (gain.lowest <= 0)
    return { situacao: 'descartado', motivos: [`não melhorou: ganho de ${gain.text}`] }
  if (resumo.pares_favoraveis < pares.length)
    return inconclusive(
      `o resultado oscilou: só ${resumo.pares_favoraveis} de ${pares.length} pares favoreceram a mudança`,
    )
  const relevant = relevance(input)
  const enough = gain.lowest >= MIN_GAIN_PERCENT
  if (!enough || !relevant.length)
    return {
      situacao: 'promissor',
      motivos: [
        enough
          ? `ganho de ${gain.shown}, mas pouco perceptível na prática`
          : `ganho de ${gain.text}, abaixo do mínimo de ${MIN_GAIN_PERCENT}%`,
      ],
    }
  const missing = missingProof(input, gain)
  if (missing) return inconclusive(missing)
  return {
    situacao: 'comprovado',
    motivos: [
      `ganho de ${gain.shown}, com os ${pares.length} pares a favor`,
      `respostas iguais nas ${equivalencia!.comparadas} chamadas comparadas, ${equivalencia!.da_api} da API medida`,
      ...relevant,
    ],
  }
}

/** Criteria of the plan, applied in order: behaviour, measurement quality, then speed. */
export function judge(input: VerdictInput): Verdict {
  const verdict = (situacao: Situacao, motivos: string[]) => ({ situacao, motivos })
  const behavior = behaviorProblems(input)
  if (behavior.length) return verdict('descartado', behavior)
  const measurement = measurementProblems(input)
  if (!input.pares.length) return verdict('inconclusivo', ['nenhum par foi medido', ...measurement])
  return measurement.length ? verdict('inconclusivo', measurement) : judgeSpeed(input)
}

/** The stored flag is only believed while the stored difference is within the limit. */
const storedStability = (stability: Comparacao['estabilidade'], limit: number) =>
  stability && {
    ...stability,
    estavel: stability.estavel && stability.diferenca_percentual <= limit,
  }

/**
 * Rebuild the verdict using only what the comparison file records. The summary is recomputed from
 * the rounds, so an edited summary or verdict does not survive. `metaAlcancada` defaults to the
 * recorded `meta_alcancada`.
 */
export function verdictOf(
  comparacao: Comparacao,
  options: { erroMaximoPercentual: number; metaAlcancada?: boolean },
): Verdict {
  const { pares, equivalencia, consultas_totais: counts } = comparacao
  const measure = chooseMeasure(pares.flatMap((pair) => [pair.original, pair.alterada]))
  return judge({
    pares,
    resumo: pares.length ? summarizePairs(pares, measure) : comparacao.resumo,
    estabilidade: storedStability(comparacao.estabilidade, stabilityLimit(measure)),
    equivalencia,
    consultas: counts ?? null,
    primeira: comparacao.consultas_na_primeira_chamada,
    tempoNoBanco: comparacao.tempo_no_banco,
    metodo: comparacao.leitura_conferida ? 'GET' : (comparacao.api.trim().split(/\s+/)[0] ?? ''),
    erroMaximoPercentual: options.erroMaximoPercentual,
    metaAlcancada: options.metaAlcancada ?? comparacao.meta_alcancada ?? false,
  })
}
