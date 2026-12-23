import { esc, facts, plural, section } from './html.js'
import { label } from './labels.js'
import type { ApiMap } from './model.js'

function comparisonText({ rounds: { comparisons } }: ApiMap) {
  if (!comparisons) return 'não informado'
  const { reduced } = comparisons
  return (
    `${plural(comparisons.comparisons, 'comparação', 'comparações')} no inventário · ` +
    `${comparisons.withoutRequirement} sem requisito · ` +
    `${reduced === null ? 'sem referência' : reduced + ' com menos confirmações que a referência'} · ` +
    `cobertura ${label('coverage', comparisons.coverage)}`
  )
}

/** Critical proofs of the baseline, and how many broke without an accepted decision. */
function criticalText({ comparison }: ApiMap) {
  if (!comparison) return 'sem referência'
  const critical = comparison.changes.filter((change) => change.critical)
  const broken = critical.filter(({ state }) => ['lost', 'weakened', 'changed'].includes(state))
  return critical.length
    ? `${broken.length} de ${critical.length} com mudança sem aprovação`
    : 'nenhuma marcada na referência'
}

function riskSummary({ rounds: { risks }, summary }: ApiMap) {
  const { levels, statuses } = risks
  return (
    `${levels.high} alto · ${levels.pending} a definir · ${levels.medium} médio · ${levels.low} baixo · ` +
    `${statuses.proposal} só com proposta · ${statuses.divergent} divergentes · ` +
    `${summary.operationsWithoutPlan} sem plano`
  )
}

function taskText({ rounds: { tasks } }: ApiMap) {
  if (!tasks) return 'não informado'
  const size = tasks.bytes
    ? `fichas de ${tasks.bytes.smallest} a ${tasks.bytes.largest} bytes`
    : 'nenhuma ficha na fila'
  return (
    `${plural(tasks.items, 'item', 'itens')} · ${size} · ` +
    `${tasks.itemsWithOmissions} com omissões · ` +
    `${plural(tasks.redundancyCandidates, 'candidato a redundância', 'candidatos a redundância')}`
  )
}

/** Compact status of the other rounds; an absent summary is never shown as zero. */
export function renderRounds(map: ApiMap) {
  return section(
    'rodadas',
    'Situação das rodadas',
    facts([
      ['Provas críticas', esc(criticalText(map))],
      ['Comparações executadas', esc(comparisonText(map))],
      ['Risco e lacunas', esc(riskSummary(map))],
      ['Fichas para agentes', esc(taskText(map))],
    ]),
  )
}
