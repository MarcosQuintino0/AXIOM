import { closeSync, fstatSync, openSync, readSync } from 'node:fs'
import { join } from 'node:path'

import { digest } from '../../../core/shared/hash.js'
import { safeEntry } from '../toolkit/files.js'
import { filePath, type FileReference } from './model.js'

const MAX_BYTES = 16 * 1024 * 1024

export class AuditFileIssue extends Error {}

function requiredEntry(root: string, path: string) {
  if (filePath(path) !== path) throw new AuditFileIssue('the file path is not canonical')
  let current
  try {
    current = safeEntry(root, path)
  } catch (error) {
    if (!(error instanceof Error)) throw error
    throw new AuditFileIssue('the file path is invalid or inaccessible')
  }
  if (!current) throw new AuditFileIssue('the declared file is missing')
  if (!current.isFile()) throw new AuditFileIssue('the path must identify a regular file')
  if (current.size > MAX_BYTES) throw new AuditFileIssue('the file exceeds the audit size limit')
  return current
}

/** Read bounded bytes and reject files whose identity changed before they were opened. */
export function inputBytes(root: string, path: string) {
  const current = requiredEntry(root, path)
  const fd = openSync(join(root, path), 'r')
  try {
    const stat = fstatSync(fd)
    if (
      !stat.isFile() ||
      stat.dev !== current.dev ||
      stat.ino !== current.ino ||
      stat.size !== current.size ||
      stat.mtimeMs !== current.mtimeMs
    )
      throw new AuditFileIssue('the file changed before it was read')
    const bytes = Buffer.alloc(stat.size + 1)
    let offset = 0
    while (offset < bytes.length) {
      const count = readSync(fd, bytes, offset, bytes.length - offset, offset)
      if (!count) break
      offset += count
    }
    if (offset !== stat.size || fstatSync(fd).mtimeMs !== stat.mtimeMs)
      throw new AuditFileIssue('the file changed while it was read')
    return bytes.subarray(0, offset)
  } finally {
    closeSync(fd)
  }
}

/** Compare the recorded SHA-256 to the current bytes of a confined file. */
export function matchingBytes(root: string, file: FileReference) {
  const bytes = inputBytes(root, file.path)
  if (digest(bytes) !== file.sha256)
    throw new AuditFileIssue('the file hash differs from the recorded SHA-256')
  return bytes
}

/** Decode only well-formed UTF-8 text at the audit boundary. */
export function utf8(bytes: Buffer) {
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
}
