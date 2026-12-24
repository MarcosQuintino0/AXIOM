import type { ChamadaEsperada } from '../script-extras.js'
import { sameLines } from './lines.js'
import type { SituationReading } from './types.js'

type Text = { original: string; alterada: string }

export interface CallComparison {
  refused?: Text
  declared?: Text
  /** How many, which, in which order or how many at once. */
  changed: boolean
  unstable: string[]
  /** Declarations that happened exactly here. */
  matched: ChamadaEsperada[]
}

const pathOf = (key: string) => key.split('?')[0]!

const counts = (keys: readonly string[]) => {
  const map = new Map<string, number>()
  for (const key of keys) map.set(key, (map.get(key) ?? 0) + 1)
  return map
}

/** Paths whose query differs between the readings of the original are compared without it. */
function volatilePaths(first: readonly string[], second: readonly string[]): Set<string> {
  const [once, again] = [counts(first), counts(second)]
  return new Set(
    [...first, ...second]
      .filter((key) => once.get(key) !== again.get(key))
      .map((key) => pathOf(key)),
  )
}

/** Keys whose count in the changed version is outside what the original did. */
function differing(first: string[], second: string[], changed: string[]): string[] {
  const [a, b, c] = [counts(first), counts(second), counts(changed)]
  return [...new Set([...a.keys(), ...b.keys(), ...c.keys()])].filter((key) => {
    const [x, y, z] = [a.get(key) ?? 0, b.get(key) ?? 0, c.get(key) ?? 0]
    return z < Math.min(x, y) || z > Math.max(x, y)
  })
}

const matching = (rule: string, key: string) =>
  rule.includes('?') ? key === rule : pathOf(key) === rule

/** True when the declaration says exactly what happened to this call. */
function exact(item: ChamadaEsperada, original: string[], changed: string[]): boolean {
  const before = original.filter((key) => matching(item.chamada, key))
  const after = changed.filter((key) => matching(item.chamada, key))
  return (
    before.length === item.de &&
    after.length === item.para &&
    after.every((key) => before.includes(key) || item.de === 0)
  )
}

const summary = (keys: string[], all: readonly string[]) => {
  const total = counts(all)
  return keys
    .slice(0, 4)
    .map((key) => `${key.slice(0, 100)}: ${total.get(key) ?? 0} vez(es)`)
    .join('; ')
}

function classify(
  different: string[],
  lists: { original: string[]; changed: string[] },
  declared: readonly ChamadaEsperada[],
): Pick<CallComparison, 'refused' | 'declared' | 'matched'> {
  const matched = declared.filter(
    (item) =>
      different.some((key) => matching(item.chamada, key)) &&
      exact(item, lists.original, lists.changed),
  )
  const explained = (key: string) => matched.some((item) => matching(item.chamada, key))
  const text = (keys: string[]): Text => ({
    original: summary(keys, lists.original),
    alterada: summary(keys, lists.changed),
  })
  const unexplained = different.filter((key) => !explained(key))
  const accepted = different.filter(explained)
  return {
    matched,
    ...(unexplained.length ? { refused: text(unexplained) } : {}),
    ...(accepted.length ? { declared: text(accepted) } : {}),
  }
}

/** Order and simultaneity only count when the two readings of the original agree on them. */
function shapeChanged(first: Shape, second: Shape, changed: Shape): boolean {
  return (
    (sameLines(first.chamadas, second.chamadas) && !sameLines(first.chamadas, changed.chamadas)) ||
    (first.simultaneas === second.simultaneas && first.simultaneas !== changed.simultaneas)
  )
}

type Shape = Pick<SituationReading, 'chamadas' | 'simultaneas'>

/** Compare the data calls of one situation. */
export function compareCalls(
  first: Shape,
  second: Shape,
  changed: Shape,
  declared: readonly ChamadaEsperada[],
): CallComparison {
  const loose = volatilePaths(first.chamadas, second.chamadas)
  const fold = (keys: readonly string[]) =>
    keys.map((key) => (loose.has(pathOf(key)) ? pathOf(key) : key))
  const [a, b, c] = [fold(first.chamadas), fold(second.chamadas), fold(changed.chamadas)]
  const different = differing(a, b, c)
  return {
    ...classify(different, { original: a, changed: c }, declared),
    changed: different.length > 0 || shapeChanged(first, second, changed),
    unstable: [...loose],
  }
}
