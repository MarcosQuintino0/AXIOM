/** Situation of a case and the execution that explains it. Shared by every page that shows one. */
import { type LucideName, mark, type Tone } from '../design/components.js'
import type { AttemptView, CaseStatus, CaseView, Evidence } from '../missions/model.js'

const caseMarks: Record<CaseStatus, [Tone, LucideName, string]> = {
  pending: ['idle', 'minus', 'Na fila'],
  running: ['run', 'loader-circle', 'Testando'],
  analysis: ['warn', 'rotate-ccw', 'Repetindo a falha'],
  waiting: ['warn', 'circle-help', 'Aguarda você'],
  passed: ['pass', 'circle-check', 'Certo'],
  failed: ['fail', 'circle-x', 'Diferente'],
  unknown: ['warn', 'circle-help', 'Inconclusivo'],
}

/** Situation of a scenario. One that never ran is not in a queue after the end. */
export function caseMark(status: CaseStatus, open: boolean) {
  if (status === 'pending' && !open) return mark('idle', 'minus', 'Não executado')
  return mark(...caseMarks[status])
}

/** Include the cases the reviewer proposed independently. */
export const everyCase = (attempt: AttemptView) => [
  ...attempt.cases,
  ...(attempt.reviewCases ?? []),
]

/**
 * The execution that explains the status: the latest difference of the executor, or its latest
 * one. Its text cites those sales, not the ones of the repetition made by the reviewer.
 */
export function decisive({ results }: CaseView) {
  const own = results.filter((item) => item.role === 'executor')
  return own.findLast((item) => !item.evidence.matches) ?? own.at(-1) ?? results.at(-1)
}

/** A difference has a colour only when it may support the result of the scenario. */
export const conclusive = ({ status }: CaseView, evidence: Evidence) =>
  status !== 'unknown' && evidence.inconclusive === undefined && !evidence.unsupported
