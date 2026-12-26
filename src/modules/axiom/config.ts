import { readFileSync } from 'node:fs'

import { isRecord } from '../../contracts/record.js'
import type { Probe } from './probes.js'
import type { Sources } from './sources.js'

export interface Scope {
  id: string
  version: string
  changes: string[]
  coverage: string[]
  probes: Probe[]
  /** Automated tests chosen for a simulated ticket. They run from the local clone. */
  tests?: string[]
}
export interface Profile {
  product: string
  base: string
  scopes: Scope[]
  sources: Sources
  /** Optional web links supplied by the operator. They are not part of the test scope. */
  ticketUrls?: ReadonlyMap<string, string>
}

function text(value: unknown) {
  if (typeof value !== 'string' || value.length > 500) throw new Error('Invalid profile field')
  return value.trim()
}
function list(value: unknown) {
  if (!Array.isArray(value) || value.length > 32) throw new Error('Expected a bounded list')
  return value.map(text)
}
function probe(value: unknown): Probe {
  if (!isRecord(value)) throw new Error('Expected a check')
  return {
    name: text(value.name),
    path: text(value.path),
    field: text(value.field),
    expected: text(value.expected),
  }
}
function scope(value: unknown): Scope {
  if (!isRecord(value) || !Array.isArray(value.probes) || value.probes.length > 12)
    throw new Error('Invalid scope')
  const id = text(value.id)
  if (!/^\d{1,32}$/.test(id)) throw new Error('Expected numeric Zoho item ID')
  const probes = value.probes.map(probe)
  if (new Set(probes.map((item) => item.name)).size !== probes.length)
    throw new Error('Duplicate check')
  return {
    id,
    version: text(value.version),
    changes: list(value.changes),
    coverage: list(value.coverage),
    probes,
  }
}

function ticketLinks(items: unknown[]) {
  const ticketUrls = new Map<string, string>()
  for (const item of items) {
    if (isRecord(item) && item.zohoUrl !== undefined)
      ticketUrls.set(text(item.id), text(item.zohoUrl))
  }
  return ticketUrls.size ? { ticketUrls } : {}
}

/** Accept only explicit read scopes from a local, operator-controlled file. */
export function loadProfile(path: string): Profile {
  const data: unknown = JSON.parse(readFileSync(path, 'utf8'))
  if (!isRecord(data) || !isRecord(data.zoho) || !Array.isArray(data.items))
    throw new Error('Invalid profile')
  const product = text(data.product),
    base = text(data.base)
  const scopes = data.items.map(scope),
    ids = scopes.map((item) => item.id)
  if (!product || !ids.length || ids.length > 20 || new Set(ids).size !== ids.length)
    throw new Error('Invalid product or item list')
  const { teamId, projectId, sprintId, host, acceptanceField } = data.zoho
  return {
    product,
    base,
    scopes,
    ...ticketLinks(data.items),
    sources: {
      zoho: {
        enabled: true,
        teamId,
        projectId,
        sprintId,
        ...(host ? { host } : {}),
        acceptanceField,
      },
      ids,
      projects: list(data.projects),
    },
  }
}
