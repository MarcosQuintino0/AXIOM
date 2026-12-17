import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { isDeepStrictEqual } from 'node:util'

import { requireThat as check } from '../../core/shared/assertions.js'
import { digest } from '../../core/shared/hash.js'
import { resolveAdoption } from './adoption-layout.js'
import { profileOf, slug } from './project/input.js'
import { markProject, openWorkspace, plainDirectory } from './project/workspace.js'
import {
  copySnapshot,
  externalPath,
  safeEntry,
  snapshot,
  type SnapshotEntry,
} from './toolkit/files.js'
import { CORE, initialTools, PROJECT, STATE_DIR } from './toolkit/release.js'

const TOOL_DIRECTORIES = ['tools', 'tools/config', CORE, 'tools/custom']

function occupiedPaths(entries: SnapshotEntry[], files: string[]) {
  const occupied = new Set(entries.map(({ path }) => path.toLowerCase()))
  const invalidDirectories = new Set(
    entries
      .filter(({ path, kind }) => kind !== 'directory' || path !== path.toLowerCase())
      .map(({ path }) => path.toLowerCase()),
  )
  return [
    ...files.filter((file) => occupied.has(file.toLowerCase())),
    ...TOOL_DIRECTORIES.filter((path) => invalidDirectories.has(path)),
  ]
}

function inventory(source: string, profile: ReturnType<typeof profileOf>) {
  plainDirectory(source)
  const entries = snapshot(source)
  const additions = initialTools(profile)
  const paths = [PROJECT, ...Object.keys(additions)]
  const conflicts = occupiedPaths(entries, paths)
  if (!conflicts.includes('tools')) {
    check(!safeEntry(source, STATE_DIR), 'Existing toolkit journal requires review')
  }
  check(
    entries.some((entry) => entry.kind === 'file' && entry.path === 'package.json'),
    'Expected a Node automation project',
  )
  check(
    entries.some(
      (entry) => entry.kind === 'file' && /\.(spec|cy|test)\.[cm]?[jt]sx?$/u.test(entry.path),
    ),
    'Expected an existing test suite',
  )
  return { entries, additions, conflicts, paths }
}

function install(copy: string, files: Record<string, string>) {
  for (const directory of TOOL_DIRECTORIES) mkdirSync(join(copy, directory), { recursive: true })
  for (const [path, content] of Object.entries(files)) {
    writeFileSync(join(copy, path), content, { flag: 'wx' })
  }
}

/** Stage a reviewed toolkit in a fresh copy. The existing suite and its scripts remain untouched. */
export function adoptCommand(root: string, args: string[]) {
  const [directory, src, executor, project, productId, confirmation] = args
  check(
    directory && src && executor && project && productId && args.length <= 6,
    'Expected adopt WORKSPACE SOURCE PROFILE NAME PRODUCT [fingerprint]',
  )
  const workspace = openWorkspace(root, directory)
  const source = resolve(root, src)
  check(!source.startsWith('\\\\'), 'Expected a local automation suite')
  const name = slug(project, 'project name')
  const product = slug(productId, 'product')
  const profile = profileOf(executor)
  const copy = externalPath(root, source, join(workspace, name))
  check(!existsSync(copy), 'Adoption needs a fresh destination')
  const { entries, additions, conflicts, paths } = inventory(source, profile)
  const identity = { name, product, profile, adoption: resolveAdoption(profile, entries) }
  const fingerprint = digest(JSON.stringify({ source, copy, identity, entries, additions }))
  const details = {
    source,
    copy,
    ...identity,
    files: entries.length,
    paths,
    conflicts,
    fingerprint,
  }
  if (conflicts.length) return { ...details, status: 'blocked' }
  if (confirmation === undefined) return { ...details, status: 'preview' }
  check(fingerprint === confirmation, 'Stale adoption preview')
  copySnapshot(source, copy, entries)
  check(
    isDeepStrictEqual(snapshot(copy), entries) && isDeepStrictEqual(snapshot(source), entries),
    'Changed suite during adoption',
  )
  install(copy, additions)
  markProject(copy, identity)
  return { ...details, status: 'staged' }
}
