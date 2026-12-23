import { type Risk, RISKS } from '../../risk/families.js'
import type { MaintenanceContext } from '../model.js'
import type { Classification, RiskSignal, RiskStatus } from './model.js'
import { signalsOf } from './signals.js'
import type { OperationGroup } from './union.js'

const RISK_WORDS: Record<Risk, string> = { high: 'alto', medium: 'médio', low: 'baixo' }

const highest = (levels: (Risk | null)[]) =>
  RISKS.findLast((level) => levels.includes(level)) ?? null

/** A read with a suspicious word is not low: the word cannot raise it, but it keeps it open. */
function proposalOf(signals: RiskSignal[]) {
  const level = highest(signals.map((item) => item.level))
  const doubtful = level === 'low' && signals.some(({ code }) => code === 'path-word')
  return doubtful ? null : level
}

function statusOf(declared: Risk | null, proposed: Risk | null): RiskStatus {
  if (!declared) return proposed ? 'proposal' : 'pending'
  return proposed && RISKS.indexOf(proposed) > RISKS.indexOf(declared) ? 'divergent' : 'declared'
}

function questionsOf(
  status: RiskStatus,
  declared: Risk | null,
  proposed: Risk | null,
  signals: RiskSignal[],
) {
  const words = signals.filter(({ code }) => code === 'path-word').map((item) => item.justification)
  if (status === 'pending')
    return [
      'Qual é o risco de negócio desta operação? Os sinais disponíveis não bastam para propor.',
      ...words,
    ]
  if (status === 'divergent' && declared && proposed)
    return [
      `A proposta é ${RISK_WORDS[proposed]} e o declarado é ${RISK_WORDS[declared]}. O declarado continua válido?`,
      ...words,
    ]
  return words
}

/** Classify one operation of the union. Pure: reads only what the context already holds. */
export function classify(context: MaintenanceContext, group: OperationGroup): Classification {
  const entries = context.operations.filter(({ id }) => group.ids.has(id))
  const requirements = context.requirements.requirements.filter((item) =>
    group.ids.has(item.operation),
  )
  const dependents = context.operations.filter(
    (item) => !group.ids.has(item.id) && item.dependsOn.some((id) => group.ids.has(id)),
  ).length
  const signals = signalsOf({ group, entries, requirements, dependents })
  const declared = highest(entries.map(({ risk }) => risk))
  const proposed = proposalOf(signals)
  const status = statusOf(declared, proposed)
  return {
    proposed,
    declared,
    status,
    signals,
    questions: questionsOf(status, declared, proposed, signals),
  }
}
