import { randomUUID } from 'node:crypto'
import {
  closeSync,
  copyFileSync,
  fsyncSync,
  linkSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'

import { isRecord } from '../../../contracts/record.js'
import { digest } from '../../../core/shared/hash.js'
import { readAdoption } from '../adoption-layout.js'
import { isProfile, PROJECT, STATE_DIR } from './release.js'

/** Read a path without accepting linked components or treating permission errors as absence. */
export function safeEntry(root: string, path: string) {
  const segments = path.split('/')
  let current = root
  for (const [index, segment] of segments.entries()) {
    current = join(current, segment)
    const stats = lstatSync(current, { throwIfNoEntry: false })
    if (!stats) return undefined
    if (stats.isSymbolicLink()) throw new Error('Linked toolkit path: ' + path)
    if (index === segments.length - 1) return stats
    if (!stats.isDirectory()) throw new Error('Expected a toolkit directory: ' + current)
  }
  return undefined
}

/** Read bytes from a regular project file and preserve the difference between missing and empty. */
export function readBytes(root: string, path: string) {
  const stats = safeEntry(root, path)
  if (!stats) return null
  if (!stats.isFile()) throw new Error('Expected a toolkit file: ' + path)
  return readFileSync(join(root, path))
}

/** Decode JSON at boundaries without trusting its shape. */
export function decode(bytes: Buffer | string): unknown {
  return JSON.parse(bytes.toString())
}

/** Verify that the explicit directory was designated as an automation project. */
export function projectDirectory(cwd: string, path: string) {
  const declared = resolve(cwd, path)
  const root = realpathSync(declared)
  if (declared.startsWith('\\\\') || relative(declared, root) || !lstatSync(root).isDirectory())
    throw new Error('Select the automation directory directly without links')
  const marker = readBytes(root, PROJECT)
  const data = marker && decode(marker)
  if (!isRecord(data) || data.schema !== 1 || !isIdentity(data.name) || !isIdentity(data.product))
    throw new Error('A designated automation project requires ' + PROJECT)
  if (!isProfile(data.profile)) throw new Error('Invalid automation project profile')
  const adoption = Object.hasOwn(data, 'adoption') ? readAdoption(data.adoption) : undefined
  return { root, profile: data.profile, adoption }
}

function isIdentity(value: unknown) {
  return typeof value === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value)
}

function inside(root: string, path: string) {
  const suffix = relative(root, path)
  return !(suffix === '..' || suffix.startsWith('..' + sep) || isAbsolute(suffix))
}

function requireOutsideRepositories(directory: string) {
  for (let current = directory; ; current = dirname(current)) {
    if (lstatSync(join(current, '.git'), { throwIfNoEntry: false }))
      throw new Error('Select a separate QA artifact directory outside repositories')
    if (current === dirname(current)) return
  }
}

/** Resolve an explicitly designated artifact outside the project and other repositories. */
export function externalPath(cwd: string, root: string, path: string) {
  const full = resolve(cwd, path)
  const parent = dirname(full)
  if (parent.startsWith('\\\\') || relative(parent, realpathSync(parent)))
    throw new Error('Select an artifact directory without links')
  if (inside(root, full) || inside(full, root))
    throw new Error('Select an artifact location outside the automation project')
  requireOutsideRepositories(parent)
  if (lstatSync(full, { throwIfNoEntry: false })?.isSymbolicLink())
    throw new Error('Select an artifact without links')
  return join(parent, basename(full))
}

export interface SnapshotEntry {
  path: string
  kind: 'directory' | 'file'
  hash?: string
}

function snapshotDirectory(root: string, directory: string, entries: SnapshotEntry[]) {
  const names = readdirSync(join(root, directory)).sort()
  for (const name of names) {
    const path = directory ? directory + '/' + name : name
    if (['.git', 'node_modules'].includes(name.toLowerCase()) || path.toLowerCase() === STATE_DIR)
      continue
    const stats = safeEntry(root, path)
    if (stats?.isDirectory()) {
      entries.push({ path, kind: 'directory' })
      snapshotDirectory(root, path, entries)
    } else if (stats?.isFile()) {
      entries.push({ path, kind: 'file', hash: digest(readFileSync(join(root, path))) })
    } else {
      throw new Error('Unable to inventory project path: ' + path)
    }
  }
}

/** Record the automation sources and local files covered by the preview. */
export function snapshot(root: string) {
  const entries: SnapshotEntry[] = []
  snapshotDirectory(root, '', entries)
  return entries
}

/** Copy a previously inventoried project into a new directory without dereferencing links. */
export function copySnapshot(root: string, copy: string, entries: SnapshotEntry[]) {
  mkdirSync(copy)
  for (const { kind, path } of entries) {
    const stats = safeEntry(root, path)
    if (kind === 'directory' && stats?.isDirectory()) {
      mkdirSync(join(copy, path))
    } else if (kind === 'file' && stats?.isFile()) {
      copyFileSync(join(root, path), join(copy, path))
    } else {
      throw new Error('Project changed while copying: ' + path)
    }
  }
}

/** Create transaction metadata only after the caller has validated the project and plan. */
export function ensureStateDirectory(root: string) {
  const state = safeEntry(root, STATE_DIR)
  if (state?.isDirectory()) return
  if (state) throw new Error('Expected a toolkit metadata directory')
  try {
    mkdirSync(join(root, STATE_DIR))
  } catch (error) {
    if (!isRecord(error) || error.code !== 'EEXIST' || !safeEntry(root, STATE_DIR)?.isDirectory())
      throw error
  }
}

/** Clear private staging files after acquiring the project mutex during recovery. */
export function removeAbandonedStages(root: string) {
  const directory = join(root, STATE_DIR)
  for (const name of readdirSync(directory)) {
    if (/^stage-[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/.test(name))
      unlinkSync(join(directory, name))
  }
}

/** Publish complete bytes; an exclusive addition cannot replace an occupied path. */
export function atomicBytes(
  root: string,
  path: string,
  bytes: Buffer | string,
  options: { exclusive?: boolean; beforePublish?: () => void } = {},
) {
  if (!safeEntry(root, STATE_DIR)?.isDirectory())
    throw new Error('Missing toolkit metadata directory')
  safeEntry(root, path)
  const temporary = join(root, STATE_DIR, 'stage-' + randomUUID())
  const descriptor = openSync(temporary, 'wx')
  try {
    try {
      writeFileSync(descriptor, bytes)
      fsyncSync(descriptor)
    } finally {
      closeSync(descriptor)
    }
    options.beforePublish?.()
    if (options.exclusive) linkSync(temporary, join(root, path))
    else renameSync(temporary, join(root, path))
  } finally {
    if (lstatSync(temporary, { throwIfNoEntry: false })) unlinkSync(temporary)
  }
}
