import type { RodadaDeTela } from '../../../contracts/screen-compare.js'
import type { BlocoConjunto, Braco, LinhaConjunta } from '../../../contracts/screen-joint.js'
import type { TipoDeVisita } from '../../../contracts/screen-measure.js'
import {
  type Arms,
  type MeasureKey,
  MEASURES,
  oscillation,
  valuesOf,
} from '../screen/compare/measures.js'
import { median } from '../shared/statistics.js'

/** A block that may lack C, when the changed screen needs the changed API. */
export type JointBlock = Omit<BlocoConjunto, 'C'> & Partial<Pick<BlocoConjunto, 'C'>>

/** Rounds of one arm, block after block. */
export const roundsOf = (blocks: readonly JointBlock[], arm: Braco): RodadaDeTela[] =>
  blocks.flatMap((block) => block[arm] ?? [])

const round3 = (value: number) => Math.round(value * 1000) / 1000
const middle = (values: readonly number[]) => (values.length ? round3(median(values)) : null)

const gain = (original: number | null, value: number | null) =>
  original === null || value === null ? null : round3(original - value)

function lineOf(
  stability: Arms,
  blocks: readonly JointBlock[],
  kind: TipoDeVisita,
  key: MeasureKey,
): LinhaConjunta {
  const value = (arm: Braco) => middle(valuesOf(roundsOf(blocks, arm), kind, key))
  const [a, b, c, d] = [value('A'), value('B'), value('C'), value('D')]
  const originals = [...stability.a, ...stability.b, ...roundsOf(blocks, 'A')]
  return {
    A: a,
    B: b,
    C: c,
    D: d,
    ganho_ate_B: gain(a, b),
    ganho_ate_C: gain(a, c),
    ganho_ate_D: gain(a, d),
    oscilacao: oscillation(stability, originals, kind, key),
  }
}

/** Every measure of one kind of visit in the four arms. */
export function jointLines(
  stability: Arms,
  blocks: readonly JointBlock[],
  kind: TipoDeVisita,
): Record<string, LinhaConjunta> {
  return Object.fromEntries(
    (Object.keys(MEASURES) as MeasureKey[]).map((key) => [
      key,
      lineOf(stability, blocks, kind, key),
    ]),
  )
}
