import { type Access, isToken, ZohoClient } from './link-client.js'
import { failure, LinkFailure, safeFailure } from './link-failure.js'
import type { ConnectionStatus, Credentials, Secrets, Vault, ZohoLink } from './link-model.js'
import { LinkQueue } from './link-queue.js'
import { stopIfCancelled } from './link-transport.js'
import type { SprintsRoute } from './sprints-routes.js'

export type { ConnectionStatus, Credentials, Secrets, Vault, ZohoLink } from './link-model.js'

const renewalMarginMs = 60_000
const newCode = ' Para tentar novamente, gere um novo código no Zoho.'

const sameSecrets = (left: Secrets, right: Secrets) =>
  left.clientId === right.clientId &&
  left.clientSecret === right.clientSecret &&
  left.refreshToken === right.refreshToken

function readCredentials(values: Credentials): Credentials {
  const clean = (value: unknown) => {
    const text = typeof value === 'string' ? value.trim() : ''
    if (!isToken(text)) throw failure('invalidInput')
    return text
  }
  return {
    clientId: clean(values.clientId),
    clientSecret: clean(values.clientSecret),
    code: clean(values.code),
  }
}

/** Private fields keep the credentials out of JSON and of object inspection. */
class ProductLink implements ZohoLink {
  readonly #vault: Vault
  readonly #client: ZohoClient
  readonly #now: () => number
  readonly #queue = new LinkQueue()
  #status: ConnectionStatus = { state: 'off' }
  #session: { secrets: Secrets; access: Access } | undefined

  constructor(vault: Vault, fetcher: typeof fetch, now: () => number) {
    this.#vault = vault
    this.#now = now
    this.#client = new ZohoClient(fetcher, now)
  }

  status(): ConnectionStatus {
    return { ...this.#status }
  }

  async connect(values: Credentials): Promise<void> {
    const credentials = readCredentials(values)
    const { clientId, clientSecret, code } = credentials
    const key = JSON.stringify(['connect', clientId, clientSecret, code])
    return this.#queue.add(key, (cancelled) => this.#connect(credentials, cancelled))
  }

  async test(): Promise<void> {
    return this.#queue.add('test', async (cancelled) => {
      if (!(await this.#check(cancelled, true))) throw failure('missing')
    })
  }

  async sync(): Promise<void> {
    try {
      await this.#queue.add('sync', async (cancelled) => {
        await this.#check(cancelled, false)
      })
    } catch {
      // The status already describes the failure, and a disconnection sets its own.
      return
    }
  }

  /** Runs beside the queue, but only the queue renews the access and a disconnection stops both. */
  async read(route: SprintsRoute): Promise<unknown> {
    const cancelled = this.#queue.cancelled
    try {
      const access = await this.#access(cancelled)
      const payload = await this.#client.read(route, access, cancelled)
      if (payload) return payload
      const renewed = await this.#access(cancelled, access)
      const again = await this.#client.read(route, renewed, cancelled)
      if (again) return again
    } catch (error) {
      throw safeFailure(error)
    }
    throw failure('readRefused')
  }

  /** The access in memory or a new one. `refused` is an access that Zoho no longer takes. */
  async #access(cancelled: AbortSignal, refused?: Access): Promise<Access> {
    stopIfCancelled(cancelled)
    const usable = () => {
      const session = this.#session
      const cached = session && this.#cachedAccess(session.secrets)
      return cached === refused ? undefined : cached
    }
    const known = usable()
    if (known) return known
    await this.#queue.add('access', (stopped) =>
      this.#watched(async () => {
        const secrets = await this.#stored()
        if (!secrets) throw failure('missing')
        if (usable()) return
        const access = await this.#client.renew(secrets, stopped)
        stopIfCancelled(stopped)
        this.#session = { secrets, access }
      }),
    )
    stopIfCancelled(cancelled)
    const access = usable()
    if (!access) throw failure('readRefused')
    return access
  }

  async disconnect(): Promise<void> {
    this.#session = undefined
    return this.#queue.interrupt('disconnect', async () => {
      this.#session = undefined
      try {
        await this.#vault.clear()
      } catch {
        const unclear = failure('vaultClear')
        this.#report('error', unclear.message)
        throw unclear
      }
      this.#status = { state: 'off' }
    })
  }

  async #connect(credentials: Credentials, cancelled: AbortSignal) {
    const { clientId, clientSecret } = credentials
    let secrets: Secrets
    let access: Access
    try {
      const granted = await this.#client.authorize(credentials, cancelled)
      access = granted.access
      secrets = { clientId, clientSecret, refreshToken: granted.refreshToken }
      if (!(await this.#client.accepts(access, cancelled))) throw failure('refused')
    } catch (error) {
      const known = safeFailure(error)
      // The code was already spent, so trying again with it would only fail differently.
      if (known.effect === 'unverified') throw new LinkFailure(known.message + newCode, 'untouched')
      throw known
    }
    stopIfCancelled(cancelled)
    try {
      await this.#vault.save({ ...secrets })
    } catch {
      throw new LinkFailure(failure('vaultSave').message + newCode, 'untouched')
    }
    stopIfCancelled(cancelled)
    this.#session = { secrets, access }
    this.#report('connected')
  }

  /** Returns false when the vault has no link. */
  async #check(cancelled: AbortSignal, renewFirst: boolean): Promise<boolean> {
    return this.#watched(async () => {
      const secrets = await this.#stored()
      stopIfCancelled(cancelled)
      if (!secrets) {
        this.#session = undefined
        this.#status = { state: 'off' }
        return false
      }
      if (this.#status.state === 'off') this.#status = { state: 'unverified' }
      await this.#verify(secrets, cancelled, renewFirst)
      this.#report('connected')
      return true
    })
  }

  /** A failure about the stored link changes what the status says about it. */
  async #watched<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work()
    } catch (error) {
      const known = safeFailure(error)
      if (known.effect === 'error') this.#session = undefined
      if (known.effect !== 'untouched') this.#report(known.effect, known.message)
      throw known
    }
  }

  /** At most one renewal per check: a token refused right after it was issued stays refused. */
  async #verify(secrets: Secrets, cancelled: AbortSignal, renewFirst: boolean) {
    const cached = renewFirst ? undefined : this.#cachedAccess(secrets)
    if (cached && (await this.#client.accepts(cached, cancelled))) return
    const access = await this.#client.renew(secrets, cancelled)
    stopIfCancelled(cancelled)
    this.#session = { secrets, access }
    if (!(await this.#client.accepts(access, cancelled))) throw failure('refused')
  }

  #cachedAccess(secrets: Secrets) {
    const session = this.#session
    if (!session || !sameSecrets(session.secrets, secrets)) return undefined
    return this.#now() < session.access.expiresAt - renewalMarginMs ? session.access : undefined
  }

  /** The vault is the source of truth, so every check reads it again. */
  async #stored(): Promise<Secrets | undefined> {
    let stored: Secrets | undefined
    try {
      stored = await this.#vault.read()
    } catch {
      throw failure('vaultRead')
    }
    if (!stored) return undefined
    const { clientId, clientSecret, refreshToken } = stored
    if (![clientId, clientSecret, refreshToken].every(isToken)) throw failure('vaultRead')
    return { clientId, clientSecret, refreshToken }
  }

  #report(state: ConnectionStatus['state'], message?: string) {
    const checkedAt = new Date(this.#now()).toISOString()
    this.#status = { state, checkedAt, ...(message ? { message } : {}) }
  }
}

/** Creates the Zoho Sprints link of one product. Each call has its own memory and queue. */
export function zohoLink(
  vault: Vault,
  options: { fetch?: typeof fetch; now?: () => number } = {},
): ZohoLink {
  return new ProductLink(vault, options.fetch ?? globalThis.fetch, options.now ?? Date.now)
}
