import { lstat, open, realpath } from 'node:fs/promises'
import path from 'node:path'

const privatePath = /(?:^|[._-])(?:credentials?|secrets?|passwords?|tokens?|keystore|vault)(?:[._-]|$)/i
const privateNames =
  /^(?:\.env(?:\.|$)|\.git$|\.ssh$|\.aws$|\.npmrc$|\.netrc$|\.pypirc$|id_(?:rsa|ed25519|ecdsa)|.*\.(?:pem|key|pfx|p12|jks|kdbx)$)/i
const reservedName = /^(?:con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(?:\.|$)/i

export function safeRelative(value, { dot = false, git = false } = {}) {
  if (dot && value === '.') return '.'
  if (typeof value !== 'string' || !value || value.length > 500 || path.isAbsolute(value)) return null
  const names = value.split(/[\\/]/)
  if (
    names.some(
      (name) =>
        !name ||
        name === '.' ||
        name === '..' ||
        /[\x00-\x1f\x7f:<>|?*"~]|[. ]$/.test(name) ||
        reservedName.test(name) ||
        (!(git && name === '.git') && (privatePath.test(name) || privateNames.test(name))),
    )
  )
    return null
  const relative = names.join('/')
  return redact(relative) === relative ? relative : null
}

export async function scopedPath(root, relative) {
  if (relative === '.') return root
  let current = root
  for (const part of relative.split('/')) {
    current = path.join(current, part)
    if ((await lstat(current)).isSymbolicLink()) throw new Error('symbolic-link')
  }
  const resolved = path.relative(root, await realpath(current))
  if (resolved === '..' || resolved.startsWith(`..${path.sep}`) || path.isAbsolute(resolved))
    throw new Error('outside-root')
  return current
}

export async function boundedText(file, maxBytes) {
  const entry = await lstat(file)
  if (!entry.isFile() || entry.size > maxBytes) throw new Error('unsupported-file')
  const handle = await open(file, 'r')
  try {
    const opened = await handle.stat()
    if (!opened.isFile() || opened.size > maxBytes || opened.dev !== entry.dev || opened.ino !== entry.ino) {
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

export function redact(value) {
  return value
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
      /((?:[\w.-]*?(?:password|passwd|pwd|secret|token|api[-_. ]?key|authorization|cookie)[\w.-]*|private[-_. ]?key)["']?\s*[:=]\s*)(?:"[^"\r\n]*"|'[^'\r\n]*'|[^\s,;"'&}]+)/gi,
      '$1[REDACTED]',
    )
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g, '')
}

export function safeLabel(value, max = 180) {
  return typeof value === 'string' ? redact(value).slice(0, max) : ''
}
