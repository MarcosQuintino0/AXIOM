import { acceptCeiling } from './agent-ceiling.js'
import { type Installation, Refusal, type Team, type TicketSpec } from './model.js'
import { findPublication } from './publications.js'
import { reusableRetest } from './retest.js'
import {
  addArrival,
  allAttempts,
  type Arrival,
  type Attempt,
  attemptsOf,
  findArrival,
  insertAttempt,
  isLive,
  loadAttempt,
  newestArrival,
} from './store-attempts.js'
import { usesRealClient } from './team.js'
import { ticketSpec } from './views.js'
import { now, type Ports } from './worker-context.js'

function arrive(ports: Ports, spec: TicketSpec): Arrival {
  const newest = newestArrival(ports.store, spec.number)
  if (newest) {
    const attempts = attemptsOf(ports.store, newest.id)
    if (attempts.length === 0 || attempts.some((entry) => isLive(entry.status))) return newest
  }
  if (ports.laboratory.installation(spec.base).version !== spec.version) {
    const busy = allAttempts(ports.store).some(
      (entry) => entry.base === spec.base && isLive(entry.status),
    )
    if (busy)
      throw new Refusal(`A base ${spec.base} está em uso. Espere ou cancele a tentativa nela.`)
    ports.laboratory.install(spec.base, spec.version)
  }
  return addArrival(ports.store, spec.number, now(ports))
}

/** Receive ticket 4521, or every ticket of the catalog. */
export function receiveTickets(ports: Ports, what: 'one' | 'batch'): Arrival[] {
  const specs = what === 'one' ? [ticketSpec(ports, '4521')] : ports.catalog.tickets
  return specs.map((spec) => arrive(ports, spec))
}

/** Refuse real clients unless the operator enabled them. */
export function checkTeam(ports: Ports, team: Team): void {
  if (!ports.allowAssistant && usesRealClient(team))
    throw new Refusal('Agentes reais não estão habilitados neste painel.')
  if (team.mode === 'agents' && !ports.agents)
    throw new Refusal('Investigações reais não estão habilitadas neste painel.')
}

/** The attempt that a repeated click already created. */
function repeated(attempts: Attempt[], expected: number): Attempt | undefined {
  const latest = attempts.at(-1)?.number ?? 0
  if (!Number.isInteger(expected) || expected < 1 || expected > latest + 1)
    throw new Refusal('A lista de tentativas mudou. Atualize a página.')
  return (
    attempts.find((entry) => entry.number === expected) ??
    attempts.find((entry) => isLive(entry.status))
  )
}

function create(
  ports: Ports,
  arrival: Arrival,
  team: Team,
  pinned: { installation: Installation; origin: string; number: number },
): string {
  const id = `${arrival.id}-${pinned.number}`
  const reviewer = team.roles.some((role) => role.kind === 'reviewer')
  insertAttempt(ports.store, {
    id,
    ticket: arrival.id,
    number: pinned.number,
    kind: pinned.origin === '' ? 'investigation' : 'retest',
    origin: pinned.origin,
    ticketNumber: arrival.number,
    version: pinned.installation.version,
    base: pinned.installation.base,
    generation: pinned.installation.generation,
    team,
    created: now(ports),
    review: reviewer ? 'pending' : 'none',
  })
  acceptCeiling(ports, id, team)
  return id
}

/** Create an investigation, or return the one that the same request already created. */
export function startAttempt(ports: Ports, ticket: string, expected: number, team: Team): string {
  return ports.store.transaction(() => {
    const arrival = findArrival(ports.store, ticket)
    if (!arrival) throw new Refusal('Não encontrei esse chamado.')
    const existing = repeated(attemptsOf(ports.store, arrival.id), expected)
    if (existing) return existing.id
    checkTeam(ports, team)
    const spec = ticketSpec(ports, arrival.number)
    const installation = ports.laboratory.installation(spec.base)
    if (installation.version !== spec.version)
      throw new Refusal('A versão instalada mudou. Receba o chamado de novo.')
    return create(ports, arrival, team, { installation, origin: '', number: expected })
  })
}

/** Only a failure that was reported may be corrected and retested. */
function reported(ports: Ports, id: string): Attempt {
  const attempt = loadAttempt(ports.store, id)
  const confirmed = findPublication(ports, id, 'report')?.state === 'confirmed'
  if (attempt.status !== 'ended' || attempt.outcome !== 'failed' || !confirmed)
    throw new Refusal('Primeiro é preciso ter um relato de falha confirmado.')
  return attempt
}

/** Install the version that says it fixes the defect on the base of the attempt. */
export function installFix(ports: Ports, id: string): Installation {
  const attempt = reported(ports, id)
  const installed = ports.laboratory.installation(attempt.base)
  if (installed.version === ports.catalog.fixedVersion) return installed
  return ports.laboratory.install(attempt.base, ports.catalog.fixedVersion)
}

/** Create the retest of a reported failure on the version installed now. */
export function retestAttempt(ports: Ports, id: string, expected: number): string {
  return ports.store.transaction(() => {
    const origin = reported(ports, id)
    const installation = ports.laboratory.installation(origin.base)
    if (
      installation.version === origin.version ||
      installation.version !== ports.catalog.fixedVersion
    )
      throw new Refusal('Instale a versão corrigida antes do reteste.')
    const attempts = attemptsOf(ports.store, origin.ticket)
    const same = attempts.find((entry) => reusableRetest(entry, id, installation))
    if (same) return same.id
    const existing = repeated(attempts, expected)
    if (existing) return existing.id
    checkTeam(ports, origin.team)
    const arrival = findArrival(ports.store, origin.ticket)
    if (!arrival) throw new Refusal('Não encontrei esse chamado.')
    const pinned = { installation, origin: id, number: expected }
    return create(ports, arrival, origin.team, pinned)
  })
}
