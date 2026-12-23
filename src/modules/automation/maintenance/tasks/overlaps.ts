// The identity key holds an expected value and must never be written to a report.
import { identityKey } from '../compare/pairing.js'
import type { Requirement } from '../model.js'
import { compareText } from '../view.js'
import type { CaseFacts } from './case-facts.js'

export interface Shared {
  cases: string[]
  requirements: Requirement[]
}

/** Requirements that compare the same thing in two or more cases. */
export function sharedProofs(facts: Map<string, CaseFacts>): Shared[] {
  const groups = new Map<string, Requirement[]>()
  for (const item of [...facts.values()].flatMap((fact) => fact.requirements)) {
    const key = identityKey(item)
    const group = groups.get(key)
    if (group) group.push(item)
    else groups.set(key, [item])
  }
  return [...groups.values()]
    .map((items) => ({
      cases: [...new Set(items.map((item) => item.case))].sort(compareText),
      requirements: [...items].sort((a, b) => compareText(a.id, b.id)),
    }))
    .filter(({ cases }) => cases.length > 1)
    .sort((a, b) => compareText(a.requirements[0]?.id ?? '', b.requirements[0]?.id ?? ''))
}

/** Cases that require exactly the same proofs, with the same number of comparisons. */
export interface Profile {
  cases: string[]
  proofs: Map<string, number>
}

function profiles(facts: Map<string, CaseFacts>): Profile[] {
  const found = new Map<string, Profile>()
  for (const fact of facts.values()) {
    if (!fact.requirements.length) continue
    const proofs = new Map<string, number>()
    for (const item of fact.requirements) {
      const key = identityKey(item)
      proofs.set(key, Math.max(proofs.get(key) ?? 0, item.times))
    }
    const signature = JSON.stringify([...proofs].sort(([a], [b]) => compareText(a, b)))
    const profile = found.get(signature)
    if (profile) profile.cases.push(fact.id)
    else found.set(signature, { cases: [fact.id], proofs })
  }
  return [...found.values()]
}

const covers = (larger: Profile, smaller: Profile) =>
  [...smaller.proofs].every(([key, times]) => (larger.proofs.get(key) ?? 0) >= times)

function postings(all: Profile[]) {
  const found = new Map<string, Profile[]>()
  for (const profile of all)
    for (const key of profile.proofs.keys()) {
      const list = found.get(key)
      if (list) list.push(profile)
      else found.set(key, [profile])
    }
  return found
}

export interface Containment {
  smaller: Profile
  larger: Profile[]
}

/**
 * Find equal and contained proof sets. Only profiles that hold the rarest proof of the smaller one
 * are compared, and the number of comparisons is capped: what was not compared is counted.
 */
export function containments(facts: Map<string, CaseFacts>, limit: number) {
  const all = profiles(facts)
  const index = postings(all)
  let left = limit
  let skipped = 0
  const contained: Containment[] = []
  for (const smaller of all) {
    const lists = [...smaller.proofs.keys()].map((key) => index.get(key) ?? [])
    const rarest = lists.reduce((a, b) => (b.length < a.length ? b : a))
    if (rarest.length > left) {
      skipped += 1
      continue
    }
    left -= rarest.length
    const larger = rarest.filter((other) => other !== smaller && covers(other, smaller))
    if (larger.length) contained.push({ smaller, larger })
  }
  return { equal: all.filter(({ cases }) => cases.length > 1), contained, skipped }
}
