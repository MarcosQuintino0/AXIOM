import { createHash, randomUUID } from 'node:crypto'
import { lstat, mkdir, open, readdir, readFile, rename, rm } from 'node:fs/promises'
import { isAbsolute, join, resolve } from 'node:path'

import { isRecord } from '../../../contracts/record.js'
import type { Secrets, Vault } from './link.js'

/** Encryption bound to a scope: data protected for one scope cannot be opened with another. */
export interface Cipher {
  protect(plain: Buffer, scope: Buffer): Promise<Buffer>
  unprotect(sealed: Buffer, scope: Buffer): Promise<Buffer>
}

/** Failure whose message is a fixed text, safe to show and to log. */
export class VaultError extends Error {
  override name = 'VaultError'
}

const header = Buffer.from('AXIOM-ZOHO-1\n')
const maxFileBytes = 64 * 1024
const productPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
// Visible ASCII only: line breaks or spaces would mean a bad paste.
const secretPattern = /^[\x21-\x7e]{1,4096}$/
const pending = new Map<string, Promise<unknown>>()

/** Store one product connection in `folder`, using only what `cipher` returns. */
export function protectedVault(folder: string, productId: string, cipher: Cipher): Vault {
  if (typeof folder !== 'string' || !isAbsolute(folder) || folder.includes('\0'))
    throw new VaultError('Pasta da conexão Zoho inválida.')
  if (typeof productId !== 'string' || productId.length > 40 || !productPattern.test(productId))
    throw new VaultError('Produto inválido para a conexão Zoho.')
  const root = resolve(folder)
  const name = `zoho-${productId}.vault`
  const file = join(root, name)
  const scope = createHash('sha256').update(`axiom-zoho-vault/1/${productId}`).digest()
  return {
    read: () =>
      guarded(file, 'Não foi possível abrir a conexão Zoho salva. Conecte novamente.', async () => {
        const sealed = await load(file)
        return sealed && decode(await cipher.unprotect(sealed, scope), productId)
      }),
    save: async (data) => {
      // Encoded before queueing, so a later change to the object cannot reach the file.
      const plain = encode(data, productId)
      await guarded(file, 'Não foi possível salvar a conexão Zoho.', async () => {
        try {
          const sealed = await cipher.protect(plain, scope)
          await mkdir(root, { recursive: true, mode: 0o700 })
          await replace(file, Buffer.concat([header, sealed]))
        } finally {
          plain.fill(0)
        }
      })
    },
    clear: () =>
      guarded(file, 'Não foi possível remover a conexão Zoho.', () => remove(root, name)),
  }
}

/** Run operations on one file in call order and hide the details of unexpected failures. */
function guarded<T>(file: string, message: string, task: () => Promise<T>): Promise<T> {
  const attempt = async () => {
    try {
      return await task()
    } catch (error) {
      throw error instanceof VaultError ? error : new VaultError(message)
    }
  }
  const current = (pending.get(file) ?? Promise.resolve()).then(attempt, attempt)
  const release = () => {
    if (pending.get(file) === current) pending.delete(file)
  }
  pending.set(file, current)
  void current.then(release, release)
  return current
}

function checkSecrets(value: unknown): Secrets {
  if (!isRecord(value)) throw new VaultError('Dados da conexão Zoho inválidos.')
  const field = (name: keyof Secrets) => {
    const content = value[name]
    if (typeof content !== 'string' || !secretPattern.test(content))
      throw new VaultError('Dados da conexão Zoho inválidos.')
    return content
  }
  return {
    clientId: field('clientId'),
    clientSecret: field('clientSecret'),
    refreshToken: field('refreshToken'),
  }
}

function encode(data: unknown, product: string) {
  return Buffer.from(JSON.stringify({ product, ...checkSecrets(data) }))
}

function decode(plain: Buffer, product: string): Secrets {
  try {
    const value: unknown = JSON.parse(plain.toString('utf8'))
    if (!isRecord(value) || value.product !== product)
      throw new VaultError('A conexão Zoho salva pertence a outro produto.')
    return checkSecrets(value)
  } finally {
    plain.fill(0)
  }
}

const missing = (error: unknown) => isRecord(error) && error.code === 'ENOENT'

async function load(file: string) {
  let content: Buffer
  try {
    const stat = await lstat(file)
    if (!stat.isFile() || stat.nlink !== 1 || stat.size > maxFileBytes)
      throw new VaultError('Arquivo da conexão Zoho inválido.')
    content = await readFile(file)
  } catch (error) {
    if (missing(error)) return undefined
    throw error
  }
  if (content.length <= header.length || !content.subarray(0, header.length).equals(header))
    throw new VaultError('Arquivo da conexão Zoho inválido.')
  return content.subarray(header.length)
}

async function replace(file: string, content: Buffer) {
  if (content.length <= header.length || content.length > maxFileBytes)
    throw new VaultError('Não foi possível proteger a conexão Zoho.')
  const draft = `${file}.${randomUUID()}.tmp`
  try {
    const handle = await open(draft, 'wx', 0o600)
    try {
      await handle.writeFile(content)
      await handle.sync()
    } finally {
      await handle.close()
    }
    await rename(draft, file)
  } catch (error) {
    await rm(draft, { force: true })
    throw error
  }
}

/** Remove the connection and any encrypted draft left by an interrupted save. */
async function remove(root: string, name: string) {
  let entries: string[]
  try {
    entries = await readdir(root)
  } catch (error) {
    if (missing(error)) return
    throw error
  }
  const suffix = /^\.[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.tmp$/
  const draft = (entry: string) => entry.startsWith(name) && suffix.test(entry.slice(name.length))
  for (const entry of entries)
    if (entry === name || draft(entry)) await rm(join(root, entry), { force: true })
}
