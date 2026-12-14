import { randomUUID } from 'node:crypto'
import { closeSync, lstatSync, openSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'

import { requireThat } from '../shared/assertions.js'

/** Allow new outputs, directories when requested, or regular files with a single link. */
export function checkOutput(path: string, directory = false): void {
  const stat = lstatSync(path, { throwIfNoEntry: false })
  requireThat(
    !stat || (directory ? stat.isDirectory() : stat.isFile() && stat.nlink === 1),
    'Saída de QA inválida. Use arquivos e pastas próprios, sem links.',
  )
}

/** Replace the target only after writing and closing an exclusive temporary sibling. */
export function writeArtifact(file: string, text: string | Uint8Array): void {
  checkOutput(file)
  const temporary = file + '.' + randomUUID()
  const descriptor = openSync(temporary, 'wx', 0o600)
  try {
    try {
      writeFileSync(descriptor, text)
    } finally {
      closeSync(descriptor)
    }
    renameSync(temporary, file)
  } catch (error) {
    unlinkSync(temporary)
    throw error
  }
}
