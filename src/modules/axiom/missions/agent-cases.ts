/* Cases written by real agents: how the engine numbers them and what the reviewer's showed. */
import type { AgentCase } from './agent-model.js'
import { turnsOf } from './agent-store.js'
import type { CaseResult, CaseSpec, CaseView, Outcome } from './model.js'
import type { Store } from './store.js'
import { resultsOf } from './store-records.js'

const originOf = (basis: string) =>
  basis.startsWith('aceite-')
    ? `Critério de aceite ${basis.slice('aceite-'.length)}`
    : `Regra ${basis}`

/** Number the cases of an agent. Titles and reasons stay as the agent wrote them. */
export const specOf = (item: AgentCase, id: string, author: string): CaseSpec => ({
  id,
  title: item.title,
  origin: originOf(item.basis),
  priority: item.priority,
  rule: item.basis,
  author,
  reason: item.reason,
  program: { steps: item.steps, checks: item.checks },
})

/** Such as `CT-06`, or `RV-01` for the reviewer. */
export const caseId = (prefix: 'CT' | 'RV', index: number) =>
  `${prefix}-${String(index + 1).padStart(2, '0')}`

/** Conclusion of one case of the reviewer. A failure needs a reproduction. */
function statusOf(results: CaseResult[]): Outcome | 'pending' | 'analysis' {
  const [first, second] = results.map((result) => result.status)
  if (first === undefined) return 'pending'
  if (first !== 'failed') return first
  if (second === undefined) return 'analysis'
  return second === 'failed' ? 'failed' : 'unknown'
}

/**
 * Whether the values differed twice in a case of the reviewer. It is a fact of the records, and
 * proves a defect only when the case also ends as failed.
 */
export const reproducedDifference = ({ results }: CaseView) => statusOf(results) === 'failed'

/**
 * Status and reason after the rules and the final opinion. Without the rules nothing is concluded.
 * An opinion takes the support of a success away, but never dismisses a failure that they back.
 */
function concluded(results: CaseResult[], objection: string | undefined) {
  const status = statusOf(results)
  const last = results.at(-1)?.evidence
  const unsupported = last?.unsupported === true
  const reason = reviewReason(
    objection,
    status === 'failed',
    unsupported ? (last.caution ?? '') : undefined,
  )
  if (reason !== '' && (status === 'passed' || status === 'failed')) {
    return { status: lowerReview(status, unsupported), note: reason }
  }
  return { status, note: status === 'unknown' ? (last?.inconclusive ?? 'Não se repetiu.') : '' }
}

function lowerReview(status: 'passed' | 'failed', unsupported: boolean) {
  return unsupported || status === 'passed' ? ('unknown' as const) : status
}

function reviewReason(objection: string | undefined, failed: boolean, caution: string | undefined) {
  return [
    objection === undefined ? '' : `O revisor não concordou: ${objection}`,
    caution !== undefined && failed ? 'Os valores foram diferentes nas duas execuções.' : '',
    caution ?? '',
  ]
    .filter(Boolean)
    .join(' ')
}

/** Cases that the reviewer wrote, with what the laboratory returned. */
export function reviewCasesOf(store: Store, attempt: string): CaseView[] {
  const answers = turnsOf(store, attempt).flatMap((turn) => turn.answer ?? [])
  const accepted = answers.find((answer) => answer.task === 'challenge')
  if (!accepted) return []
  const judged = answers.find((answer) => answer.task === 'judge')
  const results = resultsOf(store, attempt)
  return accepted.cases.map((item, index) => {
    const spec = specOf(item, caseId('RV', index), 'Revisor')
    const own = results.filter((result) => result.caseId === spec.id)
    const decision = judged?.decisions.find((entry) => entry.caseId === spec.id)
    const objection = decision?.agrees === false ? decision.reason : undefined
    return { spec, results: own, ...concluded(own, objection) }
  })
}
