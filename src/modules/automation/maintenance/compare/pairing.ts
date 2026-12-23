import { subjectKey } from '../../diagnostics/identity.js'
import { expectationKey } from '../expectation.js'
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
  /** Current requirement that rewrote this critical proof, reserved for this claim alone. */
  rewrite?: Slot
}

/** Where a proof is due: its identity without the expected value and the entity. */
export function placeKey({ rule, operation, condition, step, subject }: Requirement) {
  return JSON.stringify([rule, operation, condition, step, subjectKey(subject)])
}

/** What a proof compares. Case, requirement ID and file are deliberately left out. */
export function identityKey(item: Requirement) {
  return JSON.stringify([placeKey(item), item.entity ?? null, expectationKey(item)])
}

/** The mark of a baseline requirement that a current carrier of its proof no longer has. */
export function removedMark(before: Requirement, after: Requirement) {
  if (before.critical && !after.critical) return 'criticality-removed'
  if (before.protects !== undefined && after.protects !== before.protects)
    return 'protection-removed'
  return undefined
}

/**
 * The current requirement that kept the ID and place of a critical one but compares something
 * else. Another requirement holding the old value does not hide this rewrite.
 */
function rewritten(before: Requirement, current: Requirement[]) {
  if (!before.critical) return undefined
  return current.find(
    (after) =>
      after.id === before.id &&
      placeKey(after) === placeKey(before) &&
      identityKey(after) !== identityKey(before),
  )
}

/** Order requirements by rule and ID, whatever their order in the file. */
export function byLabel(left: Requirement, right: Requirement) {
  return compareText(left.rule, right.rule) || compareText(left.id, right.id)
}

function mandatoryFirst(left: Requirement, right: Requirement) {
  return Number(right.mandatory) - Number(left.mandatory) || byLabel(left, right)
}

function caseKey(item: Requirement) {
  return JSON.stringify([item.case, identityKey(item)])
}

/** A current requirement of the same case and place that the baseline did not already have. */
function caseRewrite(before: Requirement, free: Requirement[], known: Set<string>) {
  return free.find(
    (after) =>
      after.case === before.case &&
      placeKey(after) === placeKey(before) &&
      !known.has(caseKey(after)),
  )
}

/**
 * Baseline requirements whose proof stays in the same case. The demand of a current requirement
 * counts only once, for its own ID first, so that an equal twin hides no rewrite.
 */
function keptInCase(baseline: Requirement[], current: Requirement[]) {
  const left = new Map(current.map((item) => [item, item.times]))
  const kept = new Set<Requirement>()
  const keep = (before: Requirement, sameId: boolean) => {
    let need = before.times
    for (const [after, amount] of left) {
      const taken = Math.min(need, amount)
      if (!taken || caseKey(after) !== caseKey(before)) continue
      if (sameId && after.id !== before.id) continue
      left.set(after, amount - taken)
      need -= taken
      kept.add(before)
    }
  }
  for (const before of baseline) keep(before, true)
  for (const before of baseline) if (!kept.has(before)) keep(before, false)
  return kept
}

/**
 * The current requirement that rewrote each critical baseline one. Rewrites that kept the ID are
 * reserved first, then those that kept only the case and place, so that a new ID or an exchange of
 * cases hides no new expectation. One current requirement serves one baseline requirement,
 * whatever the input order.
 */
export function rewrites(baseline: Requirement[], current: Requirement[]) {
  const result = new Map<Requirement, Requirement>()
  const candidates = [...current].sort(byLabel)
  const free = new Set(candidates)
  const reserve = (before: Requirement, after: Requirement | undefined) => {
    if (!after) return
    result.set(before, after)
    free.delete(after)
  }
  const critical = baseline.filter((item) => item.critical).sort(mandatoryFirst)
  for (const before of critical) reserve(before, rewritten(before, candidates))
  const known = new Set(baseline.map(caseKey))
  const others = baseline.filter((item) => !result.has(item)).sort(mandatoryFirst)
  const kept = keptInCase(others, [...free])
  for (const before of critical)
    if (!result.has(before) && !kept.has(before))
      reserve(before, caseRewrite(before, [...free], known))
  return result
}

/** Take the slot of every rewrite out of the allocation, before any claim can consume it. */
function reserveRewrites(claims: Claim[], slots: Slot[]) {
  const carriers = rewrites(
    claims.map(({ requirement }) => requirement),
    slots.map(({ requirement }) => requirement),
  )
  for (const claim of claims) {
    const carrier = carriers.get(claim.requirement)
    const slot = slots.find(({ requirement }) => requirement === carrier)
    if (!slot) continue
    slot.used = true
    claim.rewrite = slot
  }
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

const keepsMarks: Accepts = (claim, slot) => !removedMark(claim.requirement, slot.requirement)

/** Marked claims first take the slots that keep their marks, so that an equal twin hides nothing. */
function markedOffer(claims: Claim[], accepts: Accepts): Accepts {
  const owned = new Set(
    claims.filter((item) => item.requirement.mandatory).map((item) => item.requirement.id),
  )
  return (claim, slot) =>
    accepts(claim, slot) &&
    keepsMarks(claim, slot) &&
    (claim.requirement.mandatory || !owned.has(slot.requirement.id))
}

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
  const marked = claims.filter(
    ({ requirement }) => requirement.critical || requirement.protects !== undefined,
  )
  for (const accepts of [sameId, () => true])
    for (const claim of marked) offer(claim, markedOffer(claims, accepts))
  for (const accepts of [sameId, () => true]) for (const claim of claims) offer(claim, accepts)
  // What is left of a mandatory demand can only be met by an optional requirement.
  for (const claim of claims) demote(claim, slots)
}

function demote(claim: Claim, slots: Slot[]) {
  const missing = claim.need
  const marksFirst = [...slots].sort(
    (left, right) => Number(keepsMarks(claim, right)) - Number(keepsMarks(claim, left)),
  )
  for (const slot of marksFirst) take(claim, slot)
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
  const ordered = [...baseline].sort((left, right) =>
    mandatoryFirst(left.requirement, right.requirement),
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
  reserveRewrites(claims, slots)
  const available = grouped(slots.filter(({ used }) => !used))
  for (const [key, group] of grouped(claims.filter(({ rewrite }) => !rewrite))) {
    const candidates = available.get(key)
    if (!candidates) continue
    for (const claim of group) claim.matched = true
    allocate(group, candidates)
    cover(group, candidates)
  }
  return { claims, slots }
}
