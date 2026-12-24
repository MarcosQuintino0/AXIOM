import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

import type { ComportamentoDeTela } from '../../../../contracts/screen-compare.js'
import type { ChamadaEsperada } from '../script-extras.js'
import { compareReadings, pictureName, trios } from './compare.js'
import { comparePictures } from './pixels.js'
import { readVersion } from './read.js'
import { readChanged, type Reader, readOriginals } from './reread.js'
import type { ReadInput, ScreenReading } from './types.js'

export { compareReadings } from './compare.js'
export { readVersion } from './read.js'
export { type Place, readChanged, type Reader, readOriginals } from './reread.js'
export type { ReadInput, ScreenReading, SituationReading } from './types.js'

/** Start one version, run the reading while it is up and stop it. */
export type ServeVersion = <T>(versao: 'original' | 'alterada', run: () => Promise<T>) => Promise<T>

export interface BehaviorInput extends ReadInput {
  serve: ServeVersion
  /** Folder of the evidence; pictures go to its "comportamento" folder. */
  evidenceDir: string
  /** Replaces `chamadas_esperadas` of the script. */
  declared?: readonly ChamadaEsperada[]
}

interface Readings {
  first: ScreenReading
  second: ScreenReading
  changed: ScreenReading
}

/** Write original, changed and marked difference of every picture that changed. */
export function saveDifferenceImages(
  { first, second, changed }: Readings,
  behaviour: ComportamentoDeTela,
  dir: string,
): void {
  for (const [index, trio] of trios(first, second, changed).entries()) {
    const name = pictureName(index, trio.changed)
    if (!behaviour.imagens.some((item) => item.arquivo === name + '-diferenca.png')) continue
    const { image } = comparePictures(trio.first.print, trio.second.print, trio.changed.print)
    mkdirSync(dirname(join(dir, name)), { recursive: true })
    writeFileSync(join(dir, name + '-original.png'), trio.first.print)
    writeFileSync(join(dir, name + '-alterada.png'), trio.changed.print)
    writeFileSync(join(dir, name + '-diferenca.png'), image())
  }
}

/**
 * Read the original twice and the changed version once, repeating a situation where a step failed
 * unevenly, then compare and save the pictures.
 */
export async function compareBehavior(input: BehaviorInput): Promise<ComportamentoDeTela> {
  const read: Reader = (only) => readVersion(input, only)
  const originals = await input.serve('original', () => readOriginals(read))
  const changed = await input.serve('alterada', () => readChanged(read, originals))
  const [first, second] = originals
  const readings = { first, second, changed }
  const declared = input.declared ?? input.script.chamadas_esperadas ?? []
  const behaviour = compareReadings(readings.first, readings.second, changed, declared)
  saveDifferenceImages(readings, behaviour, input.evidenceDir)
  return behaviour
}
