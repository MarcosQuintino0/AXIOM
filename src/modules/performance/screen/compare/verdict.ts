import type {
  ComparacaoDeTela,
  LinhaDeMedida,
  MedidaQueDecide,
  ParDeTela,
} from '../../../../contracts/screen-compare.js'
import type { TipoDeVisita } from '../../../../contracts/screen-measure.js'
import { gainPercent, median, round2 } from '../../shared/statistics.js'
import { settledEarly } from './early-stop.js'
import { newFailures } from './failures.js'
import {
  type Arms,
  DECIDING,
  floorOf,
  KINDS,
  type MeasureKey,
  MEASURES,
  valuesOf,
} from './measures.js'

export const MIN_GAIN_PERCENT = 10
export const MIN_PAIRS = 5
/** Above this difference between two arms of the same version nothing useful can be proven. */
const STABILITY_LIMIT_PERCENT = 25
/** Noise of the original against itself raises the required gain by this factor. */
const NOISE_FACTOR = 2

type Stability = ComparacaoDeTela['estabilidade']
type Verdict = ComparacaoDeTela['veredito']
type Lines = ComparacaoDeTela['medidas']

export interface Deciding {
  medida: MedidaQueDecide
  visita: TipoDeVisita
}

const format = (value: number) => value.toLocaleString('pt-BR', { maximumFractionDigits: 3 })
const percent = (value: number) => value.toLocaleString('pt-BR', { maximumFractionDigits: 1 })

/** A value with its unit, bytes in KB. */
export function shown(key: MeasureKey, value: number): string {
  const { unit } = MEASURES[key]!
  if (unit === 'KB') return `${format(Math.round(value / 1024))} KB`
  return unit ? `${format(value)} ${unit}` : format(value)
}

/**
 * Original against itself in the deciding measure. A difference smaller than half of the smallest
 * gain that counts is not instability, however large it is in percent.
 */
export function stabilityOf(arms: Arms, { medida, visita }: Deciding): Stability {
  const { key, minimum } = DECIDING[medida]
  const [a, b] = [arms.a, arms.b].map((arm) => valuesOf(arm, visita, key))
  if (!a!.length || !b!.length)
    return { diferenca_percentual: 0, limite_percentual: STABILITY_LIMIT_PERCENT, estavel: false }
  const [first, second] = [median(a!), median(b!)]
  const small = Math.abs(first - second) <= minimum / 2
  const difference = first > 0 ? round2(Math.abs(gainPercent(first, second))) : small ? 0 : 100
  return {
    diferenca_percentual: difference,
    limite_percentual: STABILITY_LIMIT_PERCENT,
    estavel: small || difference <= STABILITY_LIMIT_PERCENT,
  }
}

/** Rounds of one arm too far apart, which the median of only two of them hides. */
function scattered(values: readonly number[], minimum: number): boolean {
  const spread = Math.max(...values) - Math.min(...values)
  return spread > minimum / 2 && spread * 100 > median(values) * STABILITY_LIMIT_PERCENT
}

/**
 * True when the first `planned` rounds of each arm ask for one more: the arms disagree, or the
 * rounds inside one of them do. It only looks at those rounds, so a resumed run decides the same.
 */
export function needsExtraRound(arms: Arms, deciding: Deciding, planned: number): boolean {
  const first = { a: arms.a.slice(0, planned), b: arms.b.slice(0, planned) }
  if (!stabilityOf(first, deciding).estavel) return true
  const { key, minimum } = DECIDING[deciding.medida]
  return [first.a, first.b].some((arm) => scattered(valuesOf(arm, deciding.visita, key), minimum))
}

/** Smallest gain, in percent, that the noise of the machine allows to be called proven. */
const requiredGain = (stability: Stability): number =>
  Math.max(MIN_GAIN_PERCENT, stability.diferenca_percentual * NOISE_FACTOR)

const EMPTY_SUMMARY = {
  original: 0,
  alterada: 0,
  ganho_percentual: 0,
  ganho: 0,
  pares_favoraveis: 0,
}

/** Value of the deciding measure in both rounds of each pair; null when one of them lacks it. */
function pairValues(pairs: readonly ParDeTela[], { medida, visita }: Deciding) {
  const { key } = DECIDING[medida]
  const values = pairs.map((pair) => ({
    before: MEASURES[key]!.value(pair.original.medidas[visita]),
    after: MEASURES[key]!.value(pair.alterada.medidas[visita]),
  }))
  const complete = values.filter(
    (item): item is { before: number; after: number } =>
      item.before !== null && item.after !== null,
  )
  return complete.length === values.length ? complete : null
}

/** Medians per version of the deciding measure and how many pairs favour the change. */
export function summarizeScreenPairs(
  pairs: readonly ParDeTela[],
  deciding: Deciding,
): ComparacaoDeTela['resumo'] {
  const values = pairValues(pairs, deciding)
  if (!values?.length) return EMPTY_SUMMARY
  const original = median(values.map((item) => item.before))
  const changed = median(values.map((item) => item.after))
  return {
    original,
    alterada: changed,
    ganho_percentual: original > 0 ? round2(gainPercent(original, changed)) : 0,
    ganho: Math.round((original - changed) * 1000) / 1000,
    pares_favoraveis: values.filter((item) => item.after < item.before).length,
  }
}

/** Share of pairs that must show a regression; a median alone moves by luck too often. */
const CONSISTENT_SHARE = 0.8

/** True when most pairs, side by side, also show the altered version worse. */
function consistent(pairs: readonly ParDeTela[], kind: TipoDeVisita, key: MeasureKey): boolean {
  const worse = pairs.filter((pair) => {
    const before = MEASURES[key]!.value(pair.original.medidas[kind])
    const after = MEASURES[key]!.value(pair.alterada.medidas[kind])
    return before !== null && after !== null && after > before
  })
  return worse.length >= Math.ceil(pairs.length * CONSISTENT_SHARE)
}

function worseLine(key: MeasureKey, line: LinhaDeMedida): boolean {
  if (line.original === null || line.alterada === null) return false
  const change = line.alterada - line.original
  return change > Math.max(line.oscilacao ?? 0, floorOf(key, line.original))
}

/** Every measure of either visit kind that got worse beyond its own noise, pair after pair. */
export function regressions(input: Pick<VerdictInput, 'medidas' | 'pares' | 'medida' | 'visita'>) {
  const chosen = DECIDING[input.medida].key
  return KINDS.flatMap((kind) =>
    // type rationale: measureLines builds these lines with MeasureKey as the only keys.
    (Object.entries(input.medidas[kind]) as [MeasureKey, LinhaDeMedida][])
      .filter(([key, line]) => !(kind === input.visita && key === chosen) && worseLine(key, line))
      .filter(([key]) => consistent(input.pares, kind, key))
      .map(
        ([key, line]) =>
          `piorou em ${kind === 'primeira' ? 'primeira visita' : 'retorno'}: ${MEASURES[key]!.label} de ${shown(key, line.original!)} para ${shown(key, line.alterada!)}`,
      ),
  )
}

export interface VerdictInput extends Deciding {
  pares: readonly ParDeTela[]
  estabilidade: Stability
  medidas: Lines
  comportamento: ComparacaoDeTela['comportamento']
}

const verdict = (situacao: Verdict['situacao'], ...motivos: string[]): Verdict => ({
  situacao,
  motivos,
})

/** A reading that cannot be trusted neither proves nor discards anything. */
function unreadableBehaviour(comportamento: VerdictInput['comportamento']): Verdict | undefined {
  if (!comportamento || comportamento.leitura_confiavel) return undefined
  return verdict(
    'inconclusivo',
    ...comportamento.problemas
      .slice(0, 4)
      .map((problem) => `a leitura do comportamento não é confiável: ${problem}`),
  )
}

/** What the user would see differently discards the change, whatever the numbers say. */
function behaviourRefusal(comportamento: VerdictInput['comportamento']): Verdict | undefined {
  const found = comportamento?.reprovam ?? []
  if (!found.length) return undefined
  const [first] = found
  return verdict(
    'descartado',
    `o comportamento mudou em ${found.length} ponto(s), como ${first!.tipo} em "${first!.situacao}" (${first!.janela}): ${first!.alterada}`,
  )
}

/** Why the numbers cannot decide anything, if they cannot. */
function measurementRefusal(input: VerdictInput): Verdict | undefined {
  const { pares, estabilidade, medida } = input
  if (!estabilidade.estavel)
    return verdict(
      'inconclusivo',
      `ambiente instável: a versão original variou ${percent(estabilidade.diferenca_percentual)}% contra ela mesma (limite ${estabilidade.limite_percentual}%); feche outros programas e use outro --id`,
    )
  if (!pares.length) return verdict('inconclusivo', 'nenhum par foi medido')
  const failed = newFailures(pares)
  if (failed.length)
    return verdict(
      'inconclusivo',
      `na versão alterada, chamada de dados respondeu com erro ou caiu em mais visitas do que na original: ${failed.slice(0, 4).join(', ')}. Tela sem parte dos dados fica pronta antes, então o ganho não vale`,
    )
  const values = pairValues(pares, input)
  if (!values || median(values.map((item) => item.before)) <= 0)
    return verdict(
      'inconclusivo',
      `não dá para decidir por ${medida}: na versão original ela é zero ou não foi medida`,
    )
  return undefined
}

/** One pair against the change, with a new failure or without the number rules out "comprovado". */
export function cannotProve(pares: readonly ParDeTela[], deciding: Deciding): boolean {
  if (!pares.length) return false
  if (newFailures(pares).length) return true
  const values = pairValues(pares, deciding)
  return !values || values.some((item) => item.after >= item.before)
}

/** A run stopped early has too few pairs to say the change is worse, only that it is not proven. */
function stoppedEarly(input: VerdictInput): Verdict | undefined {
  if (input.pares.length >= MIN_PAIRS || !cannotProve(input.pares, input)) return undefined
  return verdict(
    'inconclusivo',
    `parou no par ${input.pares.length}: a versão alterada não foi melhor nele, então não há como comprovar`,
  )
}

/** The gain must hold both between the medians shown and in the median of the pairs. */
function lowestGain(pares: readonly ParDeTela[], deciding: Deciding) {
  const values = pairValues(pares, deciding)!
  const paired = median(
    values.map((item) => (item.before > 0 ? gainPercent(item.before, item.after) : 0)),
  )
  return Math.min(summarizeScreenPairs(pares, deciding).ganho_percentual, round2(paired))
}

/** Why a repeated gain is still not proof. */
function missingProof(comportamento: VerdictInput['comportamento']): string | undefined {
  if (!comportamento) return 'o comportamento das duas versões não foi comparado'
  if (!comportamento.roteiro_completo)
    return 'o roteiro não tem "conferir" e "estados": não há prova de que o resto da tela funciona'
  return undefined
}

function judgeSpeed(input: VerdictInput): Verdict {
  const { pares, medida } = input
  const summary = summarizeScreenPairs(pares, input)
  const { key, minimum } = DECIDING[medida]
  const gain = lowestGain(pares, input)
  const change = `${MEASURES[key]!.label} de ${shown(key, summary.original)} para ${shown(key, summary.alterada)}`
  if (gain <= 0) return verdict('descartado', `não melhorou: ${change}`)
  if (summary.pares_favoraveis < pares.length)
    return verdict(
      'inconclusivo',
      `o resultado oscilou: só ${summary.pares_favoraveis} de ${pares.length} pares favoreceram a mudança`,
    )
  const early = pares.length < MIN_PAIRS && settledEarly(input)
  if (pares.length < MIN_PAIRS && !early)
    return verdict('inconclusivo', `foram ${pares.length} pares; o mínimo é ${MIN_PAIRS}`)
  const required = requiredGain(input.estabilidade)
  if (gain < required || summary.ganho < minimum)
    return verdict(
      'promissor',
      `ganho pequeno: ${change} (${percent(gain)}%); exige ${percent(required)}% e ${shown(key, minimum)}`,
    )
  const missing = missingProof(input.comportamento)
  if (missing) return verdict('promissor', `${change}, mas ${missing}`)
  return verdict(
    'comprovado',
    `${change} (ganho ${percent(summary.ganho_percentual)}%), com os ${pares.length} pares a favor`,
    'nenhuma outra medida piorou além da oscilação e o comportamento é o mesmo',
    ...(early
      ? [`parou em ${pares.length} pares: ganho grande e claro, sem sinal de piora em outra medida`]
      : []),
  )
}

/** Criteria in order: behaviour, measurement quality, regressions, then speed. */
export function judgeScreen(input: VerdictInput): Verdict {
  const refused =
    unreadableBehaviour(input.comportamento) ??
    behaviourRefusal(input.comportamento) ??
    measurementRefusal(input)
  if (refused) return refused
  const early = stoppedEarly(input)
  if (early) return early
  const worse = regressions(input)
  if (worse.length) return verdict('descartado', ...worse.slice(0, 4))
  return judgeSpeed(input)
}
