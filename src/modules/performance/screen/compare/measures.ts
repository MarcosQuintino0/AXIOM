import type {
  LinhaDeMedida,
  MedidaQueDecide,
  RodadaDeTela,
} from '../../../../contracts/screen-compare.js'
import type { MedidasDeVisita, TipoDeVisita } from '../../../../contracts/screen-measure.js'
import { gainPercent, median, round2 } from '../../shared/statistics.js'

export type MeasureKey = keyof MedidasDeVisita | 'bytes_total' | 'bytes_script'

interface Definition {
  /** How a person calls it. */
  label: string
  unit: 'ms' | '' | 'KB'
  /** Smallest change for the worse that matters, in the unit of the measure. */
  floor: number
  /** Same, as a share of the original, when bigger than `floor`. */
  floorShare?: number
  value: (medidas: MedidasDeVisita) => number | null
}

export const MEASURES: Readonly<Partial<Record<MeasureKey, Definition>>> = {
  dados_prontos_ms: {
    label: 'dados prontos',
    unit: 'ms',
    floor: 100,
    value: (m) => m.dados_prontos_ms,
  },
  conteudo_principal_ms: {
    label: 'conteúdo principal',
    unit: 'ms',
    floor: 100,
    value: (m) => m.conteudo_principal_ms,
  },
  primeira_pintura_ms: {
    label: 'primeira pintura',
    unit: 'ms',
    floor: 100,
    value: (m) => m.primeira_pintura_ms,
  },
  tela_travada_ms: {
    label: 'tela travada',
    unit: 'ms',
    floor: 100,
    value: (m) => m.tela_travada_ms,
  },
  tela_pulando: { label: 'tela pulando', unit: '', floor: 0.02, value: (m) => m.tela_pulando },
  bytes_total: {
    label: 'bytes baixados',
    unit: 'KB',
    floor: 20_480,
    floorShare: 0.05,
    value: (m) => m.bytes.total,
  },
  bytes_script: {
    label: 'bytes de script',
    unit: 'KB',
    floor: 20_480,
    floorShare: 0.05,
    value: (m) => m.bytes.script,
  },
  requisicoes: { label: 'pedidos à rede', unit: '', floor: 3, value: (m) => m.requisicoes },
}

// type rationale: MEASURES is a literal of this file, so its keys are exactly MeasureKey.
export const MEASURE_KEYS = Object.keys(MEASURES) as MeasureKey[]

/** Smallest change for the worse that matters, given the value of the original. */
export const floorOf = (key: MeasureKey, original: number) =>
  Math.max(MEASURES[key]!.floor, original * (MEASURES[key]!.floorShare ?? 0))

/** The measure that can decide, with the smallest absolute gain that counts. */
export const DECIDING: Readonly<Record<MedidaQueDecide, { key: MeasureKey; minimum: number }>> = {
  'dados-prontos': { key: 'dados_prontos_ms', minimum: 100 },
  'conteudo-principal': { key: 'conteudo_principal_ms', minimum: 100 },
  'tela-travada': { key: 'tela_travada_ms', minimum: 100 },
  'tela-pulando': { key: 'tela_pulando', minimum: 0.05 },
}

export const KINDS: readonly TipoDeVisita[] = ['primeira', 'retorno']

/** Values of one measure across rounds, without the ones the browser did not report. */
export function valuesOf(
  rounds: readonly RodadaDeTela[],
  kind: TipoDeVisita,
  key: MeasureKey,
): number[] {
  return rounds
    .map((round) => MEASURES[key]!.value(round.medidas[kind]))
    .filter((value): value is number => value !== null)
}

const middle = (values: readonly number[]) => (values.length ? round3(median(values)) : null)
const round3 = (value: number) => Math.round(value * 1000) / 1000

/** The two arms of the original measured before the pairs. */
export interface Arms {
  a: RodadaDeTela[]
  b: RodadaDeTela[]
}

/**
 * How much the original differs from itself: between the two arms of the stability check, or the
 * typical spread of all its rounds (twice the median distance to the median), the larger one.
 */
export function oscillation(
  arms: Arms,
  originals: readonly RodadaDeTela[],
  kind: TipoDeVisita,
  key: MeasureKey,
): number | null {
  const all = valuesOf(originals, kind, key)
  if (!all.length) return null
  const center = median(all)
  const spread = 2 * median(all.map((value) => Math.abs(value - center)))
  const [a, b] = [middle(valuesOf(arms.a, kind, key)), middle(valuesOf(arms.b, kind, key))]
  return round3(Math.max(spread, a === null || b === null ? 0 : Math.abs(a - b)))
}

/** Share of pairs that must move the same way for a change of a measure to be told. */
const CONFIRMING_SHARE = 0.8
const CONFIRMING_PAIRS = 3

/**
 * True when the change between the medians passes the noise of the original and most pairs, side
 * by side, move the same way. A measure that flips between two values does not pass.
 */
function confirmed(
  sides: Sides,
  kind: TipoDeVisita,
  key: MeasureKey,
  change: { delta: number; noise: number },
): boolean {
  const count = Math.min(sides.original.length, sides.alterada.length)
  if (count < CONFIRMING_PAIRS || Math.abs(change.delta) <= change.noise) return false
  const value = (round: RodadaDeTela) => MEASURES[key]!.value(round.medidas[kind])
  const same = sides.original.slice(0, count).filter((round, index) => {
    const before = value(round)
    const after = value(sides.alterada[index]!)
    return (
      before !== null && after !== null && Math.sign(after - before) === Math.sign(change.delta)
    )
  })
  return same.length >= Math.ceil(count * CONFIRMING_SHARE)
}

export interface Sides {
  arms: Arms
  original: readonly RodadaDeTela[]
  alterada: readonly RodadaDeTela[]
}

/** One line per measure and visit kind: original, altered, gain and noise of the original. */
export function measureLines(
  sides: Sides,
  kind: TipoDeVisita,
): Partial<Record<MeasureKey, LinhaDeMedida>> {
  const originals = [...sides.arms.a, ...sides.arms.b, ...sides.original]
  return Object.fromEntries(
    MEASURE_KEYS.map((key) => {
      const original = middle(valuesOf(sides.original, kind, key))
      const alterada = middle(valuesOf(sides.alterada, kind, key))
      const comparable = original !== null && alterada !== null && original > 0
      const oscilacao = oscillation(sides.arms, originals, kind, key)
      const delta = original === null || alterada === null ? 0 : round3(alterada - original)
      return [
        key,
        {
          original,
          alterada,
          ganho_percentual: comparable ? round2(gainPercent(original, alterada)) : null,
          oscilacao,
          confirmada: confirmed(sides, kind, key, { delta, noise: oscilacao ?? 0 }),
        },
      ]
    }),
  )
}
