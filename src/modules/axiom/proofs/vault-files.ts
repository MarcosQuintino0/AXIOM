/* Files of the vault. A name is always built here from an ID that the vault created. */
import { createHash, randomUUID } from 'node:crypto'
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'

/** Largest accepted file. A video of one case has a few megabytes. */
const MAX_BYTES = 64 * 1024 * 1024
const idShape = /^[0-9a-f]{32}$/

/** New identifier, which tells nothing about the content. */
export const newId = () => randomUUID().replaceAll('-', '')

/** SHA-256 of bytes or text, in hexadecimal. */
export const digestOf = (body: Buffer | string) => createHash('sha256').update(body).digest('hex')

const signatures = {
  'image/png': Buffer.from('89504e470d0a1a0a', 'hex'),
  'video/webm': Buffer.from('1a45dfa3', 'hex'),
}

function hasShape(mime: 'video/webm' | 'image/png' | 'application/json', body: Buffer): boolean {
  if (mime !== 'application/json')
    return body.subarray(0, signatures[mime].length).equals(signatures[mime])
  try {
    JSON.parse(body.toString('utf8'))
    return true
  } catch {
    return false
  }
}

/** What a recorded file claims to be. */
interface Claim {
  file: string
  mime: 'video/webm' | 'image/png' | 'application/json'
  bytes: number
  sha256: string
}

/** Read a file made by the capture, or undefined when it is not what the report says. */
export function readClaimed(folder: string, claim: Claim): Buffer | undefined {
  if (!/^[\w-]+(?:\.[\w-]+)+$/.test(claim.file)) return undefined
  const path = join(folder, claim.file)
  const entry = lstatSync(path, { throwIfNoEntry: false })
  if (!entry?.isFile() || entry.size !== claim.bytes || entry.size > MAX_BYTES) return undefined
  const body = readFileSync(path)
  return digestOf(body) === claim.sha256 && hasShape(claim.mime, body) ? body : undefined
}

const remove = (path: string) => rmSync(path, { recursive: true, force: true, maxRetries: 3 })

/** The media folder of one product, and the folders of the captures in progress. */
export class VaultFiles {
  private readonly media: string
  private readonly staging: string

  constructor(folder: string) {
    this.media = join(folder, 'media')
    this.staging = join(folder, 'staging')
    mkdirSync(this.media, { recursive: true, mode: 0o700 })
    mkdirSync(this.staging, { recursive: true, mode: 0o700 })
  }

  /** Delete what a crash left behind: captures without an end and files that no proof knows. */
  clean(known: ReadonlySet<string>): void {
    for (const name of readdirSync(this.staging)) remove(join(this.staging, name))
    for (const name of readdirSync(this.media)) if (!known.has(name)) remove(join(this.media, name))
  }

  /** New private folder for one capture. */
  stage(): string {
    const folder = join(this.staging, newId())
    mkdirSync(folder, { mode: 0o700 })
    return folder
  }

  /** Delete the folder of a capture. One that is still in use is deleted at the next start. */
  unstage(folder: string): boolean {
    try {
      remove(folder)
      return true
    } catch {
      // Windows keeps the files of a closing browser locked for a moment.
      return false
    }
  }

  write(id: string, body: Buffer): void {
    writeFileSync(this.path(id), body, { flag: 'wx', mode: 0o600 })
  }

  /** Bytes of one file, or undefined when it is absent, was changed or is not a plain file. */
  read(id: string, bytes: number, sha256: string): Buffer | undefined {
    const path = this.path(id)
    const entry = lstatSync(path, { throwIfNoEntry: false })
    if (!entry?.isFile() || entry.size !== bytes) return undefined
    const body = readFileSync(path)
    return digestOf(body) === sha256 ? body : undefined
  }

  has(id: string): boolean {
    return existsSync(this.path(id))
  }

  delete(id: string): void {
    remove(this.path(id))
  }

  private path(id: string): string {
    if (!isId(id)) throw new Error('Invalid media name')
    return join(this.media, id)
  }
}

/** Whether a received text can be an identifier of the vault. */
export const isId = (value: string) => idShape.test(value)
