import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { read } from '../core/persistence/json.js'

/** Read JSON from the named file or standard input. The receiving command owns validation. */
export function readBody<T = unknown>(file?: string): T {
  if (file) return read<T>(resolve(file))
  const payload: unknown = JSON.parse(readFileSync(0, 'utf8').replace(/^\uFEFF/, ''))
  return payload as T
}
