import { SECRET_PARAMETERS } from '../../core/shared/secret-parameters.js'

const NAMES =
  '(?:secret|passw(?:or)?d|(?<![A-Za-z])pass(?![A-Za-z])|passphrase|pwd|senha|api[_-]?key|apikey|access[_-]?(?:token|key)|session[_-]?id|bearer|token|private[ _-]?key|credential|signature)'
/** `name = value`, `name: value` and the same inside escaped JSON strings. */
const KEY_VALUE = new RegExp(
  '(' +
    NAMES +
    '[\\w-]*\\\\?["\']?\\s*[:=]\\s*\\\\?["\']?)(?!\\$[{(A-Za-z_])([^\\s"\'`,;)}&\\\\]{3,})',
  'gi',
)
/** Like KEY_VALUE but skips values read at run time ($VAR, $(...), backticks). */
const KEY_LITERAL = new RegExp(
  '(' +
    NAMES +
    '[\\w-]*\\\\?["\']?\\s*[:=]\\s*\\\\?["\']?)(?![$(`]|[A-Za-z_$][\\w$.]*\\(|process\\.|os\\.|sys\\.|ENV\\[|getenv|env\\.|args)([^\\s"\'`,;)}&\\\\]{6,})',
  'gi',
)
const BEARER = /\b(Bearer|Basic|Token)(\s+)([A-Za-z0-9._~+/=-]{8,})/gi
const RAW_AUTHORIZATION =
  /(Authorization["']?\s*[:=]\s*["']?)(?!Bearer\b|Basic\b|Token\b)([^\s"'`,;]{8,})/gi
const USERINFO = /\b([a-z][a-z0-9+.-]*:\/\/[^\s:@/]+:)([^\s@/$]{3,})(@)/gi
const SECRET_QUERY = new RegExp('([?&](?:' + SECRET_PARAMETERS + ')=)([^&\\s"\'`$]+)', 'gi')
const COOKIE_HEADER = /((?:Set-)?Cookie:\s*)([^\r\n"']+)/gi
const SESSION_PAIR =
  /\b((?:session|sessionid|sid|jsessionid|phpsessid|connect\.sid)=)([^;\s&"']{6,})/gi
const BASIC_USER = /(\s(?:-u|--user)\s+["']?[^\s"':$]+:)([^\s"'$]{3,})/g
const JWT = /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{4,}\b/g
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
]

let protectedValues: ReadonlySet<string> = new Set()

/** Mask like maskDeep, but leave the listed values (synthetic credentials the proof creates) alone. */
export function maskDeepExcept(
  value: unknown,
  keep: ReadonlySet<string>,
  synthetic: ReadonlySet<string>,
): unknown {
  protectedValues = synthetic
  try {
    return maskDeep(value, keep)
  } finally {
    protectedValues = new Set()
  }
}

/** Show at most two characters of a secret: enough to recognise it, not to use it. */
function maskValue(value: string): string {
  if (value.startsWith('$') || protectedValues.has(value)) return value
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
    .replace(COOKIE_HEADER, (_m, name: string, value: string) => name + maskPairs(value))
    .replace(SESSION_PAIR, (_m, name: string, value: string) => name + maskValue(value))
    .replace(BASIC_USER, (_m, head: string, value: string) => head + maskValue(value))
    .replace(KEY_VALUE, (_m, name: string, value: string) => name + maskValue(value))
  for (const format of [...KNOWN_FORMATS, JWT])
    result = result.replace(format, (found) => maskValue(found))
  return result
}

/** Mask secret-named literals and known token formats inside a script, keeping run-time reads. */
function maskScriptSecrets(text: string): string {
  let result = text.replace(
    KEY_LITERAL,
    (_m, name: string, value: string) => name + maskValue(value),
  )
  for (const format of [...KNOWN_FORMATS, JWT])
    result = result.replace(format, (found) => maskValue(found))
  return result
}

/** True when a script writes a secret literally instead of reading it at run time. */
export function hasScriptSecret(text: string): boolean {
  return matches(KEY_LITERAL, text) || KNOWN_FORMATS.some((pattern) => matches(pattern, text))
}

/** A secret-named query value counts only when it is fully literal (no $VAR inside). */
function literalQuery(text: string): boolean {
  return [...text.matchAll(new RegExp(SECRET_QUERY.source.replace('`$]+', '`]+'), 'gi'))].some(
    (match) => !(match[2] ?? '').includes('$'),
  )
}

function maskPairs(value: string): string {
  return value.replace(
    /([\w.-]+=)([^;\s]{3,})/g,
    (_m, name: string, item: string) => name + maskValue(item),
  )
}

function matches(pattern: RegExp, text: string): boolean {
  pattern.lastIndex = 0
  return pattern.test(text)
}

const LITERAL_HEADER =
  /(?:x-api-key|x-auth-token|x-access-token|api[_-]?key)\s*:\s*["']?(?![$])[A-Za-z0-9._~+/=-]{6,}/i
const LITERAL_COOKIE = /\bCookie:\s*[\w.-]+=(?![$])[A-Za-z0-9%._~+/=-]{8,}/i

/**
 * True when a command carries a real-looking credential instead of a variable. Token formats are
 * always checked; logins, cookies and Bearer values only for step commands, because the
 * preparation may hold synthetic test passwords. JWT-shaped tokens are allowed (forged proofs).
 */
export function hasLiteralSecret(text: string, preparation = false): boolean {
  if (KNOWN_FORMATS.some((pattern) => matches(pattern, text))) return true
  if (preparation) return false
  const bearer = [...text.matchAll(BEARER)].some((match) => !(match[3] ?? '').startsWith('eyJ'))
  return (
    bearer ||
    matches(USERINFO, text) ||
    matches(BASIC_USER, text) ||
    LITERAL_COOKIE.test(text) ||
    literalQuery(text) ||
    LITERAL_HEADER.test(text)
  )
}

/** Mask every string of a JSON value except the values under the listed keys. */
function maskDeep(value: unknown, keep: ReadonlySet<string>, key = ''): unknown {
  if (typeof value === 'string') {
    if (key === 'conteudo') return maskScriptSecrets(value)
    return keep.has(key) ? value : maskSecrets(value)
  }
  if (Array.isArray(value)) return value.map((item: unknown) => maskDeep(item, keep, key))
  if (typeof value !== 'object' || value === null) return value
  return Object.fromEntries(
    Object.entries(value).map(([name, item]) => [name, maskDeep(item, keep, name)]),
  )
}
