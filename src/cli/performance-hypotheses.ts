import { resolve } from 'node:path'

import { read } from '../core/persistence/json.js'
import { listHypotheses, type Outcome, recordOutcome } from '../modules/performance/index.js'

/** Add the record to the answer. A record that cannot be written never loses the measurement. */
export function withRecord(
  loaded: Parameters<typeof recordOutcome>[0],
  outcome: Outcome | undefined,
  text: string,
): string {
  if (!outcome) return text
  try {
    const note = recordOutcome(loaded, outcome)
    return note ? `${text}\n${note}` : text
  } catch (error) {
    return `${text}\nAtenção: não foi possível registrar a hipótese: ${String(error)}`
  }
}

/** Reading what was tried needs only the product name, even after the authorization ended. */
export function triedHypotheses(missionPath: string, cwd: string): string {
  const { produto } = read<{ produto?: unknown }>(resolve(cwd, missionPath))
  if (typeof produto !== 'string' || !produto.trim())
    throw new Error('A missão precisa de "produto"')
  return listHypotheses(produto)
}
