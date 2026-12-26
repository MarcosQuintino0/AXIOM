import { randomUUID } from 'node:crypto'
import {
  closeSync,
  lstatSync,
  mkdirSync,
  openSync,
  renameSync,
  rmdirSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'

import { requireThat } from '../../src/core/shared/assertions.js'

interface Identity {
  dev: bigint
  ino: bigint
}

interface Created extends Identity {
  path: string
  directory: boolean
}

/** Compare filesystem identities, so a path replaced between two checks is noticed. */
export function sameEntry(left: Identity, right: Identity) {
  return left.dev === right.dev && left.ino === right.ino
}

function remember(path: string, directory: boolean, created: Created[]) {
  const { dev, ino } = lstatSync(path, { bigint: true })
  created.push({ path, directory, dev, ino })
}

function createFolder(path: string, created: Created[]) {
  mkdirSync(path, { mode: 0o700 })
  remember(path, true, created)
}

function save(staging: string, path: string, content: string, created: Created[]) {
  let folder = staging
  for (const name of path.split('/').slice(0, -1)) {
    folder = join(folder, name)
    if (!lstatSync(folder, { throwIfNoEntry: false })?.isDirectory()) createFolder(folder, created)
  }
  const file = join(staging, path)
  const descriptor = openSync(file, 'wx', 0o600)
  try {
    remember(file, false, created)
    writeFileSync(descriptor, content)
  } finally {
    closeSync(descriptor)
  }
}

/** Remove only entries created here and still the same. Anything else stops the cleanup. */
function discard(created: Created[]) {
  try {
    for (const entry of [...created].reverse()) {
      requireThat(sameEntry(entry, lstatSync(entry.path, { bigint: true })), 'changed-staging')
      if (entry.directory) rmdirSync(entry.path)
      else unlinkSync(entry.path)
    }
    return true
  } catch {
    return false
  }
}

function requireAbsent(folder: string) {
  requireThat(
    !lstatSync(folder, { throwIfNoEntry: false }),
    'Esta preparação já existe. Nada foi alterado.',
  )
}

/** Write to a sibling, verify it there and rename it. A failure never leaves the final folder. */
export function publish<Result>(
  folder: string,
  files: [path: string, content: string][],
  verify: (staging: string) => Result,
): Result {
  requireAbsent(folder)
  const staging = folder + '.partial-' + randomUUID().slice(0, 8)
  const created: Created[] = []
  try {
    createFolder(staging, created)
    for (const [path, content] of files) save(staging, path, content, created)
    const result = verify(staging)
    requireAbsent(folder)
    renameSync(staging, folder)
    return result
  } catch (error) {
    if (discard(created)) throw error
    const reason = error instanceof Error ? error.message : 'Falha ao preparar.'
    throw new Error(reason + ' Restou uma pasta temporária para revisar: ' + staging, {
      cause: error,
    })
  }
}
