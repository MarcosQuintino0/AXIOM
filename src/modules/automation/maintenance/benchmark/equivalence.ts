import type { EntityReading, Reading } from '../../api/capture/runner/api-capture-model.js'
import { subjectKey } from '../../diagnostics/identity.js'
import type { AttemptEvidence, EvidenceRun } from '../model.js'

/** One comparison together with the attempt that made it, where its identities are bound. */
export interface LocatedReading {
  reading: Reading
  attempt: AttemptEvidence
}

const challenge = ({ attempt }: AttemptEvidence) => JSON.stringify([attempt.caseId, attempt.repeat])

/** Keep the attempt with the highest retry of each case and repeat. */
export function finalAttempts(run: EvidenceRun): Map<string, AttemptEvidence> {
  const found = new Map<string, AttemptEvidence>()
  for (const item of run.attempts) {
    const prior = found.get(challenge(item))
    if (!prior || item.attempt.retry > prior.attempt.retry) found.set(challenge(item), item)
  }
  return found
}

/** Every binding that the attempt gives to each alias. */
function bindings({ readings }: AttemptEvidence) {
  const found = new Map<string, EntityReading[]>()
  for (const { entity } of readings) {
    if (entity) found.set(entity.alias, [...(found.get(entity.alias) ?? []), entity])
  }
  return found
}

// An alias bound to different identities or fields cannot prove a relation.
const ambiguous = (bound: EntityReading[]) =>
  bound.some(({ expected, field }) => expected !== bound[0]?.expected || field !== bound[0].field)

// `id` in any case, a camelCase `Id` or `ID` suffix, or a `_id` or `-id` suffix in any case.
// A plain ending such as `paid`, `valid` or `void` is not an identity.
const IDENTITY_NAMES = [/^[Ii][Dd]$/u, /[a-z0-9](?:Id|ID)$/u, /[_-][Ii][Dd]$/u]

// A path such as `itens.0.id` or `itens.1.id (10)`.
const IDENTITY_PATH = /\.id(?: \([^()]+\))?$/u

const namesIdentity = (field: string, entity: EntityReading) =>
  field === entity.field || IDENTITY_NAMES.some((name) => name.test(field))

/**
 * Aliases that hold the expected value of a comparison on an identity-like field, each with its
 * binding. A value can equal an ID by chance, so other fields claim nothing. The result is `null`
 * when an ambiguous alias holds the value, because the relation cannot be proven.
 */
function claims({ reading, attempt }: LocatedReading): Map<string, EntityReading> | null {
  const { field } = reading.subject
  const found = new Map<string, EntityReading>()
  for (const [alias, bound] of bindings(attempt)) {
    const holder = bound.find(
      (entity) =>
        entity.expected === reading.expected &&
        (namesIdentity(field, entity) || IDENTITY_PATH.test(field)),
    )
    if (!holder) continue
    if (ambiguous(bound)) return null
    found.set(alias, holder)
  }
  return found
}

// A path only proves the identity of the entity that the comparison itself is bound to by `id`.
function proves({ reading }: LocatedReading, alias: string, claimed: EntityReading) {
  if (namesIdentity(reading.subject.field, claimed)) return true
  const own = reading.entity
  return own?.alias === alias && own.field === 'id' && own.expected === reading.expected
}

/**
 * Whether two comparisons expect the same value. Both must relate that value to the same aliases,
 * even when the literals are equal. Entity IDs are created by each run, so two different values are
 * equal only when some shared alias proves on both sides that the value is its identity.
 */
export function sameExpected(reference: LocatedReading, candidate: LocatedReading): boolean {
  const left = reference.reading.expected
  const right = candidate.reading.expected
  if (typeof left !== typeof right) return false
  const held = claims(reference)
  const others = claims(candidate)
  if (!held || !others || held.size !== others.size) return false
  if ([...held.keys()].some((alias) => !others.has(alias))) return false
  if (left === right) return true
  return [...held].some(([alias, entity]) => {
    const other = others.get(alias)
    return (
      other !== undefined && proves(reference, alias, entity) && proves(candidate, alias, other)
    )
  })
}

/** Whether two comparisons are bound to the same entity alias and field, or to none. */
export function sameBinding(left: Reading, right: Reading): boolean {
  return left.entity?.alias === right.entity?.alias && left.entity?.field === right.entity?.field
}

const confirmed = ({ entity }: Reading) => !entity || entity.actual === entity.expected

const shape = ({ criterion, subject, outcome }: Reading) =>
  JSON.stringify([criterion, subjectKey(subject), outcome])

/** Sorted phase and status of an attempt, one entry per occurrence and without times. */
export function phaseNames({ phases }: AttemptEvidence): string[] {
  return phases.map(({ phase, status }) => phase + ' ' + status).sort()
}

/** Codes of the differences between the final attempts of one case and repeat. */
function attemptDifferences(reference: AttemptEvidence, candidate: AttemptEvidence) {
  if (!reference.readings.length || !candidate.readings.length) return ['comparisons-missing']
  if (
    reference.readings.length !== candidate.readings.length ||
    reference.readings.some((item, index) => {
      const other = candidate.readings[index]
      return !other || shape(item) !== shape(other)
    })
  )
    return ['comparisons-differ']
  const codes: string[] = []
  if (JSON.stringify(phaseNames(reference)) !== JSON.stringify(phaseNames(candidate)))
    codes.push('phases-differ')
  for (const [index, reading] of reference.readings.entries()) {
    const other = candidate.readings[index]
    if (!other) continue
    const left = { reading, attempt: reference }
    if (!sameExpected(left, { reading: other, attempt: candidate })) codes.push('expected-differs')
    if (!sameBinding(reading, other) || !confirmed(reading) || !confirmed(other))
      codes.push('identity-differs')
  }
  return codes
}

/**
 * Compare the real readings of two executions. An empty list means equivalent. Each reason is a
 * stable code followed by the case ID, without observed values, expected values or entity IDs.
 */
export function compareRuns(reference: EvidenceRun, candidate: EvidenceRun): string[] {
  const left = finalAttempts(reference)
  const right = finalAttempts(candidate)
  if (!left.size && !right.size) return ['comparisons-missing']
  const reasons: string[] = []
  for (const key of new Set([...left.keys(), ...right.keys()])) {
    const first = left.get(key)
    const second = right.get(key)
    const codes = first && second ? attemptDifferences(first, second) : ['cases-differ']
    const caseId = (first ?? second)?.attempt.caseId
    reasons.push(...codes.map((code) => code + ': ' + caseId))
  }
  return [...new Set(reasons)].sort()
}
