import { isRecord } from '../../../contracts/record.js'
import { failure, type LinkFailure } from './link-failure.js'
import type { Credentials, Secrets } from './link-model.js'
import { type Answer, send } from './link-transport.js'
import { routeUrl, type SprintsRoute } from './sprints-routes.js'

const tokenUrl = 'https://accounts.zoho.com/oauth/v2/token'
/** Registered for the Self Client in the guide. Nothing listens on it. */
const redirectUri = 'https://localhost.com'
const maxTokenBytes = 16 * 1024
const maxTeamsBytes = 1024 * 1024
/** A description may carry its images inside the text. */
const maxReadBytes = 8 * 1024 * 1024
const maxLifetimeSeconds = 3600

export interface Access {
  token: string
  /** Epoch in milliseconds, counted from before the request. */
  expiresAt: number
}

/** Visible ASCII only, so that a value can never split a header. */
export function isToken(value: unknown): value is string {
  return typeof value === 'string' && /^[\x21-\x7e]{1,4096}$/.test(value)
}

/** Failures that mean the same at both addresses. */
function serviceFailure({ status }: Answer): LinkFailure | undefined {
  if (status === 429) return failure('limited')
  return status >= 500 ? failure('unavailable') : undefined
}

/** Zoho answers a refused token request with an `error` name, often under HTTP 200. */
function tokenFailure(error: unknown, renewing: boolean): LinkFailure {
  switch (String(error).toLowerCase().replaceAll(' ', '_')) {
    // Zoho uses this name for too many token requests in a row.
    case 'access_denied':
      return failure('limited')
    case 'invalid_client':
    case 'invalid_client_secret':
      return failure('client')
    case 'invalid_code':
    case 'invalid_grant':
      return failure(renewing ? 'revoked' : 'code')
    default:
      return failure('refused')
  }
}

function lifetime(value: unknown): number {
  const seconds = Number(value)
  if (!Number.isFinite(seconds) || seconds <= 0) throw failure('unrecognized')
  return Math.min(seconds, maxLifetimeSeconds) * 1000
}

/** Every text where Zoho may name the reason. Used to classify and never shown. */
function reasonText(payload: unknown): string {
  if (!isRecord(payload)) return ''
  const nested = isRecord(payload.error) ? payload.error : {}
  return [payload.code, payload.message, payload.error, nested.code, nested.message]
    .filter((value) => typeof value === 'string')
    .join(' ')
}

const reading = (route: SprintsRoute, token: string) => ({
  url: routeUrl(route),
  method: 'GET' as const,
  headers: { accept: 'application/json', authorization: `Zoho-oauthtoken ${token}` },
})

/** An access that ended. Zoho uses its own code under HTTP 400, besides HTTP 401. */
const expired = ({ status, payload }: Answer) =>
  status === 401 || (status === 400 && isRecord(payload) && String(payload.code) === '7700')

/** Failures that end a reading and say nothing about the link itself. */
function readFailure(answer: Answer): LinkFailure {
  const { status, payload } = answer
  const unavailable = serviceFailure(answer)
  if (unavailable) return unavailable
  if (status === 403 || /scope/i.test(reasonText(payload))) return failure('readScope')
  if (status === 404) return failure('notFound')
  return failure(status >= 400 ? 'readRefused' : 'unrecognized')
}

/** The token address and the fixed reading routes, with one attempt per call. */
export class ZohoClient {
  readonly #fetch: typeof fetch
  readonly #now: () => number

  constructor(fetcher: typeof fetch, now: () => number) {
    this.#fetch = fetcher
    this.#now = now
  }

  /** Spends the grant code. Both the access and the refresh token are required. */
  async authorize({ clientId, clientSecret, code }: Credentials, cancelled: AbortSignal) {
    const { access, payload } = await this.#token(
      {
        grant_type: 'authorization_code',
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        code,
      },
      cancelled,
    )
    const refreshToken = payload.refresh_token
    if (!isToken(refreshToken)) throw failure('noRenewal')
    return { access, refreshToken }
  }

  async renew({ clientId, clientSecret, refreshToken }: Secrets, cancelled: AbortSignal) {
    const { access } = await this.#token(
      {
        grant_type: 'refresh_token',
        client_id: clientId,
        client_secret: clientSecret,
        refresh_token: refreshToken,
      },
      cancelled,
    )
    return access
  }

  /** Asks for the teams and discards them. Returns false only when the access token expired. */
  async accepts({ token }: Access, cancelled: AbortSignal): Promise<boolean> {
    const answer = await send(
      this.#fetch,
      {
        ...reading({ kind: 'teams' }, token),
        maxBytes: maxTeamsBytes,
      },
      cancelled,
    )
    const { ok, status, payload } = answer
    if (ok && isRecord(payload) && payload.status === 'success') return true
    const unavailable = serviceFailure(answer)
    if (unavailable) throw unavailable
    // The scope comes first: Zoho may report it under HTTP 401, and renewing would not fix it.
    if (status === 403 || /scope/i.test(reasonText(payload))) throw failure('scope')
    if (expired(answer)) return false
    throw failure(status >= 400 ? 'refused' : 'unrecognized')
  }

  /** Reads one route. Returns undefined only when the access token expired. */
  async read(route: SprintsRoute, { token }: Access, cancelled: AbortSignal) {
    const answer = await send(
      this.#fetch,
      { ...reading(route, token), maxBytes: maxReadBytes },
      cancelled,
    )
    const { ok, payload } = answer
    const accepted = isRecord(payload) && [undefined, 'success'].some((it) => it === payload.status)
    if (ok && accepted) return payload
    if (expired(answer) && !/scope/i.test(reasonText(payload))) return undefined
    throw readFailure(answer)
  }

  async #token(fields: Record<string, string>, cancelled: AbortSignal) {
    const requestedAt = this.#now()
    const answer = await send(
      this.#fetch,
      {
        url: tokenUrl,
        method: 'POST',
        headers: {
          accept: 'application/json',
          'content-type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams(fields),
        maxBytes: maxTokenBytes,
      },
      cancelled,
    )
    const unavailable = serviceFailure(answer)
    if (unavailable) throw unavailable
    const { ok, payload } = answer
    if (!isRecord(payload)) throw failure('unrecognized')
    if (payload.error !== undefined)
      throw tokenFailure(payload.error, fields.grant_type === 'refresh_token')
    const token = payload.access_token
    if (!ok || !isToken(token)) throw failure('unrecognized')
    const access: Access = { token, expiresAt: requestedAt + lifetime(payload.expires_in) }
    return { access, payload }
  }
}
