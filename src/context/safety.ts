import { lstat, open, realpath } from 'node:fs/promises'
import path from 'node:path'

const privatePath =
  /(?:^|[._-])(?:credentials?|secrets?|passwords?|tokens?|keystore|vault)(?:[._-]|$)/i
const privateNames =
  /^(?:\.env(?:\.|$)|\.git$|\.ssh$|\.aws$|\.npmrc$|\.netrc$|\.pypirc$|id_(?:rsa|ed25519|ecdsa)|.*\.(?:pem|key|pfx|p12|jks|kdbx)$)/i
export { isRecord } from '../contracts/record.js'

const reservedName = /^(?:con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(?:\.|$)/i

export interface RelativePathOptions {
  dot?: boolean
  git?: boolean
}

/** Normalize a declared path within the workspace and reject private paths. */
export function safeRelative(
  value: unknown,
  { dot = false, git = false }: RelativePathOptions = {},
) {
  if (dot && value === '.') return '.'
  if (typeof value !== 'string' || !value || value.length > 500 || path.isAbsolute(value))
    return null
  const names = value.split(/[\\/]/)
  if (
    names.some(
      (name) =>
        !name ||
        name === '.' ||
        name === '..' ||
        // Reject control characters in declared paths.
        /[\x00-\x1f\x7f:<>|?*"~]|[. ]$/.test(name) ||
        reservedName.test(name) ||
        (!(git && name === '.git') && (privatePath.test(name) || privateNames.test(name))),
    )
  )
    return null
  const relative = names.join('/')
  return redact(relative) === relative ? relative : null
}

/** Resolve a declared workspace path without following symbolic links. */
export async function scopedPath(root: string, relative: string) {
  if ((await lstat(root)).isSymbolicLink()) throw new Error('symbolic-link')
  if (relative === '.') return root
  // A Windows temporary directory may use an 8.3 alias while its children use long names.
  const canonicalRoot = await realpath(root)
  let current = root
  for (const part of relative.split(/[\\/]/)) {
    if (part === '..') throw new Error('outside-root')
    current = path.join(current, part)
    if ((await lstat(current)).isSymbolicLink()) throw new Error('symbolic-link')
  }
  const resolved = path.relative(canonicalRoot, await realpath(current))
  if (resolved === '..' || resolved.startsWith(`..${path.sep}`) || path.isAbsolute(resolved))
    throw new Error('outside-root')
  return current
}

/** Read a UTF-8 file after checking its identity and size. */
export async function boundedText(file: string, maxBytes: number) {
  const entry = await lstat(file)
  if (!entry.isFile() || entry.size > maxBytes) throw new Error('unsupported-file')
  const handle = await open(file, 'r')
  try {
    const opened = await handle.stat()
    if (
      !opened.isFile() ||
      opened.size > maxBytes ||
      opened.dev !== entry.dev ||
      opened.ino !== entry.ino
    ) {
      throw new Error('changed-file')
    }
    const buffer = Buffer.alloc(Math.min(opened.size, maxBytes) + 1)
    let offset = 0
    while (offset < buffer.length) {
      const { bytesRead } = await handle.read(buffer, { offset, length: buffer.length - offset })
      if (!bytesRead) break
      offset += bytesRead
    }
    const bytes = buffer.subarray(0, offset)
    if (offset !== opened.size || bytes.includes(0)) throw new Error('unsupported-file')
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } finally {
    await handle.close()
  }
}

/** Remove known credential patterns and unsafe control characters from evidence. */
export function redact(value: string) {
  return (
    value
      .replace(
        /-----BEGIN [^\r\n-]*PRIVATE KEY-----[\s\S]*?(?:-----END [^\r\n-]*PRIVATE KEY-----|$)/g,
        (block) => block.replace(/[^\r\n]+/g, '[REDACTED]'),
      )
      .replace(/\b(?:bearer|basic|zoho-oauthtoken)\s+[A-Za-z0-9._~+/=-]+/gi, '[REDACTED]')
      .replace(
        /\b(?:gh[pousr]_[A-Za-z0-9_]{16,}|github_pat_[A-Za-z0-9_]{20,}|(?:AKIA|ASIA)[A-Z0-9]{16}|sk-(?:[A-Za-z0-9_]+-)*[A-Za-z0-9_-]{16,}|xox[baprs]-[A-Za-z0-9-]{10,}|AIza[\w-]{30,}|eyJ[\w-]+\.eyJ[\w-]+\.[\w-]+)\b/g,
        '[REDACTED]',
      )
      .replace(/\b[a-z][\w+.-]*:\/\/[^\s/"'<>]*:[^\s/"'<>]*@/gi, '[REDACTED]@')
      .replace(
        // Escapes and doubled quotes have different meanings in JSON, YAML and code.
        // Hide the rest of that line instead of guessing where a sensitive string ends.
        /((?:[\w.-]*?(?:password|passwd|pwd|secret|token|api[-_. ]?key|authorization|cookie)[\w.-]*|private[-_. ]?key)["']?\s*[:=]\s*)(?:"[^"\\\r\n]*(?:(?:\\|"")[^\r\n]*|"?)|'[^'\\\r\n]*(?:(?:\\|'')[^\r\n]*|'?)|[^\s,;"'&}]+)/gi,
        '$1[REDACTED]',
      )
      // Remove unsafe control characters from evidence.
      .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g, '')
  )
}

/** Bound and redact text from an optional source. */
export function safeLabel(value: unknown, max = 180) {
  return typeof value === 'string' ? redact(value).slice(0, max) : ''
}
