import type { BigIntStats } from 'node:fs'
import { lstat } from 'node:fs/promises'

import { lineId } from '../../src/context/knowledge/merge.js'
import { parseItem } from '../../src/context/knowledge/validation.js'
import { boundedText, redact, scopedPath } from '../../src/context/safety.js'
import { hasErrorCode, requireThat } from '../../src/core/shared/assertions.js'
import { digest } from '../../src/core/shared/hash.js'
import type { PreparationConfig } from './config.js'
import { type Discovery, sourceKind } from './discovery.js'
import { sameEntry } from './staging.js'

const maxFileBytes = 256 * 1024
const maxReadBytes = 64 * 1024 * 1024

export interface PreparedSource {
  id: string
  /** Path in the original. The copy keeps it below inputs/. */
  path: string
  input: string
  kind: ReturnType<typeof sourceKind>
  title: string
  hash: string
  content: string
  /** Raw size, non-empty lines and serialized size, as counted by the knowledge batch limits. */
  bytes: number
  records: number
  weight: number
}

type Withheld = { reason: string }

function unreadableReason(error: unknown) {
  if (error instanceof Error && error.message === 'unsupported-file') return 'conteúdo binário'
  if (hasErrorCode(error, 'ERR_ENCODING_INVALID_ENCODED_DATA')) return 'texto fora de UTF-8'
  return null
}

/** The decoder drops a byte order mark. Restore it so the copy and its hash match the original. */
function originalContent(text: string, size: number) {
  const missing = size - Buffer.byteLength(text)
  requireThat(missing === 0 || missing === 3, 'changed-file')
  return missing ? '\uFEFF' + text : text
}

async function locate(root: string, path: string) {
  const file = await scopedPath(root, path)
  return { file, entry: await lstat(file, { bigint: true }) }
}

/** A parent folder may become a link after the first check, so repeat it before using the text. */
async function requireUnchanged(root: string, path: string, before: BigIntStats) {
  const { entry } = await locate(root, path)
  requireThat(
    sameEntry(before, entry) && before.size === entry.size && before.mtimeNs === entry.mtimeNs,
    'changed-file',
  )
}

async function readOriginal(
  root: string,
  path: string,
  budget: { remaining: number },
): Promise<Withheld | { content: string } | null> {
  const { file, entry } = await locate(root, path)
  const size = Number(entry.size)
  if (entry.nlink !== 1n) return { reason: 'arquivo com mais de um link' }
  if (size > maxFileBytes) return { reason: 'arquivo acima de 256 KB' }
  if (size > budget.remaining) return null
  // Decoding can fail after reading every byte. Charge the file before opening it.
  budget.remaining -= size
  try {
    const content = originalContent(await boundedText(file, size), size)
    await requireUnchanged(root, path, entry)
    return { content }
  } catch (error) {
    const reason = unreadableReason(error)
    if (!reason) throw error
    return { reason }
  }
}

function unsafeReason(content: string, kind: PreparedSource['kind']) {
  if (!content.trim()) return 'arquivo vazio'
  if (redact(content) !== content) return 'possível segredo ou caractere de controle'
  // The import would turn these lines into claims or synonyms that nobody reviewed.
  // Stay within one line: crossing blank lines would make this search quadratic.
  if (/^[^\S\r\n\u2028\u2029]*@claim\b/m.test(content))
    return 'declaração @claim exige revisão manual'
  const header = content.slice(0, 1000)
  if (kind !== 'document' && /@generated\b|code generated\b.*do not edit/i.test(header))
    return 'arquivo gerado'
  return null
}

function measure(
  source: Pick<PreparedSource, 'id' | 'input'>,
  content: string,
  config: PreparationConfig,
) {
  const origin = source.input + ' · ' + config.component + '@' + config.revision
  let records = 0
  let weight = 0
  for (const [index, raw] of content.split(/\r\n?|\n/).entries()) {
    const text = raw.trim()
    if (!text) continue
    const line = index + 1
    const item = parseItem({
      id: lineId(source.id, line),
      source: source.id,
      kind: 'document',
      version: config.scope.version,
      origin,
      line,
      text,
    })
    records += 1
    weight += Buffer.byteLength(JSON.stringify(item)) + 1
  }
  return { records, weight }
}

function prepare(
  path: string,
  content: string,
  config: PreparationConfig,
): Withheld | PreparedSource {
  const kind = sourceKind(path)
  const reason = unsafeReason(content, kind)
  if (reason) return { reason }
  const source = { id: 'fonte-' + digest(path).slice(0, 16), input: 'inputs/' + path }
  const heading =
    kind === 'document' ? /^\uFEFF?#{1,3}[ \t]+(\S.*)$/m.exec(content)?.[1] : undefined
  try {
    const size = measure(source, content, config)
    const title = heading?.trim().slice(0, 120) ?? ''
    const bytes = Buffer.byteLength(content)
    return { ...source, ...size, bytes, path, kind, title, content, hash: digest(content) }
  } catch {
    return { reason: 'linha longa demais ou origem fora do limite' }
  }
}

async function candidate(
  root: string,
  path: string,
  config: PreparationConfig,
  budget: { remaining: number },
) {
  const original = await readOriginal(root, path, budget)
  if (!original || 'reason' in original) return original
  return prepare(path, original.content, config)
}

/** Withhold each unsafe file with its reason. A failed read blocks the whole preparation. */
export async function readSources(
  root: string,
  found: Discovery,
  config: PreparationConfig,
  limit = maxReadBytes,
) {
  const sources: PreparedSource[] = []
  const omissions = [...found.omissions]
  const blockers = [...found.blockers]
  const names = new Set<string>()
  const budget = { remaining: Math.min(limit, maxReadBytes) }
  for (const path of blockers.length ? [] : found.files) {
    const name = path.normalize('NFC').toLowerCase()
    if (names.has(name)) {
      omissions.push({ path, reason: 'nome repetido, com diferença só de maiúsculas ou acentos' })
      continue
    }
    names.add(name)
    try {
      const result = await candidate(root, path, config, budget)
      if (!result) {
        blockers.push(
          'Volume acima do limite de leitura. Restrinja "folders" a uma parte do produto.',
        )
        break
      }
      if ('reason' in result) omissions.push({ path, reason: result.reason })
      else sources.push(result)
    } catch {
      blockers.push('Arquivo ilegível ou alterado durante a leitura: ' + path)
    }
  }
  return { sources, omissions, blockers }
}
