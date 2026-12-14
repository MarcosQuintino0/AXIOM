import type { TicketEvidence } from './evidence-types.js'
import { isRecord, safeLabel } from './safety.js'

export interface ZohoConfig {
  enabled?: unknown
  teamId?: unknown
  projectId?: unknown
  sprintId?: unknown
  tokenEnv?: unknown
  host?: unknown
  acceptanceField?: unknown
}

export interface ZohoProvenance {
  system: 'zoho-sprints'
  host: string
  itemId: string
}

interface ZohoEvidence {
  gap?: string
  ticket?: TicketEvidence
  provenance?: ZohoProvenance
}

const hosts = new Set([
  'sprintsapi.zoho.com',
  'sprintsapi.zoho.eu',
  'sprintsapi.zoho.in',
  'sprintsapi.zoho.com.au',
  'sprintsapi.zoho.jp',
])
const idPattern = /^\d{1,32}$/
const maxResponseBytes = 256 * 1024

async function responseJson(response: Response): Promise<unknown> {
  const reader = response.body?.getReader()
  if (!reader) throw new Error('missing-body')
  const chunks = []
  let size = 0
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) return JSON.parse(Buffer.concat(chunks, size).toString('utf8'))
      size += value.byteLength
      if (size > maxResponseBytes) throw new Error('response-too-large')
      chunks.push(value)
    }
  } finally {
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}

function validId(id: unknown): id is string {
  return typeof id === 'string' && idPattern.test(id)
}

function ticketRequest(config: ZohoConfig, itemId: unknown) {
  const {
    teamId,
    projectId,
    sprintId,
    tokenEnv = 'ZOHO_SPRINTS_ACCESS_TOKEN',
    host = 'sprintsapi.zoho.com',
  } = config
  if (
    typeof host !== 'string' ||
    !hosts.has(host) ||
    !validId(teamId) ||
    !validId(projectId) ||
    !validId(sprintId) ||
    !validId(itemId) ||
    typeof tokenEnv !== 'string' ||
    !/^ZOHO_[A-Z0-9_]{1,70}$/.test(tokenEnv)
  )
    return undefined
  const url = new URL(
    `/zsapi/team/${teamId}/projects/${projectId}/sprints/${sprintId}/item/${itemId}/?action=details`,
    `https://${host}`,
  )

  return { host, itemId, tokenEnv, url }
}

type RequestScope = NonNullable<ReturnType<typeof ticketRequest>>

function ticketDetails(
  payload: unknown,
  { host, itemId }: RequestScope,
  token: string,
  config: ZohoConfig,
): ZohoEvidence {
  const items: unknown[] = isRecord(payload) && Array.isArray(payload.items) ? payload.items : []
  const item = items.find(
    (entry): entry is Record<string, unknown> => isRecord(entry) && entry.itemId === itemId,
  )
  if (
    !isRecord(payload) ||
    payload.status !== 'success' ||
    !item ||
    typeof item.itemName !== 'string'
  )
    return { gap: 'zoho-response-unrecognized' }
  const strip = (value: unknown) =>
    typeof value === 'string' ? value.replaceAll(token, '[REDACTED]') : ''
  const criteria =
    typeof config.acceptanceField === 'string' &&
    /^UDF_(?:RTEXT|TEXT)\d{1,3}$/.test(config.acceptanceField)
      ? safeLabel(strip(item[config.acceptanceField]), 1600)
          .split(/\r?\n/)
          .filter(Boolean)
          .slice(0, 10)
      : []
  return {
    ticket: {
      id: itemId,
      title: safeLabel(strip(item.itemName), 220),
      description: safeLabel(strip(item.description), 1600),
      acceptanceCriteria: criteria,
    },
    provenance: { system: 'zoho-sprints', host, itemId },
  }
}

/** Retrieve the configured Zoho Sprints record within the read-only scope. */
export async function readZohoTicket(
  config: ZohoConfig | undefined,
  itemId: unknown,
): Promise<ZohoEvidence> {
  if (config?.enabled !== true) return {}

  const request = ticketRequest(config, itemId)
  if (!request) return { gap: 'zoho-config-incomplete' }
  const { tokenEnv, url } = request
  const token = process.env[tokenEnv]
  if (!token || !/^[A-Za-z0-9._~-]{1,4096}$/.test(token)) return { gap: 'zoho-token-unavailable' }
  try {
    const response = await fetch(url, {
      method: 'GET',
      headers: { authorization: `Zoho-oauthtoken ${token}` },
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
    })
    if (!response.ok) {
      await response.body?.cancel()
      return { gap: 'zoho-http-unavailable' }
    }
    const payload = await responseJson(response)

    return ticketDetails(payload, request, token, config)
  } catch {
    return { gap: 'zoho-request-unavailable' }
  }
}
