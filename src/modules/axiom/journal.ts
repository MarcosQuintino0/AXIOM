import { randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

import type { Stage } from './analysis.js'
import { statusOf } from './design/status.js'

/** Every authorized check of a real ticket passed. It is not the approval of that ticket. */
export const matchedState = 'matched'
/** Start of each recorded line that says what the checks of a real ticket do not answer. */
export const gapPrefix = 'Lacuna: '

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

function decode(body: string): string[] {
  // Legacy records lacked field boundaries. Keep their contents out of new drafts.
  if (!body.startsWith('[')) return [body]
  const fields: unknown = JSON.parse(body)
  if (!Array.isArray(fields) || !fields.every((value) => typeof value === 'string'))
    throw new Error('Invalid stage')
  return fields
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
 CREATE TABLE IF NOT EXISTS inputs(run TEXT PRIMARY KEY, signature TEXT);
 CREATE TABLE IF NOT EXISTS steps(run TEXT, position INTEGER, title TEXT, body TEXT, PRIMARY KEY(run,position));`)
  }
  start(item: string, title: string, client: string, signature: string) {
    const id = randomUUID()
    this.db
      .prepare("INSERT INTO runs VALUES(?,?,?,?,?,?,'interrupted','')")
      .run(id, this.partition, item, title, client, new Date().toISOString())
    this.db.prepare('INSERT INTO inputs VALUES(?,?)').run(id, signature)
    return id
  }
  matches(id: string, signature: string) {
    return (
      this.db.prepare('SELECT signature FROM inputs WHERE run=?').get(id)?.signature === signature
    )
  }
  append(id: string, stage: Stage, position: number) {
    this.db
      .prepare('INSERT INTO steps VALUES(?,?,?,?)')
      .run(id, position, stage.title, JSON.stringify(stage.lines))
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
        lines: decode(String(entry.body)),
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

const executors = new Map([
  ['local', 'Verificações locais'],
  ['claude', 'Claude Code'],
  ['codex', 'Codex'],
])

/** Who ran the attempt, as recorded. */
export const executor = (client: string) => executors.get(client) ?? client

/** External text on one line, unable to open headings, links, emphasis or HTML. */
const inline = (text: string) =>
  text
    .replaceAll(/\s+/g, ' ')
    .trim()
    .replaceAll(/[\\`*_[\]<>#|&~]/g, String.raw`\$&`)

/**
 * External text as an indented code block: nothing inside it is read as Markdown. Continuation
 * lines of one entry are indented further, so they cannot pose as a new recorded line.
 */
const quoted = (entries: string[]) =>
  entries
    .flatMap((entry) =>
      entry
        .split(/\r\n|\r|\n/)
        .join('\n  ')
        .split('\n'),
    )
    .map((line) => '    ' + line)
    .join('\n')

const two = (value: number) => String(value).padStart(2, '0')

/** Full local date: a file is read on other days, so "today" would be wrong. */
function dated(iso: string) {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return 'Horário desconhecido'
  const day = `${two(date.getDate())}/${two(date.getMonth() + 1)}/${date.getFullYear()}`
  return `${day} ${two(date.getHours())}:${two(date.getMinutes())}`
}

function result(state: string) {
  const { label } = statusOf('run', state)
  const verdict = ['passed', 'failed', 'unknown', matchedState].includes(state)
  return verdict ? label : `Sem parecer (${inline(label)})`
}

function identity(record: RecordView, product: string) {
  const oneLine = (text: string) => text.replaceAll(/\s+/g, ' ').trim()
  const fields = [
    `Produto: ${oneLine(product)}`,
    `Chamado: ${oneLine(record.item)}`,
    `Título: ${oneLine(record.title)}`,
    `Registro: ${oneLine(record.id)}`,
  ]
  return quoted(fields)
}

/** Markdown for the operator. Headings are ours; every external string is quoted or escaped. */
export function report(record: RecordView, product: string) {
  const simulated = record.item.startsWith('SIM-')
  const sections = record.stages.map(
    (stage) => `## ${inline(stage.title)}\n\n${quoted(stage.lines)}`,
  )
  const facts = [
    `- Data: ${dated(record.time)}`,
    `- Quem executou: ${inline(executor(record.client))}`,
    `- Resultado: ${result(record.state)}`,
  ]
  return [
    '# AXIOM: parecer de QA',
    ...(simulated ? ['**Chamado simulado.** Não veio do Zoho.'] : []),
    // A heading must precede each quoted block: after a list it would be read as Markdown.
    '## Identificação',
    identity(record, product),
    '## Resultado',
    facts.join('\n'),
    ...sections,
    '## Comentário local',
    record.note ? quoted([record.note]) : 'Nenhum comentário salvo.',
    '',
  ].join('\n\n')
}
