import { readFileSync } from 'node:fs'

import { requireThat } from '../shared/assertions.js'
import { writeArtifact } from './artifacts.js'

/** Decode JSON from a file or stdin (fd 0). Parsing checks syntax only, never the schema. */
export function read<T = unknown>(file: string | 0): T {
  const value: unknown = JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))
  // Type rationale: T is the caller's schema contract. Commands validate inputs, which default to unknown.
  return value as T
}

/** Write a complete JSON document with a trailing newline. */
export function save(file: string, data: unknown): void {
  const json = JSON.stringify(data, null, 2)
  requireThat(json !== undefined, 'Artifact must have a JSON representation')
  writeArtifact(file, json + '\n')
}
