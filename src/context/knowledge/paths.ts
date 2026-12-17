import { closeSync, existsSync, fstatSync, lstatSync, mkdirSync, openSync, readSync } from 'node:fs'
import { join } from 'node:path'

import { checkOutput } from '../../core/persistence/artifacts.js'
import { requireThat as check } from '../../core/shared/assertions.js'
import { digest } from '../../core/shared/hash.js'
import { safeRelative } from '../safety.js'
import type { KnowledgeBatch, KnowledgeScope } from './types.js'
import { parseExport, parseScope } from './validation.js'

const maxExportBytes = 4 * 1024 * 1024

function rootDirectory(root: string) {
  checkOutput(root, true)
  check(existsSync(root), 'Expected an existing QA root')
}

/** All product data belongs below a checked QA root, never in a product checkout. */
export function storeLocation(root: string, scope: KnowledgeScope, write: boolean) {
  rootDirectory(root)
  let directory = root
  for (const name of ['.qa', 'knowledge']) {
    directory = join(directory, name)
    checkOutput(directory, true)
    if (write) mkdirSync(directory, { recursive: true, mode: 0o700 })
  }
  const owner = digest(JSON.stringify([scope.organization, scope.product]))
  const file = join(directory, owner + '.sqlite')
  for (const suffix of ['', '-journal', '-shm', '-wal']) checkOutput(file + suffix)
  return { file, owner, exists: existsSync(file) }
}

function readText(file: string, limit: number) {
  const entry = lstatSync(file)
  check(
    entry.isFile() && entry.nlink === 1 && entry.size <= limit,
    'Expected a bounded regular export file',
  )
  const handle = openSync(file, 'r')
  try {
    const opened = fstatSync(handle)
    check(
      opened.ino === entry.ino && opened.dev === entry.dev && opened.size === entry.size,
      'Export changed before reading',
    )
    const data = Buffer.alloc(entry.size + 1)
    let size = 0
    while (size < data.length) {
      const bytes = readSync(handle, data, size, data.length - size, null)
      if (!bytes) break
      size += bytes
    }
    check(size === entry.size, 'Export changed while reading')
    return new TextDecoder('utf8', { fatal: true }).decode(data.subarray(0, size))
  } finally {
    closeSync(handle)
  }
}

function readExport(file: string) {
  const text = readText(file, maxExportBytes)
  try {
    const decoded: unknown = JSON.parse(text)
    return decoded
  } catch {
    // JSON.parse may quote unreviewed source text in its diagnostic.
    throw new Error('Invalid knowledge export JSON')
  }
}

/** Only read an explicit relative JSON export under the QA root. Never follow citation paths. */
export function readKnowledgeExport(
  root: string,
  scope: KnowledgeScope,
  relativePath: string,
): KnowledgeBatch {
  const grant = parseScope(scope)
  return parseExport(grant, readLocal(root, relativePath))
}

/** Read the explicit local grant before opening any product data. */
export function readKnowledgeScope(root: string, relativePath: string) {
  return parseScope(readLocal(root, relativePath))
}

/** Load a declared QA configuration or export through the same bounded reader. */
export function readLocal(root: string, relativePath: string) {
  const path = safeRelative(relativePath)
  check(
    path && path.endsWith('.json') && !path.toLowerCase().startsWith('.qa/'),
    'Expected a local knowledge export path',
  )
  return readExport(localPath(root, path))
}

function localPath(root: string, path: string) {
  rootDirectory(root)
  let file = root
  for (const component of path.split('/')) {
    file = join(file, component)
    check(!lstatSync(file).isSymbolicLink(), 'Linked knowledge exports are not permitted')
  }
  return file
}

/** Read only the explicit, staged file allowed by the selected catalog entry. */
export function readInput(root: string, path: string, limit: number) {
  check(safeRelative(path) === path && path.startsWith('inputs/'), 'Invalid knowledge input')
  return readText(localPath(root, path), limit)
}
