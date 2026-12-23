import type { Requirement, RequirementProof } from '../model.js'
import type { ChangeState, ProofChange } from '../reports.js'
import { compareText } from '../view.js'
import { byLabel, type Claim, pairProofs, placeKey, type Slot } from './pairing.js'

interface Outcome {
  state: ChangeState
  reason: string
}

const DETAILS: Record<string, string> = {
  'same-proof': 'A mesma prova continua confirmada',
  'not-in-baseline': 'Prova que não existia na referência',
  'requirement-removed': 'Nenhum requisito atual exige esta prova',
  'comparison-not-found': 'A comparação exigida não aparece na execução atual',
  'became-optional': 'A prova obrigatória passou a ser opcional',
  'times-reduced': 'O requisito atual exige menos comparações',
  'fewer-comparisons': 'A execução atual fez menos comparações do que o exigido',
  'confirmations-reduced': 'A execução atual confirma menos comparações que a referência',
  'entity-dropped': 'A prova deixou de identificar a entidade',
  'entity-changed': 'A prova passou a identificar outra entidade',
  'expected-changed': 'O resultado esperado mudou',
  'baseline-not-proven': 'A referência não tinha esta prova confirmada',
}

const UNCONFIRMED = 'A prova correspondente não está confirmada na execução atual'

function outcome(state: ChangeState, reason: string): Outcome {
  return { state, reason }
}

function judge({ requirement, taken, ...claim }: Claim): Outcome {
  const unproven = taken.find(({ proof }) => proof.state !== 'proven')?.proof
  const gone = taken.some(
    ({ proof }) => proof.state === 'missing' && proof.reason === 'comparison-not-found',
  )
  if (gone && requirement.mandatory) return outcome('lost', 'comparison-not-found')
  if (claim.demoted) return outcome('weakened', 'became-optional')
  if (claim.need) return outcome('weakened', 'times-reduced')
  if (claim.proven && unproven?.reason === 'fewer-comparisons')
    return outcome('weakened', 'fewer-comparisons')
  if (unproven) return outcome('review', unproven.reason)
  if (!claim.proven) return outcome('review', 'baseline-not-proven')
  if (claim.covered < claim.confirmed) return outcome('weakened', 'confirmations-reduced')
  return outcome('preserved', 'same-proof')
}

function change(
  requirement: Requirement,
  { state, reason }: Outcome,
  carrier?: Requirement,
): ProofChange {
  return {
    state,
    requirement: requirement.id,
    rule: requirement.rule,
    mandatory: requirement.mandatory,
    reason,
    detail: DETAILS[reason] ?? UNCONFIRMED,
    ...(carrier && { carriedBy: carrier.id }),
  }
}

function matchedChange(claim: Claim) {
  const { requirement, taken } = claim
  const carrier = taken.find(
    (slot) => slot.requirement.id !== requirement.id || slot.requirement.case !== requirement.case,
  )
  return change(requirement, judge(claim), carrier?.requirement)
}

/** A requirement left at the same place, with another expected value or entity. */
function replacedChange({ requirement }: Claim, slots: Slot[]) {
  const place = placeKey(requirement)
  const candidates = slots.filter((slot) => !slot.used && placeKey(slot.requirement) === place)
  const slot = candidates.find((item) => item.requirement.id === requirement.id) ?? candidates[0]
  if (!slot) return change(requirement, outcome('lost', 'requirement-removed'))
  slot.used = true
  const { entity } = slot.requirement
  const carrier = slot.requirement.id === requirement.id ? undefined : slot.requirement
  if (requirement.entity !== undefined && entity === undefined)
    return change(requirement, outcome('weakened', 'entity-dropped'), carrier)
  const reason = requirement.entity === entity ? 'expected-changed' : 'entity-changed'
  return change(requirement, outcome('changed', reason), carrier)
}

/** Say what happened to every baseline proof and which current proofs are new. */
export function compareProofs(baseline: RequirementProof[], current: RequirementProof[]) {
  const { claims, slots } = pairProofs(baseline, current)
  const ordered = [...claims].sort((left, right) => byLabel(left.requirement, right.requirement))
  const matched = ordered.filter((claim) => claim.matched).map(matchedChange)
  const replaced = ordered
    .filter((claim) => !claim.matched)
    .map((claim) => replacedChange(claim, slots))
  const added = slots
    .filter(({ used }) => !used)
    .map(({ requirement }) => change(requirement, outcome('added', 'not-in-baseline')))
  return [...matched, ...replaced, ...added].sort(
    (left, right) =>
      compareText(left.rule, right.rule) ||
      compareText(left.requirement, right.requirement) ||
      compareText(left.state, right.state),
  )
}
