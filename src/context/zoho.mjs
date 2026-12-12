import { safeLabel } from './safety.mjs'

const hosts = new Set([
  'sprintsapi.zoho.com',
  'sprintsapi.zoho.eu',
  'sprintsapi.zoho.in',
  'sprintsapi.zoho.com.au',
  'sprintsapi.zoho.jp',
])
const idPattern = /^\d{1,32}$/
const maxResponseBytes = 256 * 1024

async function responseJson(response) {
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

export async function readZohoTicket(config, itemId) {
  if (config?.enabled !== true) return {}
  const {
    teamId,
    projectId,
    sprintId,
    tokenEnv = 'ZOHO_SPRINTS_ACCESS_TOKEN',
    host = 'sprintsapi.zoho.com',
  } = config
  if (
    !hosts.has(host) ||
    ![teamId, projectId, sprintId, itemId].every((id) => typeof id === 'string' && idPattern.test(id)) ||
    typeof tokenEnv !== 'string' ||
    !/^ZOHO_[A-Z0-9_]{1,70}$/.test(tokenEnv)
  )
    return { gap: 'zoho-config-incomplete' }
  const token = process.env[tokenEnv]
  if (!token || !/^[A-Za-z0-9._~-]{1,4096}$/.test(token)) return { gap: 'zoho-token-unavailable' }
  const url = new URL(
    `/zsapi/team/${teamId}/projects/${projectId}/sprints/${sprintId}/item/${itemId}/?action=details`,
    `https://${host}`,
  )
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
    const item = Array.isArray(payload?.items) && payload.items.find((entry) => entry?.itemId === itemId)
    if (payload?.status !== 'success' || !item || typeof item.itemName !== 'string')
      return { gap: 'zoho-response-unrecognized' }
    const strip = (value) => (typeof value === 'string' ? value.replaceAll(token, '[REDACTED]') : '')
    const criteria =
      config.acceptanceField && /^UDF_(?:RTEXT|TEXT)\d{1,3}$/.test(config.acceptanceField)
        ? safeLabel(strip(item[config.acceptanceField]), 1600).split(/\r?\n/).filter(Boolean).slice(0, 10)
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
  } catch {
    return { gap: 'zoho-request-unavailable' }
  }
}
