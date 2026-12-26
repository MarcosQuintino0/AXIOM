import { reproducedDifference, reviewCasesOf } from './agent-cases.js'
import { missingFor } from './agent-reference.js'
import { turnsOf } from './agent-store.js'
import type { CaseView } from './model.js'
import { pendingFindings } from './pending-findings.js'
import { type Attempt, findAttempt, isLive } from './store-attempts.js'
import { readImpact } from './store-decode.js'
import { adviceOf, casesOf, guidanceOf, plansOf, tamperedCases } from './store-records.js'
import { agentName } from './worker-advice.js'
import type { Ports } from './worker-context.js'

function caseLimits(ports: Ports, attempt: Attempt): string[] {
  const own = casesOf(ports.store, attempt.id).flatMap((row) => {
    if (row.status === 'unknown') return [`${row.caseId} sem conclusão: ${row.note}`]
    const open = row.status === '' || row.status === 'analysis'
    return open && !isLive(attempt.status) ? [`${row.caseId} não foi concluído.`] : []
  })
  const origin = findAttempt(ports.store, attempt.origin)
  if (!origin) return own
  const skipped = casesOf(ports.store, origin.id)
    .filter((row) => row.status !== 'passed' && row.status !== 'failed')
    .map((row) => `${row.caseId} não foi retestado: sem conclusão na investigação de origem.`)
  return [...own, ...skipped, ...pendingFindings(ports.store, attempt)]
}

/** A difference without the support of a rule is told, but it is not called a defect. */
function reviewResult(item: CaseView): string {
  if (item.status === 'failed') return 'falhou'
  const open = 'ficou sem conclusão'
  return reproducedDifference(item) ? `falhou na comparação, mas ${open}` : open
}

/** Rules in conflict, calls without an answer and failures that only the reviewer found. */
function agentLimits(ports: Ports, attempt: Attempt): string[] {
  if (attempt.team.mode !== 'agents') return []
  const divergent = ports.catalog
    .rules(attempt.ticketNumber)
    .filter((rule) => rule.state === 'divergent')
    .map((rule) => `${rule.id} tem fontes divergentes e não sustentou nenhum resultado esperado.`)
  const lost = turnsOf(ports.store, attempt.id)
    .filter((turn) => turn.state === 'failed' || turn.state === 'interrupted')
    .map((turn) => `Chamada de ${agentName(turn.role)} sem resposta: ${turn.failure}`)
  const found = reviewCasesOf(ports.store, attempt.id)
    .filter((item) => item.status === 'failed' || item.status === 'unknown')
    .map((item) => {
      const reason = item.note && `. ${item.note}`
      return `${item.spec.id}, caso do revisor, ${reviewResult(item)}: ${item.spec.title}${reason}`
    })
  return [...divergent, ...lost, ...found]
}

/** Guidance that names no planned case cannot become a scenario by itself. */
function guidanceLimits(ports: Ports, attempt: Attempt): string[] {
  if (attempt.team.mode === 'agents')
    return guidanceOf(ports.store, attempt.id)
      .filter((entry) => !['ticket', 'sources', 'impact', 'plan'].includes(entry.phase))
      .map((entry) => `Orientação recebida depois do plano, sem caso próprio: ${entry.text}`)
  const ids = (plansOf(ports.store, attempt.id).at(-1)?.cases ?? []).map((spec) => spec.id)
  return guidanceOf(ports.store, attempt.id)
    .filter((entry) => !ids.some((id) => entry.text.toUpperCase().includes(id.toUpperCase())))
    .map((entry) => `Orientação sem cenário executável: ${entry.text}`)
}

function reviewLimits(ports: Ports, attempt: Attempt): string[] {
  const advice = adviceOf(ports.store, attempt.id)
    .filter((entry) => entry.state === 'failed' || entry.state === 'interrupted')
    .map((entry) => `Conselho de ${agentName(entry.role)} não recebido: ${entry.text}`)
  if (attempt.review === 'none')
    return ['Sem revisor: o resultado não foi conferido de forma independente.', ...advice]
  if (attempt.review === 'pending' && !isLive(attempt.status))
    return ['A revisão independente continua pendente.', ...advice]
  return advice
}

/** Mention any acceptance criterion that the approved cases did not actually demonstrate. */
function coverageLimits(ports: Ports, attempt: Attempt): string[] {
  if (attempt.team.mode !== 'agents' || attempt.outcome !== 'passed') return []
  const plan = plansOf(ports.store, attempt.id).at(-1)
  const programs = plan?.cases.flatMap((item) => item.program ?? []) ?? []
  const ticket = ports.catalog.tickets.find((item) => item.number === attempt.ticketNumber)
  return (ticket?.criteria ?? []).flatMap((text, index) => {
    const missing = missingFor(programs, text)
    return missing.length
      ? [`Critério ${index + 1} sem demonstração. Falta verificar ${missing.join('; ')}.`]
      : []
  })
}

/** What stays out of the conclusion, in sentences for the person. */
export function limitsOf(ports: Ports, attempt: Attempt): string[] {
  const outside = attempt.impact === '' ? [] : readImpact(attempt.impact).items
  return [
    ...caseLimits(ports, attempt),
    ...coverageLimits(ports, attempt),
    ...tamperedCases(ports.store, attempt.id).map(
      (caseId) => `A evidência de ${caseId} não confere com o registro e não sustenta relato.`,
    ),
    ...outside
      .filter((item) => item.reach === 'outside')
      .map((item) => `Fora do teste: ${item.to || item.from}. ${item.reason}`),
    ...guidanceLimits(ports, attempt),
    ...agentLimits(ports, attempt),
    ...reviewLimits(ports, attempt),
  ]
}
