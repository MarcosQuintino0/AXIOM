import type { Delivery, ProductReport } from '../../../contracts/product-map.js'
import { escapeHtml } from '../../dashboard/html.js'

/** Format the exact component revisions in a delivery as escaped text. */
export function componentRevisions(delivery: Delivery): string {
  return Object.entries(delivery.components)
    .map(([name, revision]) => `${escapeHtml(name)} ${escapeHtml(revision)}`)
    .join(' · ')
}

/** Summarize collection limits without including source names or item metadata. */
export function scopeNotice(scope: ProductReport['scope']): string {
  if (!scope) return ''
  const states = [
    scope.withheld > 0 ? `${scope.withheld} fora do escopo` : '',
    scope.unavailable > 0
      ? `${scope.unavailable} ${scope.unavailable === 1 ? 'indisponível' : 'indisponíveis'}`
      : '',
    scope.partial > 0 ? `${scope.partial} ${scope.partial === 1 ? 'parcial' : 'parciais'}` : '',
    scope.changed > 0 ? `${scope.changed} ${scope.changed === 1 ? 'alterado' : 'alterados'}` : '',
  ].filter(Boolean)
  return states.length
    ? `<span class="scope-notice">Limites da coleta · ${states.join(' · ')}</span>`
    : ''
}
