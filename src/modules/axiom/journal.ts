import { randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

import type { Stage } from './analysis.js'

export interface RecordView {
  id: string
  item: string
  title: string
  client: string
  time: string
  state: string
  note: string
  stages: Stage[]
}

/** One local audit log, partitioned by the product and upstream board identity. */
export class Journal {
  private db: DatabaseSync
  private readonly partition: string
  constructor(folder: string, partition: string) {
    mkdirSync(folder, { recursive: true, mode: 0o700 })
    this.db = new DatabaseSync(join(folder, 'axiom.db'))
    this.partition = partition
    this.db.exec(`CREATE TABLE IF NOT EXISTS runs(
 id TEXT PRIMARY KEY, scope TEXT, item TEXT, title TEXT, client TEXT, time TEXT, state TEXT, note TEXT);
 CREATE TABLE IF NOT EXISTS steps(run TEXT, position INTEGER, title TEXT, body TEXT, PRIMARY KEY(run,position));`)
  }
  start(item: string, title: string, client: string) {
    const id = randomUUID()
    this.db
      .prepare("INSERT INTO runs VALUES(?,?,?,?,?,?,'interrupted','')")
      .run(id, this.partition, item, title, client, new Date().toISOString())
    return id
  }
  append(id: string, stage: Stage, position: number) {
    this.db
      .prepare('INSERT INTO steps VALUES(?,?,?,?)')
      .run(id, position, stage.title, stage.lines.join('\n'))
  }
  finish(id: string, state: string) {
    this.db.prepare('UPDATE runs SET state=? WHERE id=? AND scope=?').run(state, id, this.partition)
  }
  note(id: string, note: string) {
    this.db.prepare('UPDATE runs SET note=? WHERE id=? AND scope=?').run(note, id, this.partition)
  }
  read(id: string): RecordView | undefined {
    const row = this.db.prepare('SELECT * FROM runs WHERE scope=? AND id=?').get(this.partition, id)
    if (!row) return undefined
    const stages = this.db
      .prepare('SELECT title,body FROM steps WHERE run=? ORDER BY position')
      .all(id)
    return {
      id,
      item: String(row.item),
      title: String(row.title),
      client: String(row.client),
      time: String(row.time),
      state: String(row.state),
      note: String(row.note),
      stages: stages.map((entry) => ({
        title: String(entry.title),
        lines: String(entry.body).split('\n'),
      })),
    }
  }
  recent() {
    const rows = this.db
      .prepare('SELECT * FROM runs WHERE scope=? ORDER BY rowid DESC LIMIT 100')
      .all(this.partition)
    return rows.map((row) => ({
      id: String(row.id),
      item: String(row.item),
      title: String(row.title),
      client: String(row.client),
      state: String(row.state),
      time: String(row.time),
    }))
  }
  close() {
    this.db.close()
  }
}

/** Plain text Markdown for the operator. Keep external strings inside an indented block. */
export function report(record: RecordView, product: string) {
  const sections = record.stages.map(
    (stage) => '## ' + stage.title + '\n\n' + stage.lines.join('\n'),
  )
  const body = [
    product,
    record.item,
    record.title,
    record.id,
    record.time,
    record.client,
    record.state,
    ...sections,
    'Comentário local',
    record.note,
  ].join('\n\n')
  return '# AXIOM\n\n' + body.replace(/^/gm, '    ')
}
