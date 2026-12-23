import { subjectKey } from '../../diagnostics/identity.js'
import type { Requirement, RequirementProof } from '../model.js'
import { compareText } from '../view.js'

/** A current requirement and how much of its demand no baseline proof has claimed yet. */
export interface Slot {
  requirement: Requirement
  proof: RequirementProof
  remaining: number
  used: boolean
}

/** A baseline requirement and what the current requirements gave to it. */
export interface Claim {
  requirement: Requirement
  proven: boolean
  /** Confirmed comparisons of the baseline that this requirement alone accounts for. */
  confirmed: number
  /** How many of them the current run still confirms. */
  covered: number
  need: number
  demoted: boolean
  taken: Slot[]
  /** Whether any current requirement has the same identity, even if already claimed. */
  matched: boolean
}

/** Where a proof is due: its identity without the expected value and the entity. */
export function placeKey({ rule, operation, condition, step, subject }: Requirement) {
  return JSON.stringify([rule, operation, condition, step, subjectKey(subject)])
}

/** What a proof compares. Case, requirement ID and file are deliberately left out. */
function identityKey(item: Requirement) {
  return JSON.stringify([placeKey(item), item.entity ?? null, item.expected])
}

/** Order requirements by rule and ID, whatever their order in the file. */
export function byLabel(left: Requirement, right: Requirement) {
  return compareText(left.rule, right.rule) || compareText(left.id, right.id)
}

/** Comparisons confirmed in every attempt. */
function confirmations({ attempts }: RequirementProof) {
  return attempts.length ? Math.min(...attempts.map(({ matches }) => matches)) : 0
}

// Equal requirements of one case and criterion read the same comparisons, which count only once.
function sourceKey(item: Requirement) {
  return JSON.stringify([item.case, item.criterion, identityKey(item)])
}

function budgets(proofs: RequirementProof[]) {
  const result = new Map<string, number>()
  for (const proof of proofs) {
    const key = sourceKey(proof.requirement)
    result.set(key, Math.max(result.get(key) ?? 0, confirmations(proof)))
  }
  return result
}

function claimsOf(proofs: RequirementProof[]): Claim[] {
  const proven = proofs.filter(({ state }) => state === 'proven')
  const left = budgets(proven)
  return proofs.map((proof) => {
    const { requirement, state } = proof
    const key = sourceKey(requirement)
    const confirmed = state === 'proven' ? Math.min(confirmations(proof), left.get(key) ?? 0) : 0
    left.set(key, (left.get(key) ?? 0) - confirmed)
    return {
      requirement,
      proven: state === 'proven',
      confirmed,
      covered: 0,
      need: requirement.times,
      demoted: false,
      taken: [],
      matched: false,
    }
  })
}

function take(claim: Claim, slot: Slot) {
  const amount = Math.min(claim.need, slot.remaining)
  if (!amount) return
  claim.need -= amount
  slot.remaining -= amount
  slot.used = true
  claim.taken.push(slot)
}

type Accepts = (claim: Claim, slot: Slot) => boolean

const sameId: Accepts = (claim, slot) => slot.requirement.id === claim.requirement.id
const asMandatory: Accepts = (claim, slot) =>
  !claim.requirement.mandatory || slot.requirement.mandatory

function allocate(claims: Claim[], slots: Slot[]) {
  const preferred = (claim: Claim) =>
    [...slots].sort(
      (left, right) =>
        Number(right.requirement.case === claim.requirement.case) -
        Number(left.requirement.case === claim.requirement.case),
    )
  const offer = (claim: Claim, accepts: Accepts) => {
    for (const slot of preferred(claim))
      if (accepts(claim, slot) && asMandatory(claim, slot)) take(claim, slot)
  }
  for (const accepts of [sameId, () => true]) for (const claim of claims) offer(claim, accepts)
  // What is left of a mandatory demand can only be met by an optional requirement.
  for (const claim of claims) demote(claim, slots)
}

function demote(claim: Claim, slots: Slot[]) {
  const missing = claim.need
  for (const slot of slots) take(claim, slot)
  claim.demoted = claim.need < missing
}

function cover(claims: Claim[], slots: Slot[]) {
  let pool = [...budgets(slots.map(({ proof }) => proof)).values()].reduce((a, b) => a + b, 0)
  for (const claim of claims) {
    claim.covered = Math.min(claim.confirmed, pool)
    pool -= claim.covered
  }
}

function grouped<T extends { requirement: Requirement }>(items: T[]) {
  const groups = new Map<string, T[]>()
  for (const item of items) {
    const key = identityKey(item.requirement)
    groups.set(key, [...(groups.get(key) ?? []), item])
  }
  return groups
}

/**
 * Match both sides as multisets of proof identities, so that one current comparison never stands
 * for two baseline proofs. Claims come back with mandatory requirements first.
 */
export function pairProofs(baseline: RequirementProof[], current: RequirementProof[]) {
  const ordered = [...baseline].sort(
    (left, right) =>
      Number(right.requirement.mandatory) - Number(left.requirement.mandatory) ||
      byLabel(left.requirement, right.requirement),
  )
  const slots: Slot[] = [...current]
    .sort((left, right) => byLabel(left.requirement, right.requirement))
    .map((proof) => ({
      requirement: proof.requirement,
      proof,
      remaining: proof.requirement.times,
      used: false,
    }))
  const claims = claimsOf(ordered)
  const available = grouped(slots)
  for (const [key, group] of grouped(claims)) {
    const candidates = available.get(key)
    if (!candidates) continue
    for (const claim of group) claim.matched = true
    allocate(group, candidates)
    cover(group, candidates)
  }
  return { claims, slots }
}
