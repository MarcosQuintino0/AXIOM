import type { Comparacao, Par, Rodada, Situacao } from '../../contracts/performance.js'

export const MIN_GAIN_PERCENT = 20
export const MIN_GAIN_MS = 50
export const MIN_PAIRS = 5
export const MIN_CHECKS_PERCENT = 99
/** Noise of the original against itself raises the required gain by this factor. */
export const NOISE_FACTOR = 2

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
  erroMaximoPercentual: number
  /** Latency target that the original missed and the change meets, when targets exist. */
  metaAlcancada?: boolean
  /** Extra requests per second sustained within the target, when capacity was measured. */
  capacidadeGanhoPercentual?: number
}

export type Verdict = Comparacao['veredito']

/** 20%, or twice the noise of the original version when the machine oscillates more. */
export const requiredGain = (stability: Comparacao['estabilidade']): number =>
  Math.max(MIN_GAIN_PERCENT, (stability?.diferenca_percentual ?? 0) * NOISE_FACTOR)

const format = (value: number) => value.toFixed(1).replace('.', ',')

/** Growth with the data is gone when the original varies between requests and the change does not. */
export function growthEliminated(counts: QueryCounts): boolean {
  const spread = (values: readonly number[]) => Math.max(...values) - Math.min(...values)
  return counts.original.length > 1 && spread(counts.original) >= 2 && spread(counts.alterada) <= 1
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
  if (input.metaAlcancada) found.push('passa a cumprir uma meta que antes falhava')
  if ((input.capacidadeGanhoPercentual ?? 0) >= MIN_GAIN_PERCENT)
    found.push('suporta pelo menos 20% mais requisições dentro da meta')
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
  if (equivalencia && equivalencia.iguais < equivalencia.comparadas)
    reasons.push(
      `as respostas mudaram em ${equivalencia.comparadas - equivalencia.iguais} de ${equivalencia.comparadas} chamadas comparadas`,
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

function judgeSpeed(input: VerdictInput): Verdict {
  const { resumo, pares, equivalencia } = input
  const gain = format(resumo.ganho_percentual)
  const inconclusive = (reason: string): Verdict => ({
    situacao: 'inconclusivo',
    motivos: [reason],
  })
  if (resumo.ganho_percentual <= 0)
    return { situacao: 'descartado', motivos: [`não melhorou: ganho mediano de ${gain}%`] }
  if (resumo.pares_favoraveis < pares.length)
    return inconclusive(
      `o resultado oscilou: só ${resumo.pares_favoraveis} de ${pares.length} pares favoreceram a mudança`,
    )
  const relevant = relevance(input)
  const enough = resumo.ganho_percentual >= MIN_GAIN_PERCENT
  if (!enough || !relevant.length)
    return {
      situacao: 'promissor',
      motivos: [
        enough
          ? `ganho de ${gain}%, mas pouco perceptível na prática`
          : `ganho de ${gain}%, abaixo do mínimo de ${MIN_GAIN_PERCENT}%`,
      ],
    }
  if (pares.length < MIN_PAIRS)
    return inconclusive(`foram feitos ${pares.length} pares; o mínimo é ${MIN_PAIRS}`)
  const required = requiredGain(input.estabilidade)
  if (resumo.ganho_percentual < required)
    return inconclusive(
      `ganho de ${gain}%, mas a oscilação deste ambiente exige pelo menos ${format(required)}%`,
    )
  if (!equivalencia || equivalencia.comparadas === 0)
    return inconclusive('as respostas das duas versões não foram comparadas')
  return {
    situacao: 'comprovado',
    motivos: [
      `ganho mediano de ${gain}% nos ${pares.length} pares, todos a favor`,
      `respostas iguais nas ${equivalencia.comparadas} chamadas comparadas`,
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
