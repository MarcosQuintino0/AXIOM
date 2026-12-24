import type {
  ComparacaoDeTela,
  MedidaQueDecide,
  ParDeTela,
} from '../../../../contracts/screen-compare.js'
import type { TipoDeVisita } from '../../../../contracts/screen-measure.js'
import { DECIDING, KINDS, type MeasureKey, MEASURES } from './measures.js'

/**
 * The checkpoint of the early stop, fixed before any pair is looked at: after 3 pairs, a large and
 * clear gain ends the run. Calibrated on recorded rounds, where two rounds of the same version
 * never differed by more than 24% in the time until the data.
 */
export const EARLY_PAIRS = 3
/** Gain that every one of those pairs must reach. */
export const EARLY_GAIN_PERCENT = 30
/** The noise of the original raises that gain by this factor, twice the one of the full proof. */
const EARLY_NOISE_FACTOR = 4
/** Pairs worse in one measure that send the run on to every planned pair. */
const WARNING_PAIRS = 2

export interface EarlyInput {
  pares: readonly ParDeTela[]
  estabilidade: ComparacaoDeTela['estabilidade']
  medida: MedidaQueDecide
  visita: TipoDeVisita
}

const valueOf = (pair: ParDeTela, kind: TipoDeVisita, key: MeasureKey) => ({
  before: MEASURES[key]!.value(pair.original.medidas[kind]),
  after: MEASURES[key]!.value(pair.alterada.medidas[kind]),
})

function largeGain(input: EarlyInput): boolean {
  const { key, minimum } = DECIDING[input.medida]
  const needed = Math.max(
    EARLY_GAIN_PERCENT,
    input.estabilidade.diferenca_percentual * EARLY_NOISE_FACTOR,
  )
  return input.pares.every((pair) => {
    const { before, after } = valueOf(pair, input.visita, key)
    if (before === null || after === null || before <= 0) return false
    return before - after >= minimum && ((before - after) / before) * 100 >= needed
  })
}

/**
 * Any other measure worse, by any amount, in two pairs. A regression the 5-pair rule refuses is
 * worse in at least 4 of 5 pairs, so also in 2 of the first 3: stopping early can never hide it.
 */
function warningSign({ pares, medida, visita }: EarlyInput): boolean {
  const worseIn = (kind: TipoDeVisita, key: MeasureKey) =>
    pares.filter((pair) => {
      const { before, after } = valueOf(pair, kind, key)
      return before !== null && after !== null && after > before
    }).length
  return KINDS.some((kind) =>
    (Object.keys(MEASURES) as MeasureKey[]).some(
      (key) =>
        !(kind === visita && key === DECIDING[medida].key) && worseIn(kind, key) >= WARNING_PAIRS,
    ),
  )
}

/** True when exactly the first 3 pairs are enough. It reads only those, so a resumed run agrees. */
export function settledEarly(input: EarlyInput): boolean {
  return (
    input.pares.length === EARLY_PAIRS &&
    input.estabilidade.estavel &&
    largeGain(input) &&
    !warningSign(input)
  )
}
