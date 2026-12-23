import type { Requirement, RequirementProof } from '../model.js'
import type { ChangeState, ProofChange } from '../reports.js'
import { compareText } from '../view.js'
import { byLabel, type Claim, pairProofs, placeKey, removedMark, type Slot } from './pairing.js'

interface Outcome {
  state: ChangeState
  reason: string
  detail?: string
}

/** A change and the current requirement that carries its proof, which reports never expose. */
export interface Compared {
  change: ProofChange
  carrier?: Requirement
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
  'criticality-removed': 'A prova deixou de ser marcada como crítica',
  'protection-removed': 'A proteção de regressão foi removida ou trocada',
}

/** Ways a run stops doing a critical comparison without failing it, from the strictest. */
const SWAPS = [
  {
    reason: 'expectation-differs',
    state: 'changed',
    detail: 'A execução aprovada comparou a prova crítica com outro resultado esperado',
  },
  { reason: 'comparison-not-found', state: 'lost', detail: undefined },
  ...(['case-not-planned', 'attempt-skipped', 'attempt-not-reported'] as const).map((reason) => ({
    reason,
    state: 'lost' as const,
    detail: 'A execução atual deixou de rodar o caso da prova crítica',
  })),
  {
    reason: 'phase-not-recorded',
    state: 'weakened',
    detail: 'A execução aprovada não registrou a etapa da prova crítica',
  },
  {
    reason: 'entity-inconsistent',
    state: 'weakened',
    detail: 'A execução aprovada usou identidades diferentes na entidade da prova crítica',
  },
  {
    reason: 'criterion-differs',
    state: 'weakened',
    detail: 'A execução aprovada comparou a prova crítica com outro critério',
  },
  {
    reason: 'entity-unproven',
    state: 'weakened',
    detail: 'A execução aprovada não confirmou a entidade da prova crítica',
  },
] as const

const UNCONFIRMED = 'A prova correspondente não está confirmada na execução atual'

function outcome(state: ChangeState, reason: string, detail?: string): Outcome {
  return { state, reason, ...(detail !== undefined && { detail }) }
}

/** A critical proof that was confirmed and that a green current run no longer compares. */
function swapped({ requirement, proven, taken }: Claim) {
  if (!requirement.critical || !proven) return undefined
  const reasons = new Set(
    taken
      .filter(({ proof }) => proof.reason !== 'evidence-of-other-revision')
      .flatMap(({ proof }) => [proof.reason, ...proof.attempts.map(({ reason }) => reason)]),
  )
  const found = SWAPS.find(({ reason }) => reasons.has(reason))
  return found && outcome(found.state, found.reason, found.detail)
}

/** What the current requirements no longer demand, whatever the current run shows. */
function reduced({ requirement, taken, demoted, need }: Claim) {
  const marks = taken.map((slot) => removedMark(requirement, slot.requirement))
  const mark =
    marks.find((item) => item === 'criticality-removed') ?? marks.find((item) => item !== undefined)
  if (mark) return outcome('weakened', mark)
  if (demoted) return outcome('weakened', 'became-optional')
  return need ? outcome('weakened', 'times-reduced') : undefined
}

/** What the current run confirms of a demand that the current requirements kept. */
function confirmed({ proven, taken, covered, confirmed: before }: Claim): Outcome {
  const unproven = taken.find(({ proof }) => proof.state !== 'proven')?.proof
  if (proven && unproven?.reason === 'fewer-comparisons')
    return outcome('weakened', 'fewer-comparisons')
  if (unproven) return outcome('review', unproven.reason)
  if (!proven) return outcome('review', 'baseline-not-proven')
  if (covered < before) return outcome('weakened', 'confirmations-reduced')
  return outcome('preserved', 'same-proof')
}

function judge(claim: Claim): Outcome {
  const swap = swapped(claim)
  if (swap) return swap
  const gone = claim.taken.some(
    ({ proof }) => proof.state === 'missing' && proof.reason === 'comparison-not-found',
  )
  if (gone && claim.requirement.mandatory) return outcome('lost', 'comparison-not-found')
  return reduced(claim) ?? confirmed(claim)
}

function change(
  requirement: Requirement,
  { state, reason, detail }: Outcome,
  carrier?: Requirement,
): ProofChange {
  return {
    state,
    requirement: requirement.id,
    rule: requirement.rule,
    mandatory: requirement.mandatory,
    reason,
    detail: detail ?? DETAILS[reason] ?? UNCONFIRMED,
    ...(carrier && { carriedBy: carrier.id }),
    ...(state !== 'added' && requirement.critical && { critical: requirement.critical }),
  }
}

function matchedChange(claim: Claim): Compared {
  const { requirement, taken } = claim
  const carrier = taken.find(
    (slot) => slot.requirement.id !== requirement.id || slot.requirement.case !== requirement.case,
  )
  return { change: change(requirement, judge(claim), carrier?.requirement) }
}

function replacement(before: Requirement, after: Requirement): Outcome {
  const dropped = before.entity !== undefined && after.entity === undefined
  const reason = dropped
    ? 'entity-dropped'
    : before.entity === after.entity
      ? 'expected-changed'
      : 'entity-changed'
  const state = dropped ? 'weakened' : 'changed'
  // The decision about the new value also releases these reductions, so the reviewer must see all.
  const reductions = [
    removedMark(before, after),
    before.mandatory && !after.mandatory && 'became-optional',
    after.times < before.times && 'times-reduced',
  ].filter((item) => typeof item === 'string')
  const detail = [reason, ...reductions].map((item) => DETAILS[item]).join('. ')
  return outcome(state, reason, detail)
}

/** A current requirement that no claim took and that is due at the same place. */
function freeSlot(requirement: Requirement, slots: Slot[]) {
  const place = placeKey(requirement)
  const candidates = slots.filter((slot) => !slot.used && placeKey(slot.requirement) === place)
  return candidates.find((item) => item.requirement.id === requirement.id) ?? candidates[0]
}

/** A requirement left at the same place, with another expected value or entity. */
function replacedChange({ requirement, rewrite }: Claim, slots: Slot[]): Compared {
  const slot = rewrite ?? freeSlot(requirement, slots)
  if (!slot) return { change: change(requirement, outcome('lost', 'requirement-removed')) }
  slot.used = true
  const carrier = slot.requirement
  const renamed = carrier.id === requirement.id ? undefined : carrier
  return { change: change(requirement, replacement(requirement, carrier), renamed), carrier }
}

/** Say what happened to every baseline proof and which current proofs are new. */
export function compareProofs(
  baseline: RequirementProof[],
  current: RequirementProof[],
): Compared[] {
  const { claims, slots } = pairProofs(baseline, current)
  const ordered = [...claims].sort((left, right) => byLabel(left.requirement, right.requirement))
  const matched = ordered.filter((claim) => claim.matched).map(matchedChange)
  const replaced = ordered
    .filter((claim) => !claim.matched)
    .map((claim) => replacedChange(claim, slots))
  const added = slots
    .filter(({ used }) => !used)
    .map(({ requirement }) => ({
      change: change(requirement, outcome('added', 'not-in-baseline')),
    }))
  return [...matched, ...replaced, ...added].sort(
    ({ change: left }, { change: right }) =>
      compareText(left.rule, right.rule) ||
      compareText(left.requirement, right.requirement) ||
      compareText(left.state, right.state),
  )
}
