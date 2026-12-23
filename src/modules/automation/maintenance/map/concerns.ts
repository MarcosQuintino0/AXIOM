import type { ComparisonSummary } from '../reports.js'
import { plural } from './html.js'
import { label } from './labels.js'

/**
 * What keeps the comparison summary from supporting a `complete` map, in words for the page. An
 * absent summary means "not informed", never zero. `reduced: null` means that there is no
 * baseline and is not a concern by itself.
 */
export function comparisonConcerns(summary: ComparisonSummary | null): string[] {
  if (!summary) return ['Resumo das comparações não informado']
  const { coverage, reduced, withoutRequirement } = summary
  const counted = (total: number) => plural(total, 'comparação', 'comparações')
  return [
    ...(coverage === 'complete'
      ? []
      : ['Cobertura das comparações: ' + label('coverage', coverage)]),
    ...(reduced ? [counted(reduced) + ' com menos confirmações que a referência'] : []),
    ...(withoutRequirement ? [counted(withoutRequirement) + ' sem requisito'] : []),
  ]
}
