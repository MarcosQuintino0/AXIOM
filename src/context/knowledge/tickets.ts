import { requireThat as check } from '../../core/shared/assertions.js'
import { amendKnowledge } from './index.js'
import { fingerprint } from './merge.js'
import { readLocal } from './paths.js'
import type {
  KnowledgeConflict,
  KnowledgeGap,
  KnowledgeItem,
  KnowledgeRecord,
  KnowledgeReview,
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

/** Synchronization outcome shared by the local ticket and sprint adapters. */
export interface TicketSyncLog {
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
  state: 'confirmed' | 'disputed' | 'observed' | 'proposed' | 'absent'
  current?: { id: string; source: string }
  rules: string[]
  refuted: string[]
  stale: string[]
  proposals: string[]
  conflicts: KnowledgeConflict[]
  gaps: KnowledgeGap[]
}

/** Keeps `zoho:<ticket>:r<revision>` within the 100-character knowledge identity. */
const maxTicketLength = 60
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
  check(
    identifier(ticket) && !ticket.includes(':') && ticket.length <= maxTicketLength,
    'Invalid ticket number',
  )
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

/** Strip view-only fields so a stored record can be resubmitted unchanged. */
export function plain(record: KnowledgeRecord): KnowledgeItem {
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

/** Derive the log from the store revisions, so a replay is reported as unchanged. */
export function logEntry(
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

/**
 * Add every revision once and preserve earlier revisions omitted by a partial export.
 * The prior revisions are read inside the same write transaction that stores the result.
 */
export function importTickets(root: string, scope: KnowledgeScope, source: string, value: unknown) {
  const grant = parseScope(scope)
  requireSource(grant, source)
  const exported = parseTicketExport(grant, value)
  const incoming = exported.tickets.map((entry) => toItem(source, grant.version, entry))
  let added: string[] = []
  const { before, view } = amendKnowledge(root, grant, (stored) => {
    const prior = priorTickets(stored, source)
    const known = new Set(prior.map((item) => item.id))
    added = [...new Set(incoming.map((item) => item.id))].filter((id) => !known.has(id))
    return { items: [...accumulate(prior, incoming).values()] }
  })
  const log = logEntry(source, before, view, { received: incoming.length, added })
  return { view, log }
}

/** A failed read marks the source stale. It never removes stored revisions. */
export function markTicketsUnavailable(root: string, scope: KnowledgeScope, source: string) {
  const grant = parseScope(scope)
  requireSource(grant, source)
  const { before, view } = amendKnowledge(root, grant, (stored) => {
    priorTickets(stored, source)
    return { items: [], unavailable: [source] }
  })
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
  requireSource(parseScope(scope), source)
  let value: unknown
  try {
    value = readLocal(root, path)
  } catch (error) {
    if (!unavailable(error)) throw error
    return markTicketsUnavailable(root, scope, source)
  }
  return importTickets(root, scope, source, value)
}

function reviewedAs(
  view: KnowledgeView,
  rule: KnowledgeRecord,
  verdict: KnowledgeReview['verdict'],
) {
  if (verdict === 'refuted')
    return view.items.some(
      (item) =>
        item.kind === 'decision' &&
        !item.stale &&
        item.review?.verdict === 'refuted' &&
        item.review.references.some((ref) => ref.id === rule.id && ref.digest === rule.digest),
    )
  const records = new Map(view.items.map((item) => [item.id, item]))
  return view.items.some(
    (item) =>
      item.kind === 'decision' &&
      !item.stale &&
      item.review?.verdict === verdict &&
      item.derivedFrom?.includes(rule.id) &&
      item.review.references.some((ref) => ref.id === rule.id) &&
      item.review.references.every((ref) => {
        const cited = records.get(ref.id)
        return cited !== undefined && !cited.stale && cited.digest === ref.digest
      }),
  )
}

/** Any refutation, or rival rule values next to a confirmation, leaves no current rule. */
function stateOf(
  rules: KnowledgeRecord[],
  refuted: string[],
  confirmed: KnowledgeRecord[],
): RuleStatus['state'] {
  const values = new Set(rules.map((item) => item.claim?.value))
  if (refuted.length || (confirmed.length && values.size > 1)) return 'disputed'
  if (confirmed.length) return 'confirmed'
  return rules.length ? 'observed' : 'absent'
}

/**
 * Separate confirmed, disputed and unreviewed rules from ticket proposals for one claim key.
 * Stale rules and the key's conflicts are returned explicitly, never folded into the state.
 */
export function ruleStatus(view: KnowledgeView, key: string): RuleStatus {
  const claims = view.items.filter((item) => item.claim?.key === key)
  const fresh = claims.filter((item) => !item.stale)
  const rules = fresh.filter((item) => item.kind === 'rule')
  const proposals = fresh.filter((item) => item.kind === 'ticket').map((item) => item.id)
  const refuted = rules.filter((item) => reviewedAs(view, item, 'refuted')).map((item) => item.id)
  const confirmed = rules.filter((item) => reviewedAs(view, item, 'confirmed'))
  const ruled = stateOf(rules, refuted, confirmed)
  const state = ruled === 'absent' && proposals.length ? 'proposed' : ruled
  const current = state === 'confirmed' ? confirmed[0] : undefined
  return {
    key,
    state,
    ...(current && { current: { id: current.id, source: current.source } }),
    rules: rules.map((item) => item.id),
    refuted,
    stale: claims.filter((item) => item.stale && item.kind === 'rule').map((item) => item.id),
    proposals,
    conflicts: view.conflicts.filter((conflict) => conflict.key === key),
    gaps: view.gaps,
  }
}
