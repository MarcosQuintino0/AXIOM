import { createHash, randomUUID } from 'node:crypto'
import { mkdir, rename, unlink, writeFile } from 'node:fs/promises'
import path from 'node:path'

import { hasErrorCode } from '../core/shared/assertions.js'
import type { EvidenceGap, MissionSources } from './evidence-types.js'
import { boundedText, redact, safeRelative, scopedPath } from './safety.js'

type SourceKind = 'document' | 'source' | 'test'

export interface SourceProvenance {
  source: string
  kind: SourceKind
  sha256: string
}

export interface SourceExcerpt {
  source: string
  kind: SourceKind
  startLine: number
  endLine: number
  text: string
}

export interface SourceCacheStats {
  hits: number
  misses: number
}

interface Tokenization {
  tokens: string[][]
  hit: boolean
  writeFailed?: boolean
}

const maxFile = 256 * 1024
const maxCacheEntry = 1024 * 1024
const commonWords = new Set(
  'the and for with from this that should teste testes validar verificar validar quando para uma como pelo pela sobre com dos das nos nas que sua seu voce nao tem caso quero modo pode execute fluxo testar'.split(
    ' ',
  ),
)

/** Normalize and tokenize terms for relevance scoring. */
export function words(value: string) {
  const normalized = value
    .replace(/([a-z\d])([A-Z])/g, '$1 $2')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
  return (normalized.match(/[\p{L}\p{N}][\p{L}\p{N}-]{1,45}/gu) ?? [])
    .flatMap((word) => word.split('-'))
    .filter((word) => word.length > 1 && !commonWords.has(word))
}

/** Recognize test paths and test filename conventions. */
export function isTest(source: string) {
  return /(?:^|\/)(?:tests?|specs?|e2e|__tests__|cypress)\/|(?:^|[/._-])(?:test|spec|e2e)(?:[._-]|$)/i.test(
    source,
  )
}

async function prepareCache(root: string, cacheDir: unknown) {
  if (typeof cacheDir !== 'string') throw new Error('invalid-cache-path')
  const input = path.isAbsolute(cacheDir) ? path.relative(root, cacheDir) : cacheDir
  const relative = safeRelative(input)
  if (!relative) throw new Error('invalid-cache-path')
  let current = ''
  for (const part of relative.split('/')) {
    current = current ? `${current}/${part}` : part
    try {
      await scopedPath(root, current)
    } catch (error) {
      if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error
      await mkdir(path.join(root, current), { mode: 0o700 }).catch((mkdirError: unknown) => {
        if (!hasErrorCode(mkdirError, 'EEXIST')) throw mkdirError
      })
      await scopedPath(root, current)
    }
  }
  return relative
}

async function tokenize(
  root: string,
  cache: string | undefined,
  lines: string[],
  hash: string,
): Promise<Tokenization> {
  const relative = `${cache}/v1-${hash}.json`
  if (cache) {
    try {
      const cached: unknown = JSON.parse(
        await boundedText(await scopedPath(root, relative), maxCacheEntry),
      )
      if (
        typeof cached === 'object' &&
        cached !== null &&
        'hash' in cached &&
        cached.hash === hash &&
        'tokens' in cached &&
        Array.isArray(cached.tokens) &&
        cached.tokens.length === lines.length &&
        cached.tokens.every(
          (tokens: unknown): tokens is string[] =>
            Array.isArray(tokens) &&
            tokens.length <= 40 &&
            tokens.every(
              (token) => typeof token === 'string' && /^[\p{L}\p{N}]{2,46}$/u.test(token),
            ),
        )
      ) {
        return { tokens: cached.tokens, hit: true }
      }
    } catch {
      // A missing or damaged cache entry can be regenerated from the source.
    }
  }
  const tokens = lines.map((line) => [...new Set(words(line.slice(0, 1000)))].slice(0, 40))
  if (cache) {
    const data = JSON.stringify({ hash, tokens })
    if (Buffer.byteLength(data) < maxCacheEntry) {
      const temporary = path.join(root, cache, `${randomUUID()}.tmp`)
      try {
        await scopedPath(root, cache)
        await writeFile(temporary, data, { flag: 'wx', mode: 0o600 })
        await rename(temporary, path.join(root, relative))
      } catch {
        await unlink(temporary).catch(() => {})
        return { tokens, hit: false, writeFailed: true }
      }
    }
  }
  return { tokens, hit: false }
}

/** Rank declared source paths and collect bounded, redacted excerpts. */
export async function sourceEvidence(
  root: string,
  mission: MissionSources,
  terms: ReadonlySet<string>,
  cacheDir: unknown,
  gaps: EvidenceGap[],
) {
  const excerpts: (SourceExcerpt & { score: number })[] = []
  const provenance: SourceProvenance[] = []
  const candidates = new Map<string, SourceKind>()
  const cacheInfo: SourceCacheStats = { hits: 0, misses: 0 }
  let cache
  if (cacheDir != null) {
    try {
      cache = await prepareCache(root, cacheDir)
    } catch {
      gaps.push({ code: 'cache-unavailable' })
    }
  }
  for (const [field, kind] of [
    ['documents', 'document'],
    ['sources', 'source'],
  ] as const) {
    const values = mission[field]
    if (!values || !Array.isArray(values)) continue
    if (values.length > 80) gaps.push({ code: 'source-limit' })
    // Rank names, not contents, before applying the I/O budget. A relevant
    // module may be declared after a large set of unrelated translations.
    const declared: unknown[] = values.slice(0, 4096)
    const weighted = declared.map((requested) => {
      const file = safeRelative(requested)
      const matches = file ? new Set(words(file).filter((term) => terms.has(term))) : new Set()
      return { requested, score: matches.size }
    })
    if (declared.length > 80 || candidates.size + declared.length > 80)
      weighted.sort((a, b) => b.score - a.score)
    for (const { requested } of weighted.slice(0, 80)) {
      const source = safeRelative(requested)
      if (!source || (cache && source.startsWith(`${cache}/`))) {
        gaps.push({ code: 'source-path-omitted' })
        continue
      }
      if (!candidates.has(source)) candidates.set(source, isTest(source) ? 'test' : kind)
    }
  }
  if (candidates.size > 80) gaps.push({ code: 'source-limit' })
  for (const [source, kind] of [...candidates].slice(0, 80)) {
    try {
      const raw = await boundedText(await scopedPath(root, source), maxFile)
      const content = redact(raw).replace(/\r\n?/g, '\n')
      const hash = createHash('sha256').update(content).digest('hex')
      const lines = content.split('\n')
      if (lines.at(-1) === '') lines.pop()
      const { tokens, hit, writeFailed } = await tokenize(root, cache, lines, hash)
      if (cache) cacheInfo[hit ? 'hits' : 'misses']++
      if (writeFailed && !gaps.some((gap) => gap.code === 'cache-write-unavailable'))
        gaps.push({ code: 'cache-write-unavailable' })
      provenance.push({ source, kind, sha256: hash })
      const pathScore = words(source).filter((term) => terms.has(term)).length * 2
      const windows = []
      for (let offset = 0; offset < lines.length; offset += 6) {
        const slice = lines.slice(offset, offset + 6)
        if (!slice.some((line) => line.trim())) continue
        const matches = new Set(
          tokens
            .slice(offset, offset + 6)
            .flat()
            .filter((term) => terms.has(term)),
        )
        const score = matches.size * 4 + pathScore + (kind === 'document' ? 1 : 0)
        if (offset === 0 || matches.size)
          windows.push({
            source,
            kind,
            startLine: offset + 1,
            endLine: offset + slice.length,
            text: slice.map((line) => line.slice(0, 360)).join('\n'),
            score,
          })
      }
      windows.sort((left, right) => right.score - left.score)
      excerpts.push(...windows.slice(0, 3))
      if (windows.length > 3 || lines.some((line) => line.length > 360))
        gaps.push({ code: 'source-excerpts-clipped', source })
    } catch {
      gaps.push({ code: 'source-unavailable', source })
    }
  }
  excerpts.sort((left, right) => right.score - left.score)
  return { excerpts, provenance, cacheInfo }
}
