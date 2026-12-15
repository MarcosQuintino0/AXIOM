const NAMES =
  '(?:secret|passw(?:or)?d|senha|api[_-]?key|apikey|access[_-]?token|token|private[_-]?key|credential|signature)'
/** `name = value`, `name: value` and the same inside escaped JSON strings. */
const KEY_VALUE = new RegExp(
  '(' + NAMES + '[\\w-]*\\\\?["\']?\\s*[:=]\\s*\\\\?["\']?)([^\\s"\'`,;)}&\\\\]{3,})',
  'gi',
)
const BEARER = /\b(Bearer|Basic|Token)(\s+)([A-Za-z0-9._~+/=-]{8,})/gi
const RAW_AUTHORIZATION =
  /(Authorization["']?\s*[:=]\s*["']?)(?!Bearer\b|Basic\b|Token\b)([^\s"'`,;]{8,})/gi
const USERINFO = /\b([a-z][a-z0-9+.-]*:\/\/[^\s:@/]+:)([^\s@/$]{3,})(@)/gi
const SECRET_QUERY =
  /([?&](?:token|access_token|api[_-]?key|apikey|key|secret|password|senha|sig|signature|auth)=)([^&\s"'`$]{3,})/gi
const KNOWN_FORMATS: readonly RegExp[] = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\bgh[pousr]_[A-Za-z0-9]{20,}\b/g,
  /\bglpat-[A-Za-z0-9_-]{16,}\b/g,
  /\b(?:sk|rk|pk)_(?:live|test)_[A-Za-z0-9]{10,}\b/g,
  /\bsk-[A-Za-z0-9_-]{20,}\b/g,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}\b/g,
  /\bAIza[0-9A-Za-z_-]{30,}\b/g,
  /\bwhsec_[A-Za-z0-9]{16,}\b/g,
  /\bnpm_[A-Za-z0-9]{30,}\b/g,
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{4,}\b/g,
]

/** Show at most two characters of a secret: enough to recognise it, not to use it. */
function maskValue(value: string): string {
  if (value.includes('-----BEGIN')) return '-----BEGIN … (chave privada mascarada)'
  return value.slice(0, Math.min(2, Math.floor(value.length / 4))) + '…****'
}

/** Mask secrets in free text: known token formats, authorization values and secret-named values. */
export function maskSecrets(text: string): string {
  let result = text
    .replace(
      BEARER,
      (_m, kind: string, space: string, value: string) => kind + space + maskValue(value),
    )
    .replace(RAW_AUTHORIZATION, (_m, name: string, value: string) => name + maskValue(value))
    .replace(
      USERINFO,
      (_m, head: string, value: string, at: string) => head + maskValue(value) + at,
    )
    .replace(SECRET_QUERY, (_m, name: string, value: string) => name + maskValue(value))
    .replace(KEY_VALUE, (_m, name: string, value: string) => name + maskValue(value))
  for (const format of KNOWN_FORMATS) result = result.replace(format, (found) => maskValue(found))
  return result
}

/** True when a command carries a real-looking credential instead of a variable. */
export function hasLiteralSecret(text: string): boolean {
  const literal = [BEARER, USERINFO, ...KNOWN_FORMATS].some((pattern) => {
    pattern.lastIndex = 0
    return pattern.test(text)
  })
  return literal
}

/** Mask every string of a JSON value except the values under the listed keys. */
export function maskDeep(value: unknown, keep: ReadonlySet<string>, key = ''): unknown {
  if (typeof value === 'string') return keep.has(key) ? value : maskSecrets(value)
  if (Array.isArray(value)) return value.map((item: unknown) => maskDeep(item, keep, key))
  if (typeof value !== 'object' || value === null) return value
  return Object.fromEntries(
    Object.entries(value).map(([name, item]) => [name, maskDeep(item, keep, name)]),
  )
}
