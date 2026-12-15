import type { Delivery, Execution, MapAttempt } from '../../../contracts/product-map.js'
import { escapeHtml } from '../../dashboard/html.js'
import { componentRevisions } from './delivery.js'

export const executionLabels: Record<Execution, string> = {
  passed: 'Passou',
  failed: 'Falhou',
  unstable: 'Instável',
  inconclusive: 'Inconclusivo',
  historical: 'Histórico',
  'not-run': 'Não executado',
}

function attemptContext(delivery: Delivery): string {
  const scope = [
    delivery.organization,
    `${delivery.product} ${delivery.version}`,
    delivery.environment,
    delivery.profile,
  ]
    .map(escapeHtml)
    .join(' · ')
  const components = componentRevisions(delivery)
  return `<p>Entrega · ${scope}</p>${components ? `<p>Componentes · ${components}</p>` : ''}`
}

function attemptDetail(attempt: MapAttempt): string {
  const interpreted =
    attempt.execution === attempt.outcome ? '' : ` · ${executionLabels[attempt.execution]} no mapa`
  const comparison = attempt.checked
    ? 'Efeito esperado conferido'
    : 'Efeito esperado sem verificação'
  return `<li class="attempt ${attempt.execution}">
    <strong><code>${escapeHtml(attempt.run)}</code></strong> · <span class="attempt-result">${executionLabels[attempt.outcome]}</span>${interpreted}
    <p>${comparison} · Revisão do teste ${escapeHtml(attempt.testRevision)}</p>
    ${attemptContext(attempt.delivery)}</li>`
}

/** Keep each observed outcome and its delivery visible in the criterion disclosure. */
export function attemptHistory(attempts: readonly MapAttempt[]): string {
  return attempts.length
    ? `<ul class="attempts" aria-label="Tentativas registradas">${attempts.map(attemptDetail).join('')}</ul>`
    : ''
}
