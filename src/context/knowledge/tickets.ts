import { requireThat as check } from '../../core/shared/assertions.js'
import { ingestKnowledge, readKnowledge } from './index.js'
import { fingerprint } from './merge.js'
import { readLocal } from './paths.js'
import type {
  KnowledgeConflict,
  KnowledgeGap,
  KnowledgeItem,
  KnowledgeRecord,
  KnowledgeScope,
  KnowledgeView,
} from './types.js'
import { day, identifier, object, parseScope, text, versionLabel } from './validation.js'

/** One local, synthetic Zoho Desk export for a single product version. */
interface TicketExport {
  system: 'zoho-desk-export'
  organization: string
  product: string
  version: string
  exportedOn: string
  tickets: TicketRevision[]
}

/** A ticket revision is a requested change, never a confirmed rule. */
export interface TicketRevision {
  ticket: string
  revision: number
  modifiedOn: string
  subject: string
  description: string
  requirement?: { key: string; value: string }
}

interface TicketSyncLog {
  source: string
  status: 'imported' | 'unchanged' | 'unavailable'
  revisionBefore: number
  revisionAfter: number
  received: number
  added: string[]
  duplicates: number
  conflicts: KnowledgeConflict[]
}

interface RuleStatus {
  key: string
  state: 'confirmed' | 'observed' | 'proposed' | 'absent'
  current?: { id: string; source: string }
  rules: string[]
  proposals: string[]
  gaps: KnowledgeGap[]
}

const unavailableCodes = new Set(['ENOENT', 'EACCES', 'EBUSY', 'EPERM', 'ETIMEDOUT'])

/** Stable ID per ticket revision, so a repeated export never adds a second entry. */
export function ticketId(ticket: string, revision: number) {
  return `zoho:${ticket}:r${revision}`
}

function requirement(value: unknown) {
  if (value === undefined) return {}
  const raw = object(value, ['key', 'value'])
  return { requirement: { key: text(raw.key, 240).trim(), value: text(raw.value, 1000).trim() } }
}

function parseRevision(value: unknown, exportedOn: string): TicketRevision {
  const raw = object(value, [
    'ticket',
    'revision',
    'modifiedOn',
    'subject',
    'description',
    'requirement',
  ])
  const { ticket, revision } = raw
  check(identifier(ticket) && !ticket.includes(':'), 'Invalid ticket number')
  check(
    typeof revision === 'number' && Number.isSafeInteger(revision) && revision >= 1,
    'Invalid ticket revision',
  )
  const modifiedOn = day(raw.modifiedOn)
  check(modifiedOn <= exportedOn, 'Ticket revision is newer than its export')
  return {
    ticket,
    revision,
    modifiedOn,
    subject: text(raw.subject, 500).trim(),
    description: text(raw.description, 16000).trim(),
    ...requirement(raw.requirement),
  }
}

/** Validate the closed export contract against the mission's product, version and date. */
function parseTicketExport(scope: KnowledgeScope, value: unknown): TicketExport {
  const raw = object(value, [
    'system',
    'organization',
    'product',
    'version',
    'exportedOn',
    'tickets',
  ])
  check(raw.system === 'zoho-desk-export', 'Unsupported ticket export')
  check(
    raw.organization === scope.organization &&
      raw.product === scope.product &&
      versionLabel(raw.version) === scope.version,
    'Ticket export belongs to another product or version',
  )
  const exportedOn = day(raw.exportedOn)
  check(exportedOn <= scope.asOf, 'Ticket export is newer than the mission date')
  check(Array.isArray(raw.tickets) && raw.tickets.length <= 10000, 'Expected a bounded ticket list')
  const tickets = Array.from(raw.tickets, (entry) => parseRevision(entry, exportedOn))
  const { organization, product, version } = scope
  return { system: 'zoho-desk-export', organization, product, version, exportedOn, tickets }
}

function toItem(source: string, version: string, entry: TicketRevision): KnowledgeItem {
  const { ticket, revision, modifiedOn, subject, description, requirement: claim } = entry
  return {
    id: ticketId(ticket, revision),
    source,
    kind: 'ticket',
    origin: `zoho-desk#${ticket}@r${revision}`,
    line: revision,
    version,
    text: `${subject}\n\n${description}`,
    validFrom: modifiedOn,
    ...(claim && { claim }),
  }
}

function plain(record: KnowledgeRecord): KnowledgeItem {
  const item: KnowledgeItem & Partial<Pick<KnowledgeRecord, 'stale' | 'digest'>> = { ...record }
  delete item.stale
  delete item.digest
  return item
}

/** The ticket source holds only adapter output, never a curated rule or decision. */
function priorTickets(view: KnowledgeView, source: string) {
  const items = view.items.filter((item) => item.source === source).map(plain)
  check(
    items.every((item) => item.kind === 'ticket' && item.id.startsWith('zoho:')),
    'Ticket source contains curated knowledge',
  )
  return items
}

function accumulate(prior: KnowledgeItem[], incoming: KnowledgeItem[]) {
  const merged = new Map(prior.map((item) => [item.id, item]))
  for (const item of incoming) {
    const known = merged.get(item.id)
    check(
      !known || fingerprint(known) === fingerprint(item),
      'Ticket revision changed without a new revision number',
    )
    merged.set(item.id, item)
  }
  return merged
}

function logEntry(
  source: string,
  before: KnowledgeView,
  after: KnowledgeView,
  counts: { received: number; added: string[] },
): TicketSyncLog {
  const status = after.revision === before.revision ? 'unchanged' : 'imported'
  return {
    source,
    status,
    revisionBefore: before.revision,
    revisionAfter: after.revision,
    received: counts.received,
    added: counts.added,
    duplicates: counts.received - counts.added.length,
    conflicts: after.conflicts,
  }
}

function requireSource(grant: KnowledgeScope, source: string) {
  check(identifier(source) && grant.sources.includes(source), 'Ticket source is not authorized')
}

/** Add every revision once and preserve earlier revisions omitted by a partial export. */
export function importTickets(root: string, scope: KnowledgeScope, source: string, value: unknown) {
  const grant = parseScope(scope)
  requireSource(grant, source)
  const exported = parseTicketExport(grant, value)
  const before = readKnowledge(root, grant)
  const prior = priorTickets(before, source)
  const incoming = exported.tickets.map((entry) => toItem(source, grant.version, entry))
  const merged = accumulate(prior, incoming)
  const known = new Set(prior.map((item) => item.id))
  const added = [...new Set(incoming.map((item) => item.id))].filter((id) => !known.has(id))
  const view = ingestKnowledge(root, grant, { items: [...merged.values()] })
  const log = logEntry(source, before, view, { received: incoming.length, added })
  return { view, log }
}

/** A failed read marks the source stale. It never removes stored revisions. */
export function markTicketsUnavailable(root: string, scope: KnowledgeScope, source: string) {
  const grant = parseScope(scope)
  requireSource(grant, source)
  const before = readKnowledge(root, grant)
  priorTickets(before, source)
  const view = ingestKnowledge(root, grant, { items: [], unavailable: [source] })
  const log: TicketSyncLog = {
    ...logEntry(source, before, view, { received: 0, added: [] }),
    status: 'unavailable',
  }
  return { view, log }
}

function unavailable(error: unknown) {
  const code = error instanceof Error && 'code' in error ? error.code : undefined
  return typeof code === 'string' && unavailableCodes.has(code)
}

/** Synchronize one explicit export path under the QA root. Invalid content still fails closed. */
export function syncTickets(root: string, scope: KnowledgeScope, source: string, path: string) {
  let value: unknown
  try {
    value = readLocal(root, path)
  } catch (error) {
    if (!unavailable(error)) throw error
    return markTicketsUnavailable(root, scope, source)
  }
  return importTickets(root, scope, source, value)
}

function confirmedBy(view: KnowledgeView, id: string) {
  return view.items.some(
    (item) =>
      item.kind === 'decision' &&
      !item.stale &&
      item.review?.verdict === 'confirmed' &&
      item.derivedFrom?.includes(id),
  )
}

/** Separate confirmed rules, unreviewed rules and ticket proposals for one claim key. */
export function ruleStatus(view: KnowledgeView, key: string): RuleStatus {
  const claims = view.items.filter((item) => item.claim?.key === key && !item.stale)
  const rules = claims.filter((item) => item.kind === 'rule')
  const proposals = claims.filter((item) => item.kind === 'ticket').map((item) => item.id)
  const confirmed = rules.find((item) => confirmedBy(view, item.id))
  let state: RuleStatus['state'] = 'absent'
  if (confirmed) state = 'confirmed'
  else if (rules.length) state = 'observed'
  else if (proposals.length) state = 'proposed'
  return {
    key,
    state,
    ...(confirmed && { current: { id: confirmed.id, source: confirmed.source } }),
    rules: rules.map((item) => item.id),
    proposals,
    gaps: view.gaps,
  }
}
