import { createAdvisor } from '../advisor.js'
import type { Role, RoleKind } from './model.js'
import { type Attempt, loadAttempt } from './store-attempts.js'
import { addAdvice, adviceOf, closeAdvice, guidanceOf, plansOf } from './store-records.js'
import { Halt, type Job, log, now, type Ports } from './worker-context.js'

const names: Readonly<Record<RoleKind, string>> = {
  coordinator: 'Coordenador',
  executor: 'Executor',
  reviewer: 'Revisor',
}

/** Name of one agent for the person, such as `Executor 2`. */
export const agentName = (role: Pick<Role, 'kind' | 'number'>) =>
  role.kind === 'executor' ? `${names.executor} ${role.number}` : names[role.kind]

/** Only synthetic sources. No result of any execution is ever included. */
function contextOf(ports: Ports, attempt: Attempt, role: Role): string {
  const number = attempt.ticketNumber
  const ticket = ports.catalog.tickets.find((entry) => entry.number === number)
  return JSON.stringify({
    role: agentName(role),
    phase: attempt.phase,
    ticket: ticket && {
      number,
      title: ticket.title,
      summary: ticket.summary,
      description: ticket.description,
      criteria: ticket.criteria,
    },
    rules: ports.catalog.rules(number),
    commits: ports.catalog.manifest(attempt.version).commits,
    cases: (plansOf(ports.store, attempt.id).at(-1)?.cases ?? []).map((spec) => spec.title),
    guidance: guidanceOf(ports.store, attempt.id)
      .filter((entry) => entry.received !== '')
      .map((entry) => entry.text),
  })
}

async function ask(ports: Ports, job: Job, attempt: Attempt, role: Role): Promise<void> {
  const client = role.client
  if (client === 'simulated') return
  const { store } = ports
  let state: 'received' | 'failed' = 'received'
  let text: string
  try {
    const advisor = ports.advisor ?? createAdvisor({ assignment: role.kind })
    text = await advisor(client, contextOf(ports, attempt, role), job.signal)
  } catch (error) {
    state = 'failed'
    text = error instanceof Error ? error.message : 'O agente não respondeu.'
  }
  // Closing leaves the request open, and the next start records it as interrupted.
  if (job.halted()) throw new Halt()
  store.owned(job.id, attempt.session, () => {
    const cancelled = loadAttempt(store, job.id).wish === 'cancel' && state === 'failed'
    closeAdvice(store, job.id, role, { state: cancelled ? 'interrupted' : state, text })
    if (state === 'failed') log(ports, attempt, agentName(role), `Conselho não recebido: ${text}`)
  })
}

/**
 * Ask one agent for advice once per attempt. The request of a real client is recorded before
 * the call, so it is never repeated. The text changes neither the plan nor any result.
 */
async function consult(ports: Ports, job: Job, attempt: Attempt, role: Role): Promise<void> {
  const asked = adviceOf(ports.store, attempt.id).some(
    (entry) => entry.role.kind === role.kind && entry.role.number === role.number,
  )
  if (asked) return
  const base = { role, phase: attempt.phase, time: now(ports) }
  const client = role.client
  if (client !== 'simulated' && !ports.allowAssistant) {
    const text = 'Consulta bloqueada. Agentes reais estão desabilitados neste painel.'
    ports.store.owned(job.id, attempt.session, () => {
      addAdvice(ports.store, attempt.id, { ...base, state: 'failed', text })
      log(ports, attempt, agentName(role), text)
    })
    return
  }
  ports.store.owned(job.id, attempt.session, () => {
    const text =
      client === 'simulated' ? ports.catalog.suggestion(attempt.ticketNumber, role.kind) : ''
    const state = client === 'simulated' ? 'simulated' : 'requested'
    addAdvice(ports.store, attempt.id, { ...base, state, text })
  })
  await ask(ports, job, attempt, role)
}

/** Ask every agent of one kind. */
export async function consultAll(
  ports: Ports,
  job: Job,
  attempt: Attempt,
  kind: RoleKind,
): Promise<void> {
  // Real investigations have their own calls, whose answers do change the plan.
  if (attempt.team.mode === 'agents') return
  for (const role of attempt.team.roles.filter((entry) => entry.kind === kind))
    await consult(ports, job, attempt, role)
}
