import {
  closeSync,
  fstatSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  rmdirSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { join, resolve } from 'node:path'

import type { Files } from './types.js'

interface Created {
  path: string
  dev: number
  ino: number
  directory: boolean
}

function verifyWorkspace(root: string) {
  const manifest = join(root, 'package.json')
  if (!lstatSync(root).isDirectory() || !lstatSync(manifest, { throwIfNoEntry: false })?.isFile()) {
    throw new Error('Run from the root of QA Intelligence')
  }
  const metadata: unknown = JSON.parse(readFileSync(manifest, 'utf8').replace(/^\uFEFF/, ''))
  if (
    !metadata ||
    typeof metadata !== 'object' ||
    !('name' in metadata) ||
    metadata.name !== 'qa-intelligence'
  ) {
    throw new Error('Run from the root of QA Intelligence')
  }
}

function inspect(parent: string, segment: string) {
  const spelling = readdirSync(parent).find(
    (entry) => entry.toLowerCase() === segment.toLowerCase(),
  )
  if (spelling && spelling !== segment)
    throw new Error('Path case conflict: ' + join(parent, spelling))
  return lstatSync(join(parent, segment), { throwIfNoEntry: false })
}

function segments(path: string) {
  const parts = path.split('/')
  if (!parts.every((item) => /^[a-z0-9][a-z0-9.-]*$/i.test(item)))
    throw new Error('Invalid output path: ' + path)
  return parts
}

// Scaffolds own the complete skill and evaluation directories, including partially existing ones.
function preflight(root: string, path: string) {
  const parts = segments(path)
  let parent = root
  for (const [index, segment] of parts.entries()) {
    const info = inspect(parent, segment)
    if (!info) return
    const target = join(parent, segment)
    if (index === parts.length - 1 || parts[index - 1] === 'skills' || !info.isDirectory()) {
      throw new Error('Existing or unsupported destination: ' + target)
    }
    parent = target
  }
}

function createParents(root: string, path: string, created: Created[]) {
  let parent = root
  for (const segment of segments(path).slice(0, -1)) {
    const info = inspect(parent, segment)
    const directory = join(parent, segment)
    if (!info) {
      mkdirSync(directory)
      const { dev, ino } = lstatSync(directory)
      created.push({ path: directory, dev, ino, directory: true })
    } else if (!info.isDirectory()) {
      throw new Error('Expected a directory: ' + directory)
    }
    parent = directory
  }
}

function createFile(root: string, path: string, content: string, created: Created[]) {
  createParents(root, path, created)
  const file = join(root, path)
  const descriptor = openSync(file, 'wx')
  try {
    const { dev, ino } = fstatSync(descriptor)
    created.push({ path: file, dev, ino, directory: false })
    writeFileSync(descriptor, content, 'utf8')
  } finally {
    closeSync(descriptor)
  }
}

function rollback(created: Created[]) {
  const retained: string[] = []
  for (const item of created.reverse()) {
    try {
      const current = lstatSync(item.path, { throwIfNoEntry: false })
      if (!current) continue
      if (current.dev !== item.dev || current.ino !== item.ino || current.isSymbolicLink()) {
        retained.push(item.path)
        continue
      }
      if (item.directory) rmdirSync(item.path)
      else unlinkSync(item.path)
    } catch {
      retained.push(item.path)
    }
  }
  return retained
}

/** Reject conflicts before writing and only undo entries this call created on an ordinary failure. */
export function writeComponent(directory: string, files: Files): void {
  const root = resolve(directory)
  verifyWorkspace(root)
  for (const path of Object.keys(files)) preflight(root, path)
  const created: Created[] = []
  try {
    for (const [path, content] of Object.entries(files)) createFile(root, path, content, created)
  } catch (error) {
    const retained = rollback(created)
    if (retained.length)
      throw new Error('Inspect remaining entries: ' + retained.join(', '), { cause: error })
    throw error
  }
}
