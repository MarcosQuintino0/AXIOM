import { refusedBy } from '../compare/approvals.js'
import { placeKey } from '../compare/pairing.js'
import type {
  MaintenanceContext,
  MaintenanceFinding,
  ProofApproval,
  Requirement,
} from '../model.js'

/** A baseline protection that no current requirement keeps, and the decision that releases it. */
interface Loss {
  requirement: Requirement
  kind: ProofApproval['kind']
}

type Matches = (before: Requirement, after: Requirement) => boolean

// Substance of a protection. ID, case, criterion and title may be renamed freely.
function protectionKey(item: Requirement) {
  return JSON.stringify([item.protects, placeKey(item), item.entity ?? null, item.expected])
}

const sameSubstance: Matches = (before, after) => protectionKey(before) === protectionKey(after)

const preserves: Matches = (before, after) =>
  sameSubstance(before, after) &&
  after.times >= before.times &&
  (!before.mandatory || after.mandatory)

const samePlace: Matches = (before, after) =>
  before.protects === after.protects && placeKey(before) === placeKey(after)

/** Take one current requirement for a baseline one, preferring the same ID. */
function claim(pool: Requirement[], before: Requirement, matches: Matches) {
  const candidates = pool.filter((after) => matches(before, after))
  const found = candidates.find(({ id }) => id === before.id) ?? candidates[0]
  if (found) pool.splice(pool.indexOf(found), 1)
  return found
}

/** The same kind of decision that the proof comparison asks for this change. */
function kindOf(before: Requirement, after: Requirement | undefined): ProofApproval['kind'] {
  if (!after) return 'removed'
  return before.entity !== undefined && after.entity === undefined ? 'weakened' : 'changed'
}

/** Match both sides as multisets, so that one current requirement keeps only one protection. */
function losses(baseline: Requirement[], current: Requirement[]): Loss[] {
  const pool = [...current]
  const guarded = baseline.filter(({ protects }) => protects !== undefined)
  // Match the strongest obligations first so that weaker copies cannot take their place.
  guarded.sort((a, b) => Number(b.mandatory) - Number(a.mandatory) || b.times - a.times)
  const remaining = guarded.filter(
    (before) =>
      !claim(
        pool,
        before,
        (a, b) =>
          a.id === b.id &&
          a.times === b.times &&
          a.mandatory === b.mandatory &&
          sameSubstance(a, b),
      ),
  )
  const unkept = remaining.filter((before) => !claim(pool, before, preserves))
  return unkept.map((requirement) => {
    // An equal requirement remains, claimed by another protection: fewer proofs, not none.
    if (current.some((after) => sameSubstance(requirement, after)))
      return { requirement, kind: 'weakened' }
    return { requirement, kind: kindOf(requirement, claim(pool, requirement, samePlace)) }
  })
}

function released(context: MaintenanceContext, { requirement, kind }: Loss) {
  const change = { rule: requirement.rule, requirement: requirement.id }
  return context.approvals.some(
    (item) =>
      item.requirement === requirement.id &&
      item.kind === kind &&
      !refusedBy(context, item, change),
  )
}

/** Protections of the baseline that no current requirement keeps and no reviewer released. */
export function removedProtections(context: MaintenanceContext): MaintenanceFinding[] {
  const { baseline, requirements } = context
  if (!baseline) return []
  return losses(baseline.requirements.requirements, requirements.requirements)
    .filter((loss) => !released(context, loss))
    .map(({ requirement }) => ({
      severity: 'blocker',
      code: 'protected-requirement-removed',
      message:
        'Uma proteção de regressão foi removida, alterada ou enfraquecida sem aprovação independente',
      rule: requirement.rule,
      requirement: requirement.id,
    }))
}
