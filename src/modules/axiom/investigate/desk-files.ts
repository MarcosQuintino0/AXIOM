/*
 * What stays in this computer about each investigation: the request, its progress and the folder
 * with the opinion. Everything lives in the private area of AXIOM, never inside a product.
 */
import { randomBytes } from 'node:crypto'
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'

import { isRecord } from '../../../contracts/record.js'
import { clean, contains, hasCopies } from './copies.js'
import type { Verdict } from './opinion.js'
import type { Report } from './report.js'

const states = [
  'waiting',
  'running',
  'stopping',
  'done',
  'cancelled',
  'interrupted',
  'failed',
] as const
export type DeskState = (typeof states)[number]

/** Ticket of the queue that became an investigation. */
export interface DeskTicket {
  id: string
  code: string
  title: string
}
/** A picture of the ticket that this computer already read. */
export interface TicketPicture {
  /** Name of the file, already safe. */
  name: string
  body: Buffer
}
/** What the list says about an investigation that ended, without opening the opinion. */
interface Outcome {
  verdict: Verdict
  /** Title of the opinion, as the person reads it. */
  name: string
  summary: string
  defects: number
  cautions: number
}
export interface DeskRecord {
  id: string
  /** Free text, or the whole text of the ticket. */
  request: string
  ticket?: DeskTicket
  state: DeskState
  askedAt: string
  /** Process that asked for it, to know whether it is still alive. */
  owner?: number
  /** When it left the line and began to work. */
  startedAt?: string
  endedAt?: string
  /** Why it stopped before the opinion. */
  problem?: string
  outcome?: Outcome
}
export interface ProgressLine {
  at: string
  text: string
}
export interface Media {
  mime: 'image/png' | 'video/webm'
  body: Buffer
}

const validId = /^\d{8}-\d{6}-[0-9a-f]{4}$/
const verdicts: readonly Verdict[] = ['aprovar', 'reprovar', 'responder', 'inconclusivo']
const isText = (value: unknown): value is string => typeof value === 'string'

function parsed(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    // A file cut by a power failure proves nothing, and must not hide the other ones.
    return undefined
  }
}
const readJson = (path: string) =>
  existsSync(path) ? parsed(readFileSync(path, 'utf8')) : undefined

function ticketFrom(value: unknown): DeskTicket | undefined {
  if (!isRecord(value)) return undefined
  const { id, code, title } = value
  return isText(id) && isText(code) && isText(title) ? { id, code, title } : undefined
}

function outcomeFrom(value: unknown): Outcome | undefined {
  if (!isRecord(value)) return undefined
  const verdict = verdicts.find((name) => name === value.verdict)
  const { name, summary, defects, cautions } = value
  if (!verdict || !isText(name) || !isText(summary)) return undefined
  return { verdict, name, summary, defects: Number(defects) || 0, cautions: Number(cautions) || 0 }
}

function recordFrom(id: string, value: unknown): DeskRecord | undefined {
  if (!isRecord(value) || !isText(value.request) || !isText(value.askedAt)) return undefined
  const state = states.find((name) => name === value.state)
  if (!state) return undefined
  const ticket = ticketFrom(value.ticket)
  const outcome = outcomeFrom(value.outcome)
  const { startedAt, endedAt, problem, owner } = value
  return {
    id,
    request: value.request,
    state,
    askedAt: value.askedAt,
    ...(ticket && { ticket }),
    ...(outcome && { outcome }),
    ...(isText(startedAt) && { startedAt }),
    ...(isText(endedAt) && { endedAt }),
    ...(isText(problem) && { problem }),
    ...(typeof owner === 'number' && { owner }),
  }
}

const lists = [
  'deliveries',
  'items',
  'affected',
  'defects',
  'cautions',
  'suspicions',
  'discarded',
  'explained',
  'tests',
  'untested',
  'refused',
  'turnedOff',
  'notes',
] as const
const texts = ['request', 'summary', 'understood', 'at'] as const

function reportFrom(value: unknown): Report | undefined {
  if (!isRecord(value) || !isRecord(value.spent)) return undefined
  const whole =
    verdicts.some((name) => name === value.verdict) &&
    lists.every((name) => Array.isArray(value[name])) &&
    texts.every((name) => isText(value[name]))
  // type rationale: `investigate` wrote this file in this computer and its parts were just checked.
  return whole ? (value as unknown as Report) : undefined
}

const stamp = (date: Date) =>
  date
    .toISOString()
    .replaceAll(/[-:]|\..*$/g, '')
    .replace('T', '-')

/** Folders of the investigations of one product. */
export class DeskFiles {
  constructor(private readonly root: string) {}

  /** New identifier, with the time of the request so that a person finds the folder. */
  create(now = new Date()) {
    const id = `${stamp(now)}-${randomBytes(2).toString('hex')}`
    mkdirSync(this.folder(id), { recursive: true, mode: 0o700 })
    return id
  }
  /** Folder of one investigation. */
  folder(id: string) {
    if (!validId.test(id)) throw new Error('Investigação inválida.')
    return join(this.root, id)
  }
  /** Empty folder that receives the opinion and its evidence. */
  output(id: string) {
    return join(this.folder(id), 'parecer')
  }
  save(record: DeskRecord) {
    const path = join(this.folder(record.id), 'pedido.json')
    writeFileSync(path + '.tmp', JSON.stringify(record, undefined, 2), { mode: 0o600 })
    renameSync(path + '.tmp', path)
  }
  read(id: string): DeskRecord | undefined {
    if (!validId.test(id)) return undefined
    return recordFrom(id, readJson(join(this.folder(id), 'pedido.json')))
  }
  /** Every readable investigation, newest first. */
  list(): DeskRecord[] {
    if (!existsSync(this.root)) return []
    return readdirSync(this.root)
      .flatMap((id) => this.read(id) ?? [])
      .toSorted((a, b) => b.askedAt.localeCompare(a.askedAt))
  }
  /** What an AXIOM that died in the middle left behind. The evidence stays. */
  tidy(id: string) {
    return clean(this.output(id))
  }
  /** Whether a copy of the product is still there. */
  hasCopies(id: string) {
    return hasCopies(this.output(id))
  }
  /** One more line of what is happening. */
  note(id: string, text: string) {
    const line: ProgressLine = { at: new Date().toISOString(), text }
    appendFileSync(join(this.folder(id), 'andamento.jsonl'), JSON.stringify(line) + '\n')
  }
  progress(id: string): ProgressLine[] {
    const path = join(this.folder(id), 'andamento.jsonl')
    if (!existsSync(path)) return []
    return readFileSync(path, 'utf8')
      .split('\n')
      .flatMap((text) => {
        const line = parsed(text)
        return isRecord(line) && isText(line.at) && isText(line.text)
          ? [{ at: line.at, text: line.text }]
          : []
      })
  }
  report(id: string) {
    return reportFrom(readJson(join(this.output(id), 'parecer.json')))
  }
  /** What the team knows about the product, as a folder that the investigator can read. */
  keepKnowledge(id: string, files: ReadonlyMap<string, string>) {
    const folder = this.knowledge(id)
    mkdirSync(folder, { recursive: true })
    for (const [name, text] of files) writeFileSync(join(folder, name), text)
  }
  knowledge(id: string) {
    return join(this.folder(id), 'acervo')
  }
  /** Pictures of the ticket, each one with a name that says where it came from. */
  keepPictures(id: string, pictures: readonly TicketPicture[]) {
    const folder = this.pictures(id)
    mkdirSync(folder, { recursive: true, mode: 0o700 })
    for (const { name, body } of pictures) writeFileSync(join(folder, name), body)
  }
  pictures(id: string) {
    return join(this.folder(id), 'imagens')
  }
  /** A picture or a video of the evidence. Nothing else leaves the folder. */
  media(id: string, path: string): Media | undefined {
    const kind = /^provas(?:\/[^./\\:][^/\\:]*){1,3}\.(png|webm)$/.exec(path)?.[1]
    if (!kind || !validId.test(id)) return undefined
    const root = this.output(id)
    const file = join(root, path)
    if (!existsSync(file) || !contains(realpathSync(root), realpathSync(file))) return undefined
    return { mime: kind === 'png' ? 'image/png' : 'video/webm', body: readFileSync(file) }
  }
}
