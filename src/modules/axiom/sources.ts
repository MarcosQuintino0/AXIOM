import type { TicketEvidence } from '../../context/evidence-types.js'
import { isRecord, safeLabel } from '../../context/safety.js'
import { readZohoTicket, type ZohoConfig } from '../../context/zoho.js'
import { GitHub } from './github.js'

export interface Sources {
  zoho: ZohoConfig
  ids: string[]
  projects: string[]
  /** Projects of the list above that live on GitHub. The others are read from GitLab. */
  github?: string[]
  /** How many runs to read from each project. */
  limit?: number
}
/** Runs read from each project by a full reading. A refresh reads only the newest ones. */
export const fullReading = 100

export interface Pipeline {
  project: string
  id: number
  status: string
  ref: string
  sha: string
  updated: string
  /** Number shown by GitHub. GitLab uses the id. */
  number?: number
  /** GitHub workflow attempt, separate from a test retry within a report. */
  attempt?: number
  started?: string
  title?: string
  url?: string
}

interface PipelineRead {
  pipelines: Pipeline[]
  gaps: string[]
}

const maxIds = 20
const maxProjects = 12
const shortReading = 10
const maxResponseBytes = 256 * 1024
const timeoutMs = 5000
const ticketId = /^\d{1,32}$/
const projectSegment = /^[A-Za-z0-9_](?:[A-Za-z0-9_.-]{0,253}[A-Za-z0-9_-])?$/
const zohoReasons: Record<string, string> = {
  'zoho-config-incomplete': 'configuração incompleta ou inválida',
  'zoho-token-unavailable': 'token de acesso ausente ou inválido nas variáveis de ambiente',
  'zoho-http-unavailable': 'o serviço recusou a consulta (erro HTTP)',
  'zoho-request-unavailable': 'falha de rede, tempo limite ou resposta ilegível',
  'zoho-response-unrecognized': 'resposta não reconhecida ou de outro chamado',
}

/** The same allowlist applies to display and network requests. */
export function validProject(project: string) {
  const segments = project.split('/')
  return (
    project.length <= 255 &&
    segments.length >= 2 &&
    segments.every((segment) => projectSegment.test(segment))
  )
}

function bounded(values: string[], max: number, label: string, gaps: string[]) {
  const unique = new Map(values.map((value) => [value.toLowerCase(), value]))
  if (unique.size > max)
    gaps.push(`${label}: limite de ${max} excedido; ${unique.size - max} item(ns) sem consulta.`)
  return [...unique.values()].slice(0, max)
}

async function readTicket(
  zoho: ZohoConfig,
  id: string,
  position: number,
): Promise<{ ticket: TicketEvidence } | { gap: string }> {
  if (!ticketId.test(id))
    return { gap: `Zoho: o identificador na posição ${position} é inválido e não foi consultado.` }
  const { ticket, gap } = await readZohoTicket(zoho, id)
  if (ticket?.id === id) return { ticket }
  const reason = zohoReasons[gap ?? ''] ?? 'leitura indisponível'
  return { gap: `Zoho, chamado ${id}: ${reason}.` }
}

async function readTickets(zoho: ZohoConfig, ids: string[]) {
  const tickets: TicketEvidence[] = []
  const gaps: string[] = []
  const selected = bounded(ids, maxIds, 'Zoho', gaps)
  if (selected.length && zoho.enabled !== true) {
    gaps.push('Zoho: integração desativada; os chamados configurados não foram lidos.')
    return { tickets, gaps }
  }
  const reads = await Promise.all(selected.map((id, index) => readTicket(zoho, id, index + 1)))
  for (const read of reads) {
    if ('ticket' in read) tickets.push(read.ticket)
    else gaps.push(read.gap)
  }
  return { tickets, gaps }
}

function httpReason(status: number) {
  if (status >= 300 && status < 400) return 'redirecionamento recusado'
  if (status === 401 || status === 403) return `acesso recusado (HTTP ${status})`
  if (status === 404) return 'projeto não encontrado ou sem acesso (HTTP 404)'
  if (status === 429) return 'limite de requisições atingido (HTTP 429)'
  return `erro HTTP ${status}`
}

function failureReason(error: unknown) {
  if (error instanceof SyntaxError) return 'resposta em formato inválido'
  if (isRecord(error) && error.name === 'TimeoutError') return 'tempo limite excedido'
  return 'falha de rede, redirecionamento ou leitura interrompida'
}

/** Return the body text, or undefined when it exceeds the size limit. */
async function boundedBody(response: Response) {
  const reader = response.body?.getReader()
  if (!reader) return ''
  const chunks: Uint8Array[] = []
  let size = 0
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) return Buffer.concat(chunks, size).toString('utf8')
      size += value.byteLength
      if (size > maxResponseBytes) return undefined
      chunks.push(value)
    }
  } finally {
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}

function belongsTo(webUrl: unknown, project: string, id: number) {
  const expected = `https://gitlab.com/${project}/-/pipelines/${id}`
  return typeof webUrl === 'string' && webUrl.toLowerCase() === expected.toLowerCase()
}

function validRef(ref: unknown): ref is string {
  return typeof ref === 'string' && ref.length > 0 && ref.length <= 255 && !/\p{Cc}/u.test(ref)
}

function validDate(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length <= 40 &&
    /^\d{4}-\d{2}-\d{2}T/.test(value) &&
    !Number.isNaN(Date.parse(value))
  )
}

function parsePipeline(entry: unknown, project: string, token: string): Pipeline | undefined {
  if (!isRecord(entry)) return undefined
  const { id, status, ref, sha, updated_at: updated, web_url: webUrl } = entry
  if (typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0) return undefined
  if (!belongsTo(webUrl, project, id)) return undefined
  if (typeof status !== 'string' || !/^[a-z_]{1,40}$/.test(status)) return undefined
  if (typeof sha !== 'string' || !/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(sha)) return undefined
  if (!validRef(ref) || !validDate(updated)) return undefined
  const label = safeLabel(ref.replaceAll(token, '[REDACTED]'), 255)
  return { project, id, status, ref: label, sha, updated }
}

function parsePipelines(payload: unknown, project: string, token: string, limit: number) {
  if (!Array.isArray(payload) || payload.length > limit) return undefined
  const entries: unknown[] = payload
  const pipelines: Pipeline[] = []
  for (const entry of entries) {
    const pipeline = parsePipeline(entry, project, token)
    if (!pipeline) return undefined
    pipelines.push(pipeline)
  }
  return pipelines
}

function unavailable(project: string, reason: string): PipelineRead {
  return { pipelines: [], gaps: [`GitLab, projeto ${project}: ${reason}.`] }
}

async function readProject(project: string, token: string, limit: number): Promise<PipelineRead> {
  const url = `https://gitlab.com/api/v4/projects/${encodeURIComponent(project)}/pipelines?per_page=${limit}`
  try {
    const response = await fetch(url, {
      method: 'GET',
      headers: { 'private-token': token },
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
    })
    if (!response.ok || response.redirected) {
      await response.body?.cancel()
      return unavailable(project, httpReason(response.redirected ? 302 : response.status))
    }
    const body = await boundedBody(response)
    if (body === undefined) return unavailable(project, 'resposta maior que o limite permitido')
    const pipelines = parsePipelines(JSON.parse(body), project, token, limit)
    if (!pipelines) return unavailable(project, 'resposta não reconhecida ou de outro projeto')
    if (!pipelines.length) return unavailable(project, 'nenhum pipeline retornado')
    return { pipelines, gaps: [] }
  } catch (error) {
    return unavailable(project, failureReason(error))
  }
}

async function readPipelines(projects: string[], limit: number): Promise<PipelineRead> {
  const gaps: string[] = []
  const selected = bounded(projects, maxProjects, 'GitLab', gaps)
  const valid = selected.filter((project, index) => {
    if (validProject(project)) return true
    gaps.push(`GitLab: o projeto na posição ${index + 1} é inválido; use grupo/projeto.`)
    return false
  })
  if (!valid.length) return { pipelines: [], gaps }
  const token = process.env.GITLAB_TOKEN
  if (!token || !/^[A-Za-z0-9._~-]{1,4096}$/.test(token)) {
    gaps.push('GitLab: GITLAB_TOKEN ausente ou inválido; os pipelines não foram consultados.')
    return { pipelines: [], gaps }
  }
  const reads = await Promise.all(valid.map((project) => readProject(project, token, limit)))
  return {
    pipelines: reads.flatMap((read) => read.pipelines),
    gaps: [...gaps, ...reads.flatMap((read) => read.gaps)],
  }
}

/** Read the configured tickets and pipelines, reporting every unavailable source as a gap. */
export async function syncSources(
  input: Sources,
  github: GitHub = new GitHub(),
): Promise<{ tickets: TicketEvidence[]; pipelines: Pipeline[]; gaps: string[] }> {
  const onGitHub = input.github ?? []
  const limit = input.limit ?? shortReading
  const onGitLab = input.projects.filter((project) => !onGitHub.includes(project))
  const [zoho, gitlab, ...reads] = await Promise.all([
    readTickets(input.zoho, input.ids),
    readPipelines(onGitLab, limit),
    ...onGitHub.map((project) => github.runs(project, limit)),
  ])
  return {
    tickets: zoho.tickets,
    pipelines: [...gitlab.pipelines, ...reads.flatMap((read) => read.pipelines)],
    gaps: [...zoho.gaps, ...gitlab.gaps, ...reads.flatMap((read) => read.gaps)],
  }
}
