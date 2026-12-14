import { createHash } from 'node:crypto'
import { closeSync, fstatSync, lstatSync, openSync, readSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'

import { safeRelative } from '../../context/safety.js'
import type { ArtifactReceipt } from '../../contracts/comparison.js'
import { requireThat as check } from '../../core/shared/assertions.js'
import { isObjectLike } from '../../tools/browser-values.js'

/** Rejects existing comparison paths that are not local directories. */
export function localDirectory(path: string) {
  try {
    check(lstatSync(path).isDirectory(), 'Use um diretório de comparação dentro da missão')
  } catch (error) {
    if (!isObjectLike(error) || error.code !== 'ENOENT') throw error
  }
}

function evidencePath(directory: string, relative: string) {
  check(
    safeRelative(relative) === relative && !isAbsolute(relative),
    'Caminho de evidência inválido',
  )
  const parts = relative.split('/')
  let path = directory
  for (const part of parts.slice(0, -1)) {
    path = join(path, part)
    check(lstatSync(path).isDirectory(), 'Diretório de evidência inválido')
  }
  const filename = parts.at(-1)
  check(filename, 'Caminho de evidência inválido')
  path = join(path, filename)
  const entry = lstatSync(path)
  const cap = (relative.endsWith('.zip') ? 128 : 32) * 1024 * 1024
  check(entry.isFile() && entry.size <= cap, 'Evidência inválida ou acima do limite de tamanho')
  return { path, entry }
}

function seal(directory: string, relative: string, load = false) {
  const { path, entry } = evidencePath(directory, relative)
  const fd = openSync(path, 'r')
  const hash = createHash('sha256')
  try {
    const stat = fstatSync(fd)
    check(
      stat.dev === entry.dev && stat.ino === entry.ino && stat.isFile() && stat.size === entry.size,
      'A evidência mudou durante a abertura',
    )
    const bytes = Buffer.allocUnsafe(load ? stat.size : Math.min(65536, stat.size))
    let total = 0
    while (total < stat.size) {
      const offset = load ? total : 0
      const bytesRead = readSync(
        fd,
        bytes,
        offset,
        Math.min(bytes.length - offset, stat.size - total),
        null,
      )
      check(bytesRead, 'A evidência mudou durante a leitura')
      hash.update(bytes.subarray(offset, offset + bytesRead))
      total += bytesRead
    }
    const final = fstatSync(fd)
    check(
      final.size === stat.size && final.mtimeMs === stat.mtimeMs,
      'A evidência mudou durante a leitura',
    )
    return {
      path: relative,
      hash: hash.digest('hex'),
      bytes: stat.size,
      content: load ? bytes : undefined,
    }
  } finally {
    closeSync(fd)
  }
}

/** Seals evidence metadata without loading the file into memory. */
export function sealArtifact(directory: string, relative: string): ArtifactReceipt {
  const { path, hash, bytes } = seal(directory, relative)
  return { path, hash, bytes }
}

/** Verifies a sealed artifact and optionally returns its contents. */
export function readArtifact(directory: string, receipt: ArtifactReceipt, load?: true): Buffer
export function readArtifact(directory: string, receipt: ArtifactReceipt, load: false): undefined
export function readArtifact(
  directory: string,
  receipt: ArtifactReceipt,
  load = true,
): Buffer | undefined {
  const evidence = seal(directory, receipt.path, load)
  check(
    evidence.hash === receipt.hash && evidence.bytes === receipt.bytes,
    `Evidência alterada: ${receipt.path}`,
  )
  return evidence.content
}

/** Decode only bytes matching their receipt in this session. */
export function readSealedRecord<T extends object>(directory: string, receipt: ArtifactReceipt): T {
  const value: unknown = JSON.parse(readArtifact(directory, receipt).toString('utf8'))
  check(isObjectLike(value) && !Array.isArray(value), 'Invalid comparison record')
  // Type rationale: each caller supplies its local writer's record type after receipt verification.
  return value as T
}
