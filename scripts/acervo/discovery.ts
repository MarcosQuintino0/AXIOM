import type { Dirent } from 'node:fs'
import { lstat, opendir } from 'node:fs/promises'
import { extname } from 'node:path'

import { safeLabel, safeRelative, scopedPath } from '../../src/context/safety.js'
import { requireThat } from '../../src/core/shared/assertions.js'
import { sameEntry } from './staging.js'

const limits = { entries: 20000, files: 2000, depth: 24 }
const tooLarge = 'Pastas grandes demais. Restrinja "folders" a uma parte do produto.'
const generated = new Set(
  (
    'node_modules bower_components vendor dist build out target bin obj coverage ' +
    'generated __generated__ __pycache__ venv tmp temp logs'
  ).split(' '),
)
const documents = new Set('.md .mdx .txt .rst .adoc'.split(' '))
const programs = new Set(
  (
    '.ts .tsx .mts .cts .js .jsx .mjs .cjs .vue .svelte .py .java .kt .cs .go .rb .php ' +
    '.scala .rs .swift .sql .feature'
  ).split(' '),
)

export interface Omission {
  path: string
  reason: string
}

/** Blockers mean the listing itself is incomplete, so nothing may be prepared from it. */
export interface Discovery {
  files: string[]
  omissions: Omission[]
  blockers: string[]
}

interface Folder {
  path: string
  depth: number
}

/** Classify by name only. The content never decides what a source is allowed to assert. */
export function sourceKind(path: string) {
  if (documents.has(extname(path).toLowerCase())) return 'document' as const
  const folder = /(?:^|\/)(?:tests?|__tests__|specs?|e2e|cypress)\//i.test(path)
  const name = /(?:[._-](?:test|spec)\.\w+|\/test_[^/]+|Tests?\.\w+|\.feature)$/.test('/' + path)
  return folder || name ? ('test' as const) : ('code' as const)
}

function fileOmission(entry: Dirent) {
  if (!entry.isFile()) return 'tipo de arquivo especial'
  if (/[.-](?:min|bundle)\.\w+$/i.test(entry.name)) return 'arquivo gerado'
  const extension = extname(entry.name).toLowerCase()
  return documents.has(extension) || programs.has(extension) ? null : 'formato não suportado'
}

/** Treat assessment directories consistently at the root and inside the collection. */
export function isAssessmentFolder(name: string) {
  return /^(?:evals|benchmarks)$/i.test(name)
}

/** Explain why a folder name is never entered, whether found by the walk or granted by name. */
export function folderOmission(name: string) {
  if (name.startsWith('.')) return 'pasta oculta'
  if (isAssessmentFolder(name)) return 'pasta de avaliação'
  return generated.has(name.toLowerCase()) ? 'pasta gerada ou de dependências' : null
}

function omission(entry: Dirent, path: string) {
  if (entry.isSymbolicLink()) return 'link simbólico'
  if (safeRelative('inputs/' + path) !== 'inputs/' + path) return 'caminho privado ou inseguro'
  return entry.isDirectory() ? folderOmission(entry.name) : fileOmission(entry)
}

/** Stop at the first excess entry. Only a complete listing has a deterministic order. */
async function boundedListing(folder: string, allowance: number) {
  const entries: Dirent[] = []
  for await (const entry of await opendir(folder)) {
    if (entries.length >= allowance) return null
    entries.push(entry)
  }
  return entries.sort((left, right) => (left.name < right.name ? -1 : 1))
}

/** Check the folder again after listing, in case a link replaced it or one of its parents. */
async function stableListing(root: string, path: string, allowance: number) {
  const folder = await scopedPath(root, path)
  const before = await lstat(folder, { bigint: true })
  const entries = await boundedListing(folder, allowance)
  const after = await lstat(await scopedPath(root, path), { bigint: true })
  requireThat(sameEntry(before, after), 'changed-folder')
  return entries
}

async function list(root: string, folder: Folder, found: Discovery, allowance: number) {
  if (folder.depth > limits.depth) {
    found.blockers.push('Pastas profundas demais em ' + safeLabel(folder.path))
    return []
  }
  try {
    const entries = await stableListing(root, folder.path, allowance)
    if (!entries) found.blockers.push(tooLarge)
    return entries ?? []
  } catch {
    found.blockers.push('Pasta ausente, ilegível ou com link: ' + safeLabel(folder.path))
    return []
  }
}

function register(entry: Dirent, folder: Folder, found: Discovery): Folder[] {
  const path = folder.path === '.' ? entry.name : folder.path + '/' + entry.name
  const reason = omission(entry, path)
  if (reason) {
    found.omissions.push({ path: safeLabel(path, 500), reason })
    return []
  }
  if (entry.isDirectory()) return [{ path, depth: folder.depth + 1 }]
  found.files.push(path)
  return []
}

/** List only granted folders, without opening files or following links. */
export async function discover(
  root: string,
  folders: string[],
  bounds: { entries: number; files: number } = limits,
): Promise<Discovery> {
  const found: Discovery = { files: [], omissions: [], blockers: [] }
  const pending: Folder[] = folders.map((path) => ({ path, depth: 0 }))
  const seen = new Set<string>()
  let entries = 0
  for (let folder = pending.pop(); folder; folder = pending.pop()) {
    if (seen.has(folder.path)) continue
    seen.add(folder.path)
    const children = await list(root, folder, found, bounds.entries - entries)
    if (found.blockers.includes(tooLarge)) break
    entries += children.length
    for (const entry of children) {
      pending.push(...register(entry, folder, found))
      if (found.files.length <= bounds.files) continue
      found.blockers.push(tooLarge)
      return found
    }
  }
  found.files.sort()
  return found
}
