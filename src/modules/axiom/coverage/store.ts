/** Local record of the maps, in the same file as the history. One row per product and version. */
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

import { isRecord } from '../../../contracts/record.js'
import { type CoverageMap, type WatchGroup, watchGroups } from './model.js'

/** The saved map exists and cannot be trusted. It is never replaced by an empty one. */
export class DamagedMap extends Error {}

const lists = [
  ...['picked', 'areas', 'rules', 'cases', 'tests', 'links', 'gaps', 'plan', 'later'],
  ...['asked', 'requests', 'decisions', 'history'],
]
const records = ['files', 'analysed', 'photos', 'paths']

function decode(body: unknown, version: string): CoverageMap {
  let value: unknown
  try {
    value = JSON.parse(String(body))
  } catch {
    value = undefined
  }
  const valid =
    isRecord(value) &&
    value.schema === 1 &&
    value.version === version &&
    lists.every((name) => Array.isArray(isRecord(value) && value[name])) &&
    records.every((name) => isRecord(isRecord(value) && value[name]))
  if (!valid) throw new DamagedMap('O mapa gravado não pôde ser lido. Nada foi apagado.')
  // type rationale: only this class writes the row, and its shape was checked above.
  return value as CoverageMap
}

const readWatch = (value: unknown): WatchGroup[] =>
  watchGroups.filter((name) => String(value).split(',').includes(name))

/** Maps of one product. */
export class CoverageStore {
  private readonly db: DatabaseSync

  constructor(
    folder: string,
    private readonly product: string,
  ) {
    mkdirSync(folder, { recursive: true, mode: 0o700 })
    this.db = new DatabaseSync(join(folder, 'axiom.db'))
    this.db.exec(`CREATE TABLE IF NOT EXISTS coverage_maps(
        product TEXT, version TEXT, body TEXT, updated TEXT, PRIMARY KEY(product,version));
      CREATE TABLE IF NOT EXISTS coverage_choices(
        product TEXT PRIMARY KEY, version TEXT, watch TEXT);`)
  }

  /** Version on screen, or undefined before the first map. */
  current(): string | undefined {
    const row = this.db
      .prepare('SELECT version FROM coverage_choices WHERE product=?')
      .get(this.product)
    return row?.version === undefined || row.version === null ? undefined : String(row.version)
  }
  choose(version: string) {
    this.db
      .prepare(
        `INSERT INTO coverage_choices(product,version,watch) VALUES(?,?,?)
         ON CONFLICT(product) DO UPDATE SET version=excluded.version`,
      )
      .run(this.product, version, watchGroups.join(','))
  }
  watch(): WatchGroup[] {
    const row = this.db
      .prepare('SELECT watch FROM coverage_choices WHERE product=?')
      .get(this.product)
    return row ? readWatch(row.watch) : [...watchGroups]
  }
  saveWatch(watch: readonly WatchGroup[]) {
    this.db
      .prepare('UPDATE coverage_choices SET watch=? WHERE product=?')
      .run(watch.join(','), this.product)
  }

  /** Versions with a map, newest first. */
  versions(): string[] {
    return this.db
      .prepare('SELECT version FROM coverage_maps WHERE product=? ORDER BY updated DESC')
      .all(this.product)
      .map((row) => String(row.version))
  }
  read(version: string): CoverageMap | undefined {
    const row = this.db
      .prepare('SELECT body FROM coverage_maps WHERE product=? AND version=?')
      .get(this.product, version)
    return row && decode(row.body, version)
  }
  save(map: CoverageMap) {
    this.db
      .prepare(
        `INSERT INTO coverage_maps(product,version,body,updated) VALUES(?,?,?,?)
         ON CONFLICT(product,version) DO UPDATE SET body=excluded.body, updated=excluded.updated`,
      )
      .run(this.product, map.version, JSON.stringify(map), new Date().toISOString())
  }
  close() {
    this.db.close()
  }
}
