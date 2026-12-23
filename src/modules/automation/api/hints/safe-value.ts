import { redact, safeLabel } from '../../../../context/safety.js'
import type { Omission } from './types.js'

const sensitiveName =
  /password|passwd|passphrase|pwd|secret|token|credential|api[-_]?key|authorization|cookie|private[-_]?key|senha|segredo|cvv|cvc|(?:^|[_-])pin(?:$|[_-])/iu
const opaqueValue = /^[A-Za-z0-9+/=_-]{32,}$/u

/** Tell whether a field name suggests that its contents must not be published. */
export function isSensitiveName(name: string) {
  return sensitiveName.test(name)
}

function looksSecret(value: string) {
  if (redact(value) !== value) return true
  return opaqueValue.test(value) && /\d/u.test(value) && /[A-Za-z]/u.test(value)
}

/** Publish bounded source text, or say why it was withheld. */
export function publishText(
  field: string,
  value: string,
  max: number,
): { value: string; omitted: null } | { value: null; omitted: Omission } {
  if (isSensitiveName(field)) return { value: null, omitted: 'sensitive-field' }
  if (value.length > max) return { value: null, omitted: 'too-long' }
  if (looksSecret(value)) return { value: null, omitted: 'looks-secret' }
  return { value: safeLabel(value, max), omitted: null }
}
