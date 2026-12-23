import { readFile } from 'node:fs/promises'

import type { AchadosFile } from '../../../contracts/performance.js'
import { isRecord } from '../../../contracts/record.js'
import { insideFile } from './files.js'

/** An API analysed without a recommendation, with its current time when a round was cited. */
export type KeptApi = AchadosFile['sem_recomendacao'][number] & {
  /** p95 of the current code; null when no cited round recorded it. */
  p95AtualMs: number | null
}

const roundFile = /^rodadas\/[^/\\]+\/rodada\.json$/

/** p95 of one cited round; a round of a changed version does not tell the current time. */
async function roundTime(
  folder: string,
  reference: string,
  originals: ReadonlySet<string>,
): Promise<number | null> {
  const file = roundFile.test(reference) ? await insideFile(folder, reference) : null
  if (file === null) return null
  let round: unknown
  try {
    round = JSON.parse(await readFile(file, 'utf8')) as unknown
  } catch {
    return null
  }
  if (!isRecord(round) || !originals.has(String(round.versao))) return null
  const { p95_ms: time } = round
  return typeof time === 'number' && Number.isFinite(time) && time >= 0 ? time : null
}

/** Read the current time of each kept API from the evidence it already cites. */
export async function loadKept(
  folder: string,
  items: AchadosFile['sem_recomendacao'],
  originals: ReadonlySet<string>,
): Promise<KeptApi[]> {
  const kept: KeptApi[] = []
  for (const item of items) {
    let time: number | null = null
    for (const reference of item.evidencias) time ??= await roundTime(folder, reference, originals)
    kept.push({ ...item, p95AtualMs: time })
  }
  return kept
}
