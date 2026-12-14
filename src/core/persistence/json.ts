import { readFileSync } from 'node:fs'

import { requireThat } from '../shared/assertions.js'
import { writeArtifact } from './artifacts.js'

/** Decode a JSON file with an optional UTF-8 BOM. Use unknown for input that still needs validation. */
export function read<T = unknown>(file: string): T {
  const value: unknown = JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))
  return value as T
}

/** Write a complete JSON document with a trailing newline. */
export function save(file: string, data: unknown): void {
  const json = JSON.stringify(data, null, 2)
  requireThat(json !== undefined, 'Artifact must have a JSON representation')
  writeArtifact(file, json + '\n')
}
