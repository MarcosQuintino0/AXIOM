import type { ComparisonPin } from './pins.js'

/** Labels under which a suite publishes a proof of presence: the boolean and the state form. */
const PRESENT_SUFFIX = ' (presente)'
const STATE_SUFFIX = ' (estado)'

/** Field labels that may prove this matcher for this field. */
export function proofFields(field: string, matcher: ComparisonPin['matcher']) {
  if (matcher === 'equals') return [field]
  const proofs = [field + PRESENT_SUFFIX, field + STATE_SUFFIX]
  return matcher === 'present' ? [field, ...proofs] : proofs
}

/** Whether a label carries a presence proof. */
export function isPresenceLabel(label: string) {
  return label.endsWith(PRESENT_SUFFIX) || label.endsWith(STATE_SUFFIX)
}

/** What one captured proof states. Unreadable or unrelated values prove neither side. */
export function presenceValue(label: string, value: unknown) {
  if (label.endsWith(PRESENT_SUFFIX)) {
    if (value === true) return 'present'
    return value === false ? 'absent' : undefined
  }
  if (value === 'absent') return 'absent'
  return value === 'null' || value === 'value' ? 'present' : undefined
}

/** Presence proven by a matching reading; a plain comparison of the field only proves presence. */
export function presenceOf(label: string, field: string, actual: unknown) {
  if (label !== field) return presenceValue(label, actual)
  const missing =
    typeof actual === 'object' && actual !== null && 'kind' in actual && actual.kind === 'missing'
  return missing ? undefined : 'present'
}
