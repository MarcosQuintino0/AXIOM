/* The cost that a person accepted for an attempt. A later setting may lower it, never raise it. */
import { provenUsd } from './agent-store.js'
import type { Team } from './model.js'
import type { Attempt } from './store-attempts.js'
import { amount } from './store-decode.js'
import { now, type Ports } from './worker-context.js'

/** The limit that holds for the next call of an attempt. */
interface Ceiling {
  usd: number
  /** Why it is below the limit of the panel, or an empty string when it is not. */
  note: string
}

const unrecorded =
  ' Esta tentativa começou em uma versão que não gravava o teto aceito. Para continuar, abra outra tentativa.'
const accepted = (usd: number) =>
  ` Vale o teto aceito nesta tentativa, de US$ ${usd.toFixed(2).replace('.', ',')}.`

/**
 * Record the limit shown to the person who authorizes this team. Call it in the transaction that
 * starts the attempt or raises its effort. The first value of an effort is never replaced. A
 * simulated team has no cost, so it records nothing.
 */
export function acceptCeiling(ports: Ports, attempt: string, team: Team): void {
  if (team.mode !== 'agents' || !ports.agents) return
  const usd = ports.agents.limitUsd[team.effort]
  const sql = 'INSERT OR IGNORE INTO ceilings VALUES(?,?,?,?)'
  ports.store.run(sql, attempt, team.effort, usd, now(ports))
}

/**
 * The smaller of the accepted limit and the current one. An attempt older than these records may
 * only use what its own calls prove that was accepted.
 */
export function ceilingOf(ports: Ports, { id, team }: Attempt, current: number): Ceiling {
  const { store } = ports
  const row = store.all('SELECT usd FROM ceilings WHERE attempt=? AND effort=?', id, team.effort)[0]
  const usd = row ? amount(row.usd) : provenUsd(store, id)
  if (usd >= current) return { usd: current, note: '' }
  return { usd, note: row ? accepted(usd) : unrecorded }
}
