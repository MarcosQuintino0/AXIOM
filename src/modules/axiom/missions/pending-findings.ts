import { isDeepStrictEqual } from 'node:util'

import { reviewCasesOf } from './agent-cases.js'
import type { CaseSpec } from './model.js'
import type { Store } from './store.js'
import type { Attempt } from './store-attempts.js'
import { casesOf, plansOf } from './store-records.js'

/** Whether two cases check the same rule with the same steps and values, whatever their numbers. */
export const sameTest = (left: CaseSpec, right: CaseSpec): boolean =>
  left.rule === right.rule && isDeepStrictEqual(left.program, right.program)

/** A reviewer may choose a different test for the same number on the second version. */
export function pendingFindings(store: Store, attempt: Attempt): string[] {
  if (attempt.kind !== 'retest') return []
  const failed = reviewCasesOf(store, attempt.origin).filter((item) => item.status === 'failed')
  if (!failed.length) return []
  const passed = new Set(
    casesOf(store, attempt.id)
      .filter((row) => row.status === 'passed')
      .map((row) => row.caseId),
  )
  const plan = plansOf(store, attempt.id).at(-1)?.cases ?? []
  const checked = [
    ...plan.filter((spec) => passed.has(spec.id)),
    ...reviewCasesOf(store, attempt.id)
      .filter((item) => item.status === 'passed')
      .map((item) => item.spec),
  ]
  return failed.flatMap(({ spec }) => {
    return checked.some((other) => sameTest(other, spec))
      ? []
      : [
          `${spec.id} da investigação original continua em aberto. O mesmo teste precisa passar na nova versão.`,
        ]
  })
}
