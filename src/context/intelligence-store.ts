import { lstat, mkdir, realpath } from 'node:fs/promises'
import path from 'node:path'
import type { DatabaseSync } from 'node:sqlite'

import { hasErrorCode } from '../core/shared/assertions.js'
import { digest } from '../core/shared/hash.js'
import type { RunContext } from '../core/types.js'
import type { EvidenceGap, IndexStats } from './evidence-types.js'
import type { KnowledgeGraph, PreviousRevision } from './intelligence-graph.js'
import { readKnowledgeGraph } from './intelligence-snapshot.js'
import { scopedPath } from './safety.js'

export type IntelligenceStore = ReturnType<typeof store>
type CacheDecoder<T> = (value: unknown) => T | null

const format = 1
const maxEntry = 4 * 1024 * 1024
/** Produce a stable identifier for a JSON-serializable value. */
export const contentId = (value: unknown) => digest(JSON.stringify(value))
/** Produce a scoped identifier for an intelligence item. */
export const itemId = (kind: string, ...identity: unknown[]) =>
  kind + '-' + contentId(identity).slice(0, 24)

async function secureDirectory(root: string, name: string) {
  const directory = path.join(root, name)
  await mkdir(directory, { mode: 0o700 }).catch((error: unknown) => {
    if (!hasErrorCode(error, 'EEXIST')) throw error
  })
  const scoped = await scopedPath(root, name)
  if (!(await lstat(scoped)).isDirectory()) throw Error('Pasta de inteligência inválida')
  return scoped
}

/** Open the versioned index for a declared, non-blind mission. */
export async function openIntelligenceStore(
  ctx: RunContext,
  project: string | null,
  version: string | null,
  gaps: EvidenceGap[],
) {
  if (ctx.mission.blind || !project || !version) return null
  try {
    let directory
    if (process.env.QA_MEMORY_DIR) {
      const shared = path.resolve(process.env.QA_MEMORY_DIR)
      await mkdir(shared, { recursive: true, mode: 0o700 })
      directory = await secureDirectory(await realpath(shared), digest(project))
    } else {
      directory = await scopedPath(ctx.root, '.qa')
    }
    const file = path.join(directory, 'intelligence-v' + format + '.sqlite')
    await lstat(file)
      .then((entry) => {
        if (!entry.isFile() || entry.nlink !== 1) throw Error('Índice inválido')
      })
      .catch((error: unknown) => {
        if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error
      })
    const { DatabaseSync } = await import('node:sqlite')
    const db = new DatabaseSync(file, { timeout: 3000 })
    try {
      db.exec(`
        PRAGMA trusted_schema=OFF;
        CREATE TABLE IF NOT EXISTS cache (id TEXT PRIMARY KEY, data TEXT NOT NULL) WITHOUT ROWID;
        CREATE TABLE IF NOT EXISTS revisions (
          scope TEXT NOT NULL, revision TEXT NOT NULL, data TEXT NOT NULL,
          PRIMARY KEY (scope, revision)
        ) WITHOUT ROWID;
        CREATE TABLE IF NOT EXISTS heads (
          scope TEXT PRIMARY KEY, revision TEXT NOT NULL, predecessor TEXT, collected INTEGER NOT NULL
        ) WITHOUT ROWID;
      `)
      return store(db)
    } catch (error) {
      db.close()
      throw error
    }
  } catch {
    gaps.push({ code: 'project-index-unavailable' })
    return null
  }
}

function predecessorOf(
  latest: { revision?: unknown; predecessor?: unknown } | undefined,
  revision: string,
) {
  const candidate = latest?.revision === revision ? latest.predecessor : latest?.revision
  return typeof candidate === 'string' ? candidate : null
}

function previousRevision(data: unknown, predecessor: string | null): PreviousRevision | null {
  const graph = typeof data === 'string' ? readKnowledgeGraph(JSON.parse(data)) : null
  return graph && predecessor ? { revision: predecessor, graph } : null
}

function store(db: DatabaseSync) {
  const cached = db.prepare('SELECT data FROM cache WHERE id = ?')
  const cacheInsert = db.prepare('INSERT OR IGNORE INTO cache VALUES (?, ?)')
  const head = db.prepare('SELECT revision, predecessor, collected FROM heads WHERE scope = ?')
  const snapshot = db.prepare('SELECT data FROM revisions WHERE scope = ? AND revision = ?')
  const insert = db.prepare('INSERT OR IGNORE INTO revisions VALUES (?, ?, ?)')
  const advance = db.prepare(`INSERT INTO heads VALUES (?, ?, ?, ?) ON CONFLICT(scope)
    DO UPDATE SET revision = excluded.revision, predecessor = excluded.predecessor, collected = excluded.collected`)

  return {
    cacheGet(id: string): unknown {
      const entry = cached.get(id)
      return typeof entry?.data === 'string' ? JSON.parse(entry.data) : null
    },
    cachePut(id: string, data: unknown) {
      const encoded = JSON.stringify(data)
      if (Buffer.byteLength(encoded) <= maxEntry) cacheInsert.run(id, encoded)
    },
    commit(
      scope: string,
      revision: string,
      graph: KnowledgeGraph,
      collected: number,
    ): PreviousRevision | null {
      const encoded = JSON.stringify(graph)
      if (Buffer.byteLength(encoded) > maxEntry)
        throw Error('Grafo excedeu o limite de persistência')
      db.exec('BEGIN IMMEDIATE')
      try {
        const latest = head.get(scope)
        const predecessor = predecessorOf(latest, revision)
        insert.run(scope, revision, encoded)
        if (typeof latest?.collected !== 'number' || latest.collected <= collected)
          advance.run(scope, revision, predecessor, collected)
        const previous = predecessor ? snapshot.get(scope, predecessor) : null
        db.exec('COMMIT')
        return previousRevision(previous?.data, predecessor)
      } catch (error) {
        if (db.isTransaction) db.exec('ROLLBACK')
        throw error
      }
    },
    close() {
      db.close()
    },
  }
}

function readCachedEntry<T>(
  index: IntelligenceStore,
  key: string,
  decode: CacheDecoder<T>,
  gaps: EvidenceGap[],
) {
  function unavailable() {
    gaps.push({ code: 'index-entry-unavailable' })
    return null
  }
  try {
    const cached = index.cacheGet(key)
    if (cached === null) return null
    const value = decode(cached)
    return value === null ? unavailable() : { value }
  } catch {
    return unavailable()
  }
}

export interface IndexContext {
  store: IntelligenceStore | null
  stats: IndexStats
  gaps: EvidenceGap[]
}

interface CachePolicy<T> {
  build: () => T | Promise<T>
  decode: CacheDecoder<T>
  canPersist?: (value: T) => boolean
}

/** Reuse a valid index entry or rebuild it from scoped evidence. */
export async function cachedIndex<T>(
  { store: index, stats, gaps }: IndexContext,
  key: string,
  { build, decode, canPersist = () => true }: CachePolicy<T>,
): Promise<T> {
  const reused = index && readCachedEntry(index, key, decode, gaps)
  if (reused) {
    stats.reused++
    return reused.value
  }
  const value = await build()
  stats.indexed++
  try {
    if (index && canPersist(value)) index.cachePut(key, value)
  } catch {
    gaps.push({ code: 'index-entry-unavailable' })
  }
  return value
}
