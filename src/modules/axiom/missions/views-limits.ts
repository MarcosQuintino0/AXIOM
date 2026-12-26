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
  return [...own, ...skipped]
}

/** Guidance that names no planned case cannot become a scenario by itself. */
function guidanceLimits(ports: Ports, attempt: Attempt): string[] {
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

/** What stays out of the conclusion, in sentences for the person. */
export function limitsOf(ports: Ports, attempt: Attempt): string[] {
  const outside = attempt.impact === '' ? [] : readImpact(attempt.impact).items
  return [
    ...caseLimits(ports, attempt),
    ...tamperedCases(ports.store, attempt.id).map(
      (caseId) => `A evidência de ${caseId} não confere com o registro e não sustenta relato.`,
    ),
    ...outside
      .filter((item) => item.reach === 'outside')
      .map((item) => `Fora do teste: ${item.to || item.from}. ${item.reason}`),
    ...guidanceLimits(ports, attempt),
    ...reviewLimits(ports, attempt),
  ]
}
