import type { Family } from '../../risk/families.js'
import { FAMILY_IDS } from '../../risk/families.js'
import type { planRisk } from '../../risk/plan.js'
import type { ProofState, Requirement } from '../model.js'
import type { CellStatus, FamilyCell } from './model.js'

type Assessment = ReturnType<typeof planRisk>['operations'][number]
type Row = Assessment['families'][number]

interface Proven {
  item: Requirement
  state: ProofState
}

/** A failure speaks first, then doubt, then whatever a mandatory proof still lacks. */
function fromProofs(proofs: Proven[]): CellStatus {
  if (proofs.some(({ state }) => state === 'failed')) return 'failed'
  const mandatory = proofs.filter(({ item }) => item.mandatory)
  const states = (mandatory.length ? mandatory : proofs).map(({ state }) => state)
  if (states.includes('doubtful')) return 'doubtful'
  return states.every((state) => state === 'proven') ? 'proven' : 'gap'
}

/** Without a requirement, a declaration in the risk file is never a proof. */
function fromPlan(row: Row): CellStatus {
  if ('review' in row) return 'gap'
  if (row.status === 'covered') return 'declared'
  if (row.status === 'justified') return 'not-applicable'
  return row.status === 'recommended' ? 'recommended' : 'gap'
}

function cell(family: Family, proofs: Proven[], assessments: Assessment[]): FamilyCell | undefined {
  const rows = assessments.flatMap((item) => item.families.filter((row) => row.id === family))
  // Several risk entries of one endpoint: the mandatory and contested one is the one to show.
  const row = rows.find((item) => 'review' in item) ?? rows.find((item) => item.required) ?? rows[0]
  const requirements = proofs.map(({ item }) => item.id).sort()
  const base = { family, requirements, reason: row && 'reason' in row ? row.reason : null }
  const contested = row !== undefined && 'review' in row
  if (proofs.length) return { ...base, status: fromProofs(proofs), contested }
  if (!assessments.length) return { ...base, status: 'not-assessed', contested }
  return row ? { ...base, status: fromPlan(row), contested } : undefined
}

/** One cell per family that matters to the operation; unrelated families are left out. */
export function familyCells(
  columns: Family[],
  proofs: Proven[],
  assessments: Assessment[],
): FamilyCell[] {
  return columns.flatMap(
    (family) =>
      cell(
        family,
        proofs.filter(({ item }) => item.family === family),
        assessments,
      ) ?? [],
  )
}

/** Families that the risk plan or any requirement mentions, in table order. */
export function familyColumns(assessments: Assessment[], requirements: Requirement[]): Family[] {
  const used = new Set<Family>([
    ...assessments.flatMap((item) => item.families.map((row) => row.id)),
    ...requirements.map((item) => item.family),
  ])
  return FAMILY_IDS.filter((family) => used.has(family))
}
