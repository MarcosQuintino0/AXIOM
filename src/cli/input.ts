import { resolve } from 'node:path'

import { read } from '../core/persistence/json.js'

/** Read JSON from the named file or standard input. The receiving command owns validation. */
export function readBody<T = unknown>(file?: string): T {
  return read<T>(file ? resolve(file) : 0)
}
