import { requireThat as check } from '../../../core/shared/assertions.js'
import { subjectKey } from '../diagnostics/identity.js'
import { placeKey } from './compare/pairing.js'
import type { Requirement } from './model.js'

/** Everything a reading is matched by, except the entity. The expected value keeps its type. */
function readingKey({ case: caseId, criterion, subject, expected }: Requirement) {
  return JSON.stringify([caseId, criterion, subjectKey(subject), expected])
}

function checkPair(distinct: boolean, first: Requirement, second: Requirement) {
  const [left, right] = [first.id, second.id].sort()
  check(
    !distinct,
    `requirements file is ambiguous: ${left} and ${right} read the same comparison ` +
      'for different proofs; give each condition its own criterion (or declare the entity)',
  )
}

/** An omitted entity accepts every reading, so it cannot live next to a declared one. */
function refuseMixedScopes(group: Requirement[]) {
  const omitted = group.find(({ entity }) => entity === undefined)
  const declared = group.find(({ entity }) => entity !== undefined)
  if (omitted && declared) checkPair(true, declared, omitted)
}

/** Requirements of one entity share their readings only as duplicates of the same proof. */
function refuseDistinctPlaces(group: Requirement[]) {
  const seen = new Map<string | undefined, Requirement>()
  for (const item of group) {
    const first = seen.get(item.entity)
    if (!first) seen.set(item.entity, item)
    else checkPair(placeKey(first) !== placeKey(item), first, item)
  }
}

/**
 * Refuse requirements that one single reading would satisfy for distinct proofs: nothing in the
 * evidence says which of them it belongs to, however many readings there are.
 */
export function refuseAmbiguousReadings(requirements: Requirement[]) {
  const groups = new Map<string, Requirement[]>()
  for (const item of requirements) {
    const key = readingKey(item)
    const group = groups.get(key)
    if (group) group.push(item)
    else groups.set(key, [item])
  }
  for (const group of groups.values()) {
    refuseMixedScopes(group)
    refuseDistinctPlaces(group)
  }
}
