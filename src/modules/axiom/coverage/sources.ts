/**
 * Read-only reading of the local folders registered for one product. Only known kinds of files
 * are opened, private names and links are skipped, and nothing is written or executed.
 */
import type { Dirent } from 'node:fs'
import { lstat, readdir } from 'node:fs/promises'
import { join } from 'node:path'

import { boundedText, redact, safeRelative } from '../../../context/safety.js'
import { isRecord } from '../../../contracts/record.js'
import { digest } from '../../../core/shared/hash.js'
import type { Product, Repository } from '../products.js'
import { type SourceGroup, sourceGroups, type WatchGroup } from './model.js'

export type FileKind =
  'frontend' | 'script' | 'contract' | 'document' | 'test' | 'junit' | 'package'

export interface SourceFile {
  /** Repository and path, such as `loja/web:src/routes.ts`. */
  key: string
  path: string
  kind: FileKind
  content: string
  digest: string
  /** Last change of the file on disk, in milliseconds. */
  changed: number
}
export interface Reading {
  files: SourceFile[]
  gaps: string[]
  /** Files that exist but could not be read now. Their last reading stays valid. */
  unread: string[]
}

const limits = { files: 2000, entries: 20_000, file: 1024 * 1024, total: 32 * 1024 * 1024 }
const skipped =
  /^(?:\..*|node_modules|dist|build|out|coverage|vendor|target|bin|obj|tmp|temp|__pycache__|playwright-report)$/i
/** Folders of tools that can also be a subject of the product, such as a screen of vendors. */
const subject = /^(?:vendor|target|coverage)$/i
const screenFolder = /(?:^|\/)(?:pages|views|screens|routes|telas|paginas|features)(?:\/|$)/i
const ownFolder = /(?:^|\/)(?:src|app|docs)(?:\/|$)/i
const generated = /^(?:\..*|node_modules|__pycache__|playwright-report)$/i
const frontend = /\.(?:html?|vue|svelte|jsx|tsx)$/i
const script = /\.(?:[cm]?[jt]s|py|java)$/i
const testPath =
  /(?:^|\/)(?:tests?|e2e|specs?|__tests__|cypress)\/|[._](?:test|spec|cy)\.[^/]+$|(?:^|\/)test_[^/]+\.py$/i
const notProductDocument =
  /(?:^|\/)(?:(?:readme|changelog|contributing|code_of_conduct)[^/]*|(?:agents|claude|security|licen[cs]e|licen[cç]a)(?:[-_.](?:[a-z]{2}(?:[-_][a-z]{2})?|(?:mit|apache|bsd|[al]?gpl|mpl|isc|third|commercial|software)[^/]*|\d[^/]*))?)\.md$/i
const junitName = /(?:^|\/)(?:[^/]*junit[^/]*|test-results?|results?)\.xml$/i
const contractName = /(?:openapi|swagger|contrato)[^/]*\.json$/i
const contractYaml = /(?:openapi|swagger|contrato)[^/]*\.ya?ml$/i

function testKind(path: string): FileKind | undefined {
  if (junitName.test(path)) return 'junit'
  return script.test(path) || /\.[jt]sx$/i.test(path) ? 'test' : undefined
}

/** Kind of a file by its name. Undefined means that AXIOM never opens it. */
export function kindOf(path: string, role: Repository['role']): FileKind | undefined {
  if (role === 'tests') return testKind(path)
  if (path === 'package.json') return 'package'
  if (contractName.test(path)) return 'contract'
  if (/\.(?:md|feature)$/i.test(path))
    return notProductDocument.test(path.normalize('NFC')) ? undefined : 'document'
  if (testPath.test(path) && (script.test(path) || frontend.test(path))) return 'test'
  if (script.test(path)) return /\.d\.ts$/i.test(path) ? undefined : 'script'
  return frontend.test(path) ? 'frontend' : undefined
}

/** Announced kind of a change in this file. */
export function watchOf(kind: FileKind): WatchGroup {
  if (kind === 'test' || kind === 'junit') return 'tests'
  return kind === 'document' || kind === 'contract' ? 'rules' : 'code'
}

const needed: Record<SourceGroup, readonly FileKind[]> = {
  frontend: ['frontend', 'script'],
  documents: ['document'],
  // Scripts also reveal operations that the contract does not describe.
  contract: ['contract', 'script'],
  tickets: [],
}

/** Kinds that the choices of the person allow. Tests, results and the version are always read. */
export const kindsFor = (picked: readonly SourceGroup[]): ReadonlySet<FileKind> =>
  new Set<FileKind>(['test', 'junit', 'package', ...picked.flatMap((group) => needed[group])])

/** Line endings and spaces at the end of a line are not a change. */
const contentDigest = (content: string) =>
  digest(content.replaceAll(/[ \t]*\r?\n/g, '\n').trimEnd())

interface Candidate {
  key: string
  path: string
  file: string
  kind: FileKind
}
interface Walk {
  kinds: ReadonlySet<FileKind>
  found: Candidate[]
  gaps: string[]
  entries: number
  full: boolean
}

/** Name that can be shown. Anything that looks like a credential shows only its folder. */
function shownName(path: string): string {
  const plain = /^[\p{L}\p{M}\p{N} ._\-/()[\]@+$]{1,200}$/u.test(path) && redact(path) === path
  if (plain) return path
  const folder = path.split('/').slice(0, -1).join('/')
  return folder ? `um item de ${shownName(folder)}` : 'um item da pasta principal'
}

/** Files with a private name stay closed. The person only learns that they were left out. */
function closed({ name }: Repository, path: string, state: Walk) {
  const parts = path.split('/')
  const size = parts.findIndex((_part, index) => !safeRelative(parts.slice(0, index + 1).join('/')))
  const blocked = parts.slice(0, size + 1).join('/')
  const text = `${name}: ${shownName(blocked)} não foi aberto, porque o nome parece privado.`
  if (!state.gaps.includes(text)) state.gaps.push(text)
}

function consider(repository: Repository, path: string, state: Walk) {
  const yaml = repository.role === 'product' && contractYaml.test(path)
  if (yaml && state.kinds.has('contract'))
    state.gaps.push(`${shownName(path)} está em YAML. O mapa lê o contrato somente em JSON.`)
  const kind = kindOf(path, repository.role)
  if (!kind || !state.kinds.has(kind)) return
  if (!safeRelative(path)) return closed(repository, path, state)
  const file = join(repository.folder, path)
  state.found.push({ key: `${repository.name}:${path}`, path, file, kind })
}

/** Whether a folder or a link stays out. The person is told when it can belong to the product. */
function isLeftOut(repository: Repository, folder: string, child: Dirent, state: Walk) {
  const path = folder ? `${folder}/${child.name}` : child.name
  const about = `${repository.name}: ${shownName(path)}`
  if (child.isSymbolicLink()) {
    const useful = !child.name.includes('.') || kindOf(path, repository.role)
    if (useful && !skipped.test(child.name)) state.gaps.push(`${about} é um atalho e não foi lido.`)
    return true
  }
  if (!skipped.test(child.name)) return false
  if (subject.test(child.name) && screenFolder.test(folder)) return false
  if (child.isDirectory() && !generated.test(child.name) && ownFolder.test(folder))
    state.gaps.push(`${about} não foi lida, porque o nome é de pasta gerada ou de dependências.`)
  return true
}

async function walk(repository: Repository, folder: string, state: Walk): Promise<void> {
  const children = await readdir(join(repository.folder, folder), { withFileTypes: true })
  for (const child of children.toSorted((a, b) => a.name.localeCompare(b.name))) {
    if (++state.entries > limits.entries || state.found.length >= limits.files) {
      state.full = true
      return
    }
    if (isLeftOut(repository, folder, child, state)) continue
    const path = folder ? `${folder}/${child.name}` : child.name
    if (child.isDirectory()) await walk(repository, path, state)
    else if (child.isFile()) consider(repository, path, state)
  }
}

/** Files already read, so that a visit without changes only looks at names and dates. */
export type FileCache = Map<string, SourceFile & { stamp: string }>

interface Loaded {
  file: SourceFile
  /** Size on disk, which is what the limit of the reading counts. */
  bytes: number
}

/** The next file does not fit in what is left of the reading, and it was not opened. */
class TooMuch extends Error {}

async function load(candidate: Candidate, cache: FileCache, room: number): Promise<Loaded> {
  const { key, path, file, kind } = candidate
  const info = await lstat(file)
  if (info.size > limits.file) throw new Error('unsupported-file')
  if (info.size > room) throw new TooMuch()
  const stamp = `${info.size}:${info.mtimeMs}:${info.ino}`
  const known = cache.get(key)
  if (known?.stamp === stamp && known.kind === kind) return { file: known, bytes: info.size }
  // The file can grow after its size was seen, so the room also limits what is read.
  const content = await boundedText(file, Math.min(limits.file, room))
  const read = { key, path, kind, content, digest: contentDigest(content), changed: info.mtimeMs }
  cache.set(key, { ...read, stamp })
  return { file: read, bytes: Math.max(info.size, Buffer.byteLength(content)) }
}

/** A folder that cannot be opened is a failure: an empty reading would erase the map. */
export class SourceFailure extends Error {}

async function requireFolder({ folder }: Repository) {
  const info = await lstat(folder)
  if (!info.isDirectory() || info.isSymbolicLink()) throw new Error('not-a-folder')
}

async function listFiles(repository: Repository, state: Walk) {
  try {
    await requireFolder(repository)
    await walk(repository, '', state)
  } catch (error) {
    throw new SourceFailure(`Não foi possível ler a pasta de ${repository.name}.`, { cause: error })
  }
  // The first notices are never cut from a long list.
  if (state.full)
    state.gaps.unshift(`${repository.name} tem arquivos demais. Parte ficou fora da leitura.`)
}

/** Known files that an incomplete list did not reach. Nobody can say that they were removed. */
function unreached({ name, role }: Repository, known: readonly string[], state: Walk) {
  if (!state.full) return []
  const found = new Set(state.found.map((candidate) => candidate.key))
  return known.filter((key) => {
    if (!key.startsWith(`${name}:`) || found.has(key)) return false
    const kind = kindOf(key.slice(name.length + 1), role)
    return !!kind && state.kinds.has(kind)
  })
}

function forget(cache: FileCache, files: readonly SourceFile[]) {
  const present = new Set(files.map((file) => file.key))
  for (const key of cache.keys()) if (!present.has(key)) cache.delete(key)
}

const maxGaps = 50
/** A long list says how many notices it left out. */
const shortList = (gaps: string[]) =>
  gaps.length > maxGaps
    ? [...gaps.slice(0, maxGaps - 1), `Há mais ${gaps.length - maxGaps + 1} avisos de leitura.`]
    : gaps

/** Open the files in order. The first one that does not fit ends the reading. */
async function loadAll(candidates: readonly Candidate[], cache: FileCache, gaps: string[]) {
  const files: SourceFile[] = []
  const unread: string[] = []
  let room = limits.total
  for (const [index, candidate] of candidates.entries()) {
    try {
      const { file, bytes } = await load(candidate, cache, room)
      room -= bytes
      files.push(file)
    } catch (error) {
      if (error instanceof TooMuch) {
        const rest = candidates.slice(index).map(({ key }) => key)
        const count = rest.length === 1 ? '1 arquivo ficou' : `${rest.length} arquivos ficaram`
        gaps.unshift(`As fontes passam de 32 MB. ${count} fora da leitura.`)
        return { files, unread: [...unread, ...rest] }
      }
      unread.push(candidate.key)
      gaps.push(`${candidate.path} não pôde ser lido por tamanho ou formato.`)
    }
  }
  return { files, unread }
}

export interface ReadingOptions {
  /** Files read before, so that a repeated reading only opens what changed. */
  cache?: FileCache
  /** Kinds that may be opened. Every known kind by default. */
  kinds?: ReadonlySet<FileKind>
  /** Files that the map already has. */
  known?: readonly string[]
}

/** Read the allowed files of the registered local folders. */
export async function readFiles(
  product: Product,
  { cache = new Map(), kinds = kindsFor(sourceGroups), known = [] }: ReadingOptions = {},
): Promise<Reading> {
  const gaps: string[] = []
  const candidates: Candidate[] = []
  const missed: string[] = []
  for (const repository of product.repositories) {
    if (!repository.folder) {
      gaps.push(`${repository.name} não tem pasta local vinculada.`)
      continue
    }
    const state: Walk = { kinds, found: [], gaps, entries: 0, full: false }
    await listFiles(repository, state)
    candidates.push(...state.found)
    missed.push(...unreached(repository, known, state))
  }
  const { files, unread } = await loadAll(candidates, cache, gaps)
  forget(cache, files)
  gaps.push(...versionGap(files))
  return { files, gaps: shortList(gaps), unread: [...unread, ...missed] }
}

/** Only the `package.json` in the root of each repository. Nothing else is listed or opened. */
export async function readPackages({ repositories }: Product): Promise<SourceFile[]> {
  const files: SourceFile[] = []
  for (const repository of repositories) {
    const { name, folder, role } = repository
    if (!folder || role !== 'product') continue
    const path = 'package.json'
    const file = join(folder, path)
    try {
      await requireFolder(repository)
      const candidate = { key: `${name}:${path}`, path, file, kind: 'package' } as const
      files.push((await load(candidate, new Map(), limits.file)).file)
    } catch {
      // Without a readable package the person types the version.
      continue
    }
  }
  return files
}

/** Version in the root of one `package.json`. The same name inside another object is not it. */
function versionIn({ kind, content }: SourceFile) {
  if (kind !== 'package') return ''
  try {
    const data: unknown = JSON.parse(content.replace(/^\uFEFF/, ''))
    const version = isRecord(data) && typeof data.version === 'string' ? data.version.trim() : ''
    return version.length <= 60 && !/[\p{Cc}"\\]/u.test(version) ? version : ''
  } catch {
    return ''
  }
}

/** Version declared by the product, in the first repository that has one. */
export function declaredVersion(files: readonly SourceFile[]) {
  return files.map(versionIn).find(Boolean) ?? ''
}

/** Several applications can have their own versions, and the map only suggests one. */
function versionGap(files: readonly SourceFile[]) {
  const found = files.flatMap((file) => {
    const version = versionIn(file)
    return version ? [`${file.key} (${version})`] : []
  })
  if (new Set(files.map(versionIn).filter(Boolean)).size < 2) return []
  return [
    `Os repositórios declaram versões diferentes: ${found.join(', ')}. O mapa sugere a primeira.`,
  ]
}
