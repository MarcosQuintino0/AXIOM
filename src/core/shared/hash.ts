import { createHash } from 'node:crypto'

/** Compute the lowercase SHA-256 digest of text or raw bytes. */
export function digest(data: string | Uint8Array): string {
  return createHash('sha256').update(data).digest('hex')
}
