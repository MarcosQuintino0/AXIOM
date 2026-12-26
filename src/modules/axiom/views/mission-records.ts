import type { AttemptView, CaseView } from '../missions/model.js'
import { recordedMaterial, type Vault } from '../proofs/delivery/material.js'

/** A stopped replay cannot still be running. Untrusted numbers never enter a finding. */
export function readableAttempt(attempt: AttemptView, vault?: Vault): AttemptView {
  const material = recordedMaterial(attempt, vault)
  const damaged = new Set(material.cases.filter((item) => item.tampered).map((item) => item.view))
  function read(item: CaseView): CaseView {
    if (damaged.has(item))
      return {
        ...item,
        status: 'unknown',
        results: [],
        note: 'O registro deste teste não pôde ser confirmado. Repita o caso.',
      }
    if (['running', 'waiting', 'analysis'].includes(item.status))
      return { ...item, status: 'unknown' }
    return item
  }
  const cases = attempt.cases.map(read)
  const reviewCases = attempt.reviewCases?.map(read)
  const anyFailure = [...cases, ...(reviewCases ?? [])].some((item) => item.status === 'failed')
  const uncertain = damaged.size > 0 && !anyFailure
  return {
    ...attempt,
    cases,
    ...(reviewCases ? { reviewCases } : {}),
    ...(uncertain ? { outcome: 'unknown' as const } : {}),
    ...(damaged.size
      ? {
          limits: [
            ...attempt.limits,
            'Há registros de teste que não puderam ser confirmados. Repita os casos afetados.',
          ],
        }
      : {}),
  }
}
