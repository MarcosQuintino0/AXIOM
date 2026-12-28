/** Whether a confirmed plan still holds. Both ways to check a ticket ask it before they act. */
import type { Workspace } from '../workspace.js'
import { type CheckPlan, isFresh, planOf } from './queue-plan.js'

const changed = 'O chamado ou a autorização mudou depois da confirmação. Nada foi executado.'
const old =
  'A leitura do Zoho ficou antiga antes da execução. Nada foi executado. Confirme de novo.'

/** Why a confirmed plan no longer holds, or empty. A pause may last longer than a reading. */
export function lapseOf(space: Workspace, { ticket, confirmation }: CheckPlan) {
  const now = planOf(space, ticket.id)
  if (now.state !== 'ready' || now.plan.confirmation !== confirmation) return changed
  return isFresh(space, now.plan) ? '' : old
}

const readingsOf = ({ queue }: Workspace, id: string) => [queue?.reading, queue?.detail(id).details]

/**
 * Asks Zoho again. The queue skips a request made moments after another one and keeps what it had,
 * so only new answers count. Their dates would not tell a skipped reading from a real one.
 */
export async function reread(space: Workspace, id: string) {
  const before = readingsOf(space, id)
  await space.queue?.refresh()
  await space.queue?.open(id, true)
  return readingsOf(space, id).every((reading, at) => reading !== before[at])
}

/**
 * Why a run that already began must stop, or empty. An agent may think for longer than a reading
 * of Zoho is valid, so an old one is made again instead of ending the run.
 */
export async function interruption(space: Workspace, plan: CheckPlan) {
  if (lapseOf(space, plan) === old) await reread(space, plan.ticket.id)
  return lapseOf(space, plan)
    ? 'O chamado, a autorização ou a leitura do Zoho deixou de valer durante a investigação.'
    : ''
}
