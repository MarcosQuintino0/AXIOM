import { refusedBy } from '../compare/approvals.js'
import { byLabel, identityKey, placeKey, removedMark, rewrites } from '../compare/pairing.js'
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
  /** Current requirement that replaced the proof with another expected value or entity. */
  carrier?: Requirement
  /** The baseline ID and its protection are gone, so a removal decision covers the loss too. */
  removable?: boolean
}

type Matches = (before: Requirement, after: Requirement) => boolean

// Substance of a protection. ID, case, criterion and title may be renamed freely.
const sameProof: Matches = (before, after) => identityKey(before) === identityKey(after)

const sameSubstance: Matches = (before, after) =>
  sameProof(before, after) && !removedMark(before, after)

const preserves: Matches = (before, after) =>
  sameSubstance(before, after) &&
  after.times >= before.times &&
  (!before.mandatory || after.mandatory)

const unchanged: Matches = (before, after) =>
  before.id === after.id &&
  before.times === after.times &&
  before.mandatory === after.mandatory &&
  sameSubstance(before, after)

/** Take one current requirement for a baseline one, preferring the same ID. */
function claim(pool: Requirement[], before: Requirement, matches: Matches) {
  const candidates = pool.filter((after) => matches(before, after))
  const found = candidates.find(({ id }) => id === before.id) ?? candidates[0]
  if (found) pool.splice(pool.indexOf(found), 1)
  return found
}

/** The same kind of decision that the proof comparison asks for this change. */
function replaced(requirement: Requirement, carrier: Requirement | undefined): Loss {
  if (!carrier) return { requirement, kind: 'removed' }
  const dropped = requirement.entity !== undefined && carrier.entity === undefined
  return { requirement, kind: dropped ? 'weakened' : 'changed', carrier }
}

/** Find what took the place of a lost proof, ignoring what still carries another baseline one. */
function loss(
  requirement: Requirement,
  pool: Requirement[],
  baseline: Requirement[],
  current: Requirement[],
): Loss {
  // An equal requirement remains, unmarked or claimed by another protection.
  const equals = current.filter((after) => sameProof(requirement, after))
  if (equals.length) {
    const gone =
      !requirement.critical &&
      !current.some(({ id }) => id === requirement.id) &&
      !equals.some((after) => sameSubstance(requirement, after))
    return { requirement, kind: 'weakened', removable: gone }
  }
  const atPlace: Matches = (before, after) =>
    placeKey(before) === placeKey(after) &&
    !baseline.some((other) => other !== before && sameProof(other, after))
  return replaced(requirement, claim(pool, requirement, atPlace))
}

/** Match both sides as multisets, so that one current requirement keeps only one protection. */
function losses(baseline: Requirement[], current: Requirement[]): Loss[] {
  const changed = rewrites(baseline, current)
  const reserved = new Set(changed.values())
  const available = current.filter((item) => !reserved.has(item))
  const pool = [...available].sort(byLabel)
  const guarded = baseline.filter(({ protects, critical }) => critical || protects !== undefined)
  // Match the strongest obligations first so that weaker copies cannot take their place.
  guarded.sort(
    (a, b) =>
      Number(b.mandatory) - Number(a.mandatory) ||
      Number(b.critical ?? false) - Number(a.critical ?? false) ||
      b.times - a.times ||
      byLabel(a, b),
  )
  const lossesByChange = [...changed].map(([before, after]) => replaced(before, after))
  const rest = guarded.filter((before) => !changed.has(before))
  const remaining = rest.filter((before) => !claim(pool, before, unchanged))
  const unkept = remaining.filter((before) => !claim(pool, before, preserves))
  return [...lossesByChange, ...unkept.map((before) => loss(before, pool, baseline, available))]
}

function released(context: MaintenanceContext, { requirement, kind, carrier, removable }: Loss) {
  const change = { rule: requirement.rule, requirement: requirement.id }
  return context.approvals.some(
    (item) =>
      item.requirement === requirement.id &&
      (item.kind === kind || (removable && item.kind === 'removed')) &&
      !refusedBy(context, item, change, carrier),
  )
}

function message({ protects }: Requirement) {
  const subject = protects === undefined ? 'Uma prova crítica' : 'Uma proteção de regressão'
  return subject + ' foi removida, alterada ou enfraquecida sem aprovação independente'
}

/**
 * Protections and critical proofs of the baseline that no current requirement keeps and no
 * reviewer released.
 */
export function removedProtections(context: MaintenanceContext): MaintenanceFinding[] {
  const { baseline, requirements } = context
  if (!baseline) return []
  return losses(baseline.requirements.requirements, requirements.requirements)
    .filter((item) => !released(context, item))
    .map(({ requirement }) => ({
      severity: 'blocker',
      code: 'protected-requirement-removed',
      message: message(requirement),
      rule: requirement.rule,
      requirement: requirement.id,
    }))
}
