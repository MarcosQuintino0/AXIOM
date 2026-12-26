import { redact } from '../../../context/safety.js'

/** Shown in the place of what was hidden. */
export const hidden = '[dado oculto]'

/** Personal data that never belongs to a synthetic sale. Telephones of the catalog are allowed. */
const personal: readonly RegExp[] = [
  /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g,
  /\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g,
  /\b\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}\b/g,
  /\b(?:\d[ -]?){12,18}\d\b/g,
]
const named = /((?:senha|credencial|chave de acesso)["']?\s*[:=]\s*)[^\s,;]+/gi
/** Folders of the machine, which would tell who is using it. */
const localPath = /(?:\b[a-z]:[\\/]|\/(?:home|users)\/)[^\s"'<>|]*/gi

/**
 * Hide credentials, personal data and local folders from free text. Every text of a proof goes
 * through it, and no setting turns it off.
 */
export function protect(text: string): string {
  let safe = redact(text).replaceAll('[REDACTED]', hidden).replace(named, `$1${hidden}`)
  for (const pattern of [...personal, localPath]) safe = safe.replace(pattern, hidden)
  return safe
}
