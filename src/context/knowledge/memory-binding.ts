import { productKey } from './memory-parse.js'
import type { BindingGap, ComponentVersion, MemoryCheck, MemoryFact } from './memory-types.js'

function sourceGaps(fact: MemoryFact, confirmation: MemoryCheck): BindingGap[] {
  const gaps: BindingGap[] = []
  if (confirmation.source.kind === 'ticket') gaps.push('ticket-source')
  if (confirmation.source.id === fact.source.id) gaps.push('same-source')
  if (confirmation.checkedOn < fact.validFrom) gaps.push('predates-fact')
  return gaps
}

function covers(verified: ComponentVersion[], pins: ComponentVersion[]) {
  return pins.every((pin) =>
    verified.some((component) => component.id === pin.id && component.version === pin.version),
  )
}

function subjectGaps(fact: MemoryFact, confirmation: MemoryCheck): BindingGap[] {
  const { subject } = confirmation
  if (!subject) return ['unbound']
  const gaps: BindingGap[] = []
  if (productKey(subject.product) !== productKey(fact.product)) gaps.push('product')
  if (subject.delivery !== fact.delivery) gaps.push('delivery')
  if (!covers(subject.components, [fact.component, ...(fact.dependsOn ?? [])]))
    gaps.push('component')
  const claim = fact.claim
  if (!claim || subject.claim.key !== claim.key || subject.claim.value !== claim.value)
    gaps.push('claim')
  return gaps
}

/**
 * List every reason a check cannot confirm a fact. A check confirms only when it comes from
 * another, non-ticket source, is not dated before the fact's validity, and its subject names the
 * same organization, scope and product, the same delivery, every pinned component at the pinned
 * version, and the same claim key and value. Matching dates alone never bind a check to a fact.
 *
 * @example
 * confirmationGaps(fact, { source: { id: 'suite-a', kind: 'test', revision: 'r7' },
 *   checkedOn: '2026-12-10', evidence: '<sha256>', subject: { product: fact.product,
 *   delivery: 'd-08', components: [{ id: 'api', version: '2.0' }],
 *   claim: { key: 'fee', value: '5%' } } }) // [] when everything matches
 */
export function confirmationGaps(fact: MemoryFact, confirmation: MemoryCheck): BindingGap[] {
  return [...sourceGaps(fact, confirmation), ...subjectGaps(fact, confirmation)]
}

/**
 * A confirmation is independent and bound when {@link confirmationGaps} finds nothing.
 * Tickets are history; they never confirm a rule, not even another ticket's.
 */
export function isIndependent(fact: MemoryFact, confirmation: MemoryCheck): boolean {
  return confirmationGaps(fact, confirmation).length === 0
}
