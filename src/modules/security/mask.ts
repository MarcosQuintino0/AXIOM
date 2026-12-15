const KEY_VALUE =
  /((?:secret|passw(?:or)?d|senha|api[_-]?key|token|private[_-]?key|credential|authorization|bearer)[\w-]*["']?\s*[:=]\s*["']?)([^\s"'`,;)}]{6,})/gi
const KNOWN_FORMATS: readonly RegExp[] = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\bgh[pousr]_[A-Za-z0-9]{20,}\b/g,
  /\b(?:sk|rk|pk)_(?:live|test)_[A-Za-z0-9]{10,}\b/g,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}\b/g,
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{4,}\b/g,
]

/** Show only the beginning of a secret so a report proves its existence without leaking it. */
function maskValue(value: string): string {
  if (value.includes('-----BEGIN')) return '-----BEGIN … (chave privada mascarada)'
  const visible = Math.min(4, Math.floor(value.length / 4))
  return value.slice(0, visible) + '…****'
}

/** Mask secrets in free text: known token formats and values assigned to secret-like names. */
export function maskSecrets(text: string): string {
  let result = text.replace(
    KEY_VALUE,
    (_match, name: string, value: string) => name + maskValue(value),
  )
  for (const format of KNOWN_FORMATS) result = result.replace(format, (found) => maskValue(found))
  return result
}
