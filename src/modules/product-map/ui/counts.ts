import type { MapCounts } from '../../../contracts/product-map.js'
import { icon } from './icons.js'

/** Format a basis-free group without implying any percentage. */
export function coverageValue(counts: MapCounts): string {
  if (counts.percent === null) return 'Sem base'
  const rounded = Math.round(counts.percent)
  if (rounded === 0 && counts.covered > 0) return '&lt;1%'
  if (rounded === 100 && counts.covered < counts.eligible) return '&gt;99%'
  return `${rounded}%`
}

function filledPercent(counts: MapCounts): number {
  return (counts.covered / counts.eligible) * 100
}

/** Render a decorative track adjacent to the textual coverage value. */
export function coverageBar(counts: MapCounts): string {
  if (!counts.eligible) return '<span class="line no-basis" aria-hidden="true"></span>'
  return `<span class="line" aria-hidden="true"><i style="width:${filledPercent(counts)}%"></i></span>`
}

/** Render individual criteria until the segments become too narrow to distinguish. */
export function coverageStripe(counts: MapCounts): string {
  if (!counts.eligible) return ''
  if (counts.eligible > 30) {
    return `<div class="stripe continuous empty" aria-hidden="true"><i style="width:${filledPercent(counts)}%"></i></div>`
  }
  const segments = Array.from({ length: counts.eligible }, (_, index) =>
    index < counts.covered ? '<i></i>' : '<i class="empty"></i>',
  ).join('')
  return `<div class="stripe" aria-hidden="true">${segments}</div>`
}

/** Format the criterion ratio used beside an area heading. */
export function coverageRatio(counts: MapCounts): string {
  return `${counts.covered} de ${counts.eligible}`
}

/** Distinguish missing coverage within the approved basis from outstanding approval. */
export function basisLegend(counts: MapCounts): string {
  const coverage = counts.eligible
    ? `<span>${counts.covered} com teste</span><span class="empty">${counts.eligible - counts.covered} sem teste</span>`
    : ''
  return (
    coverage + (counts.pending ? `<span class="pending">${counts.pending} em revisão</span>` : '')
  )
}

/** Name execution exceptions independently of the automation percentage. */
export function executionAlerts(counts: MapCounts): string {
  const failures =
    counts.failures === 0 ? '' : `${counts.failures} ${counts.failures === 1 ? 'falha' : 'falhas'}`
  const unstable =
    counts.unstable === 0
      ? ''
      : `${counts.unstable} ${counts.unstable === 1 ? 'instável' : 'instáveis'}`
  return [failures, unstable].filter(Boolean).join(' · ')
}

/** Render execution alerts beside the coverage legend when observations warrant one. */
export function executionLegend(counts: MapCounts): string {
  return executionAlerts(counts)
    ? `<span class="danger">${icon('no')}${executionAlerts(counts)} na execução</span>`
    : ''
}
