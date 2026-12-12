import { lstat, mkdir, realpath } from 'node:fs/promises'
import path from 'node:path'
import { digest } from '../core/store.mjs'
import { scopedPath } from './safety.mjs'

const format = 1
const maxEntry = 4 * 1024 * 1024
export const contentId = (value) => digest(JSON.stringify(value))
export const itemId = (kind, ...identity) => kind + '-' + contentId(identity).slice(0, 24)

async function secureDirectory(root, name) {
  const directory = path.join(root, name)
  await mkdir(directory, { mode: 0o700 }).catch((error) => {
    if (error.code !== 'EEXIST') throw error
  })
  const scoped = await scopedPath(root, name)
  if (!(await lstat(scoped)).isDirectory()) throw Error('Pasta de inteligência inválida')
  return scoped
}

export async function openIntelligenceStore(ctx, project, version, gaps) {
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
    await lstat(file).then((entry) => {
      if (!entry.isFile() || entry.isSymbolicLink()) throw Error('Índice inválido')
    }).catch((error) => { if (error.code !== 'ENOENT') throw error })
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

function store(db) {
  const cached = db.prepare('SELECT data FROM cache WHERE id = ?')
  const cacheInsert = db.prepare('INSERT OR IGNORE INTO cache VALUES (?, ?)')
  const head = db.prepare('SELECT revision, predecessor, collected FROM heads WHERE scope = ?')
  const snapshot = db.prepare('SELECT data FROM revisions WHERE scope = ? AND revision = ?')
  const insert = db.prepare('INSERT OR IGNORE INTO revisions VALUES (?, ?, ?)')
  const advance = db.prepare(`INSERT INTO heads VALUES (?, ?, ?, ?) ON CONFLICT(scope)
    DO UPDATE SET revision = excluded.revision, predecessor = excluded.predecessor, collected = excluded.collected`)

  return {
    cacheGet(id) {
      const entry = cached.get(id)
      return entry ? JSON.parse(entry.data) : null
    },
    cachePut(id, data) {
      const encoded = JSON.stringify(data)
      if (Buffer.byteLength(encoded) <= maxEntry) cacheInsert.run(id, encoded)
    },
    commit(scope, revision, graph, collected) {
      const encoded = JSON.stringify(graph)
      if (Buffer.byteLength(encoded) > maxEntry) throw Error('Grafo excedeu o limite de persistência')
      db.exec('BEGIN IMMEDIATE')
      try {
        const latest = head.get(scope)
        const predecessor = latest?.revision === revision ? latest.predecessor : latest?.revision ?? null
        insert.run(scope, revision, encoded)
        if (!latest || latest.collected <= collected) advance.run(scope, revision, predecessor, collected)
        const previous = predecessor ? snapshot.get(scope, predecessor) : null
        db.exec('COMMIT')
        return previous && { revision: predecessor, graph: JSON.parse(previous.data) }
      } catch (error) {
        if (db.isTransaction) db.exec('ROLLBACK')
        throw error
      }
    },
    close() { db.close() },
  }
}

export async function cachedIndex(index, stats, gaps, key, build, canPersist = () => true) {
  if (index) {
    try {
      const value = index.cacheGet(key)
      if (value !== null) {
        stats.reused++
        return value
      }
    } catch {
      gaps.push({ code: 'index-entry-unavailable' })
    }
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
