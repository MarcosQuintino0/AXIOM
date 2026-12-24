import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { isRecord } from '../../../../contracts/record.js'
import { digest } from '../../../../core/shared/hash.js'
import { inventoryCases } from '../../standards/inventory.js'
import type { Reason } from './verdict.js'

const HISTORY = 'ultima-prova.json'

/** Judged over the whole suite: another test, outside the pilot, may accuse the same field. */
const NEEDS_ALL = 'critico-sem-deteccao'

/** Content of the spec that declares each case. */
function specHashes(suite: string) {
  const { cases } = inventoryCases(suite, { path: '.', profile: 'playwright' })
  const files = new Map<string, string>()
  return new Map(
    cases.map(({ id, file }) => {
      const hash = files.get(file) ?? digest(readFileSync(join(suite, file), 'utf8'))
      files.set(file, hash)
      return [id, hash]
    }),
  )
}

/** Hash of the spec in which each case last passed. An unreadable history only costs speed. */
function readHistory(suite: string): Record<string, unknown> {
  const file = join(suite, 'evidencias', HISTORY)
  if (!existsSync(file)) return {}
  const value: unknown = JSON.parse(readFileSync(file, 'utf8'))
  return isRecord(value) ? value : {}
}

/**
 * Cases worth running before the full proof: those that failed last time or whose spec changed.
 * It only decides what runs first. Delivery always comes from the full proof.
 */
export function pilotCases(suite: string, ids: string[]) {
  const history = readHistory(suite)
  if (!Object.keys(history).length) return []
  const hashes = specHashes(suite)
  const pending = ids.filter((id) => history[id] !== hashes.get(id))
  return pending.length <= ids.length / 2 ? pending : []
}

/** Reasons that the pilot alone can sustain. */
export const pilotReasons = (reasons: Reason[]) =>
  reasons.filter(({ codigo }) => codigo !== NEEDS_ALL)

/** Record which of the cases that ran are healthy. A run that broke as a whole teaches nothing. */
export function rememberCases(suite: string, ids: string[], reasons: Reason[]) {
  if (reasons.some(({ casos }) => !casos.length)) return
  const failed = new Set(reasons.flatMap(({ casos }) => casos))
  const hashes = specHashes(suite)
  const history = readHistory(suite)
  for (const id of ids) history[id] = failed.has(id) ? 'falhou' : hashes.get(id)
  mkdirSync(join(suite, 'evidencias'), { recursive: true })
  writeFileSync(join(suite, 'evidencias', HISTORY), JSON.stringify(history, null, 1) + '\n')
}
