import { createHash, randomUUID } from 'node:crypto'
import { lstat, mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { isAbsolute, join, resolve } from 'node:path'

import type { BrowserContextOptions } from 'playwright'

import { isRecord } from '../../../../contracts/record.js'
import type { Cipher } from '../vault-store.js'
import { checkProduct, checkTarget, LoginRequired, type MediaTarget, zohoHost } from './model.js'

type StoredState = Exclude<BrowserContextOptions['storageState'], string | undefined>
/** Cookie in the format that a new browser context accepts. */
export type SessionCookie = StoredState['cookies'][number]

/** What the browser needs to repeat the session that the user opened. */
export interface MediaSession {
  cookies: SessionCookie[]
  userAgent: string
}

const header = Buffer.from('AXIOM-ZOHO-MEDIA-1\n')
const maxFileBytes = 64 * 1024 + header.length
const maxCookies = 300

const missing = (error: unknown) => isRecord(error) && error.code === 'ENOENT'

function location(folder: string, product: string) {
  checkProduct(product)
  if (typeof folder !== 'string' || !isAbsolute(folder) || folder.includes('\0'))
    throw new Error('Invalid folder.')
  const root = resolve(folder)
  // The extension differs from the API vault, so no product name can make both collide.
  const name = `zoho-media-${product}.session`
  return { root, name, file: join(root, name) }
}

/** Stat a path without following links. A missing path yields `undefined`. */
async function inspect(path: string) {
  try {
    return await lstat(path)
  } catch (error) {
    if (missing(error)) return undefined
    throw error
  }
}

/** Whether the folder exists. A link or a file in its place is rejected. */
async function folderExists(root: string) {
  const stat = await inspect(root)
  if (stat && !stat.isDirectory()) throw new Error('Invalid folder.')
  return stat !== undefined
}

/** Report whether a regular session file exists, without opening it. */
export async function sessionExists(folder: string, product: string): Promise<boolean> {
  const { root, file } = location(folder, product)
  if (!(await folderExists(root))) return false
  const stat = await inspect(file)
  return stat !== undefined && stat.isFile() && stat.nlink === 1
}

/** Remove the session and any encrypted draft left by an interrupted save. */
export async function removeSession(folder: string, product: string): Promise<void> {
  const { root, name } = location(folder, product)
  if (!(await folderExists(root))) return
  const draft = (entry: string) => entry.startsWith(`${name}.`) && entry.endsWith('.tmp')
  for (const entry of await readdir(root))
    if (entry === name || draft(entry)) await rm(join(root, entry), { force: true })
}

function text(value: unknown) {
  if (typeof value !== 'string') throw new Error('Invalid cookie.')
  return value
}

function checkCookie(value: unknown): SessionCookie {
  if (!isRecord(value)) throw new Error('Invalid cookie.')
  const { expires, httpOnly, secure, sameSite } = value
  if (typeof expires !== 'number' || typeof httpOnly !== 'boolean' || typeof secure !== 'boolean')
    throw new Error('Invalid cookie.')
  if (sameSite !== 'Strict' && sameSite !== 'Lax' && sameSite !== 'None')
    throw new Error('Invalid cookie.')
  const domain = text(value.domain)
  if (!zohoHost(domain.replace(/^\./, ''))) throw new Error('Invalid cookie.')
  const [name, content, path] = [text(value.name), text(value.value), text(value.path)]
  return { name, value: content, domain, path, expires, httpOnly, secure, sameSite }
}

function checkSession(value: unknown): MediaSession {
  if (!isRecord(value) || !Array.isArray(value.cookies)) throw new Error('Invalid session.')
  const { cookies, userAgent } = value
  if (!cookies.length || cookies.length > maxCookies) throw new Error('Invalid session.')
  if (typeof userAgent !== 'string' || !/^[\x20-\x7e]{1,1024}$/.test(userAgent))
    throw new Error('Invalid session.')
  return { cookies: cookies.map(checkCookie), userAgent }
}

/** Encrypted session of one product, readable only for the same workspace and project. */
export function sessionStore(folder: string, product: string, target: MediaTarget, cipher: Cipher) {
  const { root, file } = location(folder, product)
  checkTarget(target)
  const scope = createHash('sha256')
    .update(`axiom-zoho-media/1/${product}/${target.workspace}/${target.projectNo}`)
    .digest()
  const owner = scope.toString('hex')

  const open = async () => {
    if (!(await sessionExists(folder, product))) throw new LoginRequired()
    const content = await readFile(file)
    if (content.length > maxFileBytes || !content.subarray(0, header.length).equals(header))
      throw new LoginRequired()
    const plain = await cipher.unprotect(content.subarray(header.length), scope)
    try {
      const value: unknown = JSON.parse(plain.toString('utf8'))
      if (!isRecord(value) || value.owner !== owner) throw new LoginRequired()
      return checkSession(value)
    } finally {
      plain.fill(0)
    }
  }

  return {
    /** Fail before the user signs in when this computer cannot protect the session. */
    probe: async (): Promise<void> => {
      await cipher.protect(Buffer.from('probe'), scope)
    },
    /** Open the session. Whatever cannot be opened requires a new login. */
    read: async (): Promise<MediaSession> => {
      try {
        return await open()
      } catch {
        throw new LoginRequired()
      }
    },
    /** Replace the session atomically. Only encrypted bytes reach the disk. */
    save: async (session: MediaSession, signal: AbortSignal): Promise<void> => {
      const plain = Buffer.from(JSON.stringify({ owner, ...checkSession(session) }))
      const draft = `${file}.${randomUUID()}.tmp`
      try {
        const content = Buffer.concat([header, await cipher.protect(plain, scope)])
        if (content.length > maxFileBytes) throw new Error('Session too large.')
        await mkdir(root, { recursive: true, mode: 0o700 })
        await folderExists(root)
        await writeFile(draft, content, { flag: 'wx', mode: 0o600, flush: true })
        signal.throwIfAborted()
        await rename(draft, file)
      } finally {
        plain.fill(0)
        await rm(draft, { force: true })
      }
    },
  }
}
