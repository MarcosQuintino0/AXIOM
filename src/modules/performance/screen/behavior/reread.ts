import { missing, sameLines } from './lines.js'
import type { ScreenReading, SituationReading } from './types.js'

/** Which situation to read again. */
export type Place = Pick<SituationReading, 'situacao' | 'janela'>

/** Read the version that is up: every situation, or only the ones asked. */
export type Reader = (only?: readonly Place[]) => Promise<ScreenReading>

type Pair = [ScreenReading, ScreenReading]

const at = (reading: ScreenReading, place: Place) =>
  reading.situacoes.find(
    (item) => item.situacao === place.situacao && item.janela === place.janela,
  )!

const worked = (first: SituationReading, second: SituationReading) =>
  sameLines(first.falhas, second.falhas)

const replace = (reading: ScreenReading, next: SituationReading): ScreenReading => ({
  situacoes: reading.situacoes.map((item) => (item === at(reading, next) ? next : item)),
})

/** Keep the two of the three readings that agree, noting the one that did not. */
function majority([first, second]: Pair, third: SituationReading): Pair {
  const [one, two] = [at(first, third), at(second, third)]
  const odd = worked(third, one) ? two : worked(third, two) ? one : undefined
  if (!odd) return [first, second]
  const note = `uma das três leituras da original não se comportou como as outras (${odd.falhas.join('; ') || 'só ela funcionou'})`
  const kept = { ...third, avisos: [note] }
  return odd === two ? [first, replace(second, kept)] : [replace(first, kept), second]
}

/**
 * Two readings of the original. Where they disagree on whether a step worked, that situation is
 * read a third time and the two that agree are used.
 */
export async function readOriginals(read: Reader): Promise<Pair> {
  let pair: Pair = [await read(), await read()]
  const split = pair[1].situacoes.filter((item) => !worked(at(pair[0], item), item))
  if (!split.length) return pair
  for (const third of (await read(split)).situacoes) pair = majority(pair, third)
  return pair
}

const newFailures = (reading: SituationReading, originals: Pair) =>
  missing(
    reading.falhas,
    originals.flatMap((original) => at(original, reading).falhas),
  )

/**
 * The changed version. A situation that fails where the original did not is read once more: it
 * only counts as working when the second reading works, and the first failure stays on record,
 * with the errors it raised.
 */
export async function readChanged(read: Reader, originals: Pair): Promise<ScreenReading> {
  let changed = await read()
  const failing = changed.situacoes.filter((item) => newFailures(item, originals).length)
  if (!failing.length) return changed
  for (const again of (await read(failing)).situacoes) {
    if (newFailures(again, originals).length) continue
    const before = at(changed, again)
    changed = replace(changed, {
      ...again,
      console: [...new Set([...before.console, ...again.console])],
      falhas_de_rede: [...new Set([...before.falhas_de_rede, ...again.falhas_de_rede])],
      avisos: [
        `a versão alterada falhou uma vez e funcionou na releitura (${before.falhas.join('; ')})`,
      ],
    })
  }
  return changed
}
