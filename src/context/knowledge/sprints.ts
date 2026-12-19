import { requireThat as check } from '../../core/shared/assertions.js'
import { amendKnowledge } from './index.js'
import { fingerprint } from './merge.js'
import { logEntry, plain, type TicketSyncLog } from './tickets.js'
import type { KnowledgeItem, KnowledgeScope, KnowledgeView } from './types.js'
import { day, identifier, object, parseScope, text, versionLabel } from './validation.js'

/** One item of the Zoho Sprints `items` response, plus an optional proposed requirement. */
interface SprintItem {
  itemId: string
  itemName: string
  description?: string
  requirement?: { key: string; value: string }
}

/** A synthetic, sanitized sprint export identified independently of the caller's grant. */
interface SprintExport {
  id: string
  revision: number
  day: string
  available: boolean
  items: SprintItem[]
}

/** Every import names the export revision it read; unavailability names none. */
export interface SprintSyncLog extends TicketSyncLog {
  export?: { id: string; revision: number; day: string }
}

const prefix = 'sprints:'
const itemIdPattern = /^\d{1,32}$/u
const exportIdPattern = /^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/u
const maxRevision = 1_000_000_000

/** Stable ID per export, item and export revision. It never reuses the Desk `zoho:` namespace. */
export function sprintItemId(exportId: string, itemId: string, revision: number) {
  return `${prefix}${exportId}:${itemId}:r${revision}`
}

function requirement(value: unknown) {
  if (value === undefined) return {}
  const raw = object(value, ['key', 'value'])
  return { requirement: { key: text(raw.key, 240).trim(), value: text(raw.value, 1000).trim() } }
}

function parseItem(value: unknown): SprintItem {
  const raw = object(value, ['itemId', 'itemName', 'description', 'requirement'])
  const { itemId, description } = raw
  check(typeof itemId === 'string' && itemIdPattern.test(itemId), 'Invalid sprint item ID')
  return {
    itemId,
    itemName: text(raw.itemName, 500).trim(),
    ...(description !== undefined && { description: text(description, 16000).trim() }),
    ...requirement(raw.requirement),
  }
}

/** A non-success Zoho status is an unavailable read, never an empty sprint. */
function parseResponse(value: unknown) {
  const raw = object(value, ['status', 'items', 'code', 'message'])
  if (raw.status !== 'success') {
    check(typeof raw.status === 'string' && raw.items === undefined, 'Invalid sprint response')
    return { available: false, items: [] }
  }
  check(Array.isArray(raw.items) && raw.items.length <= 10000, 'Expected a bounded sprint list')
  return { available: true, items: Array.from(raw.items, parseItem) }
}

function parseSprintExport(scope: KnowledgeScope, value: unknown): SprintExport {
  const raw = object(value, [
    'system',
    'organization',
    'product',
    'version',
    'day',
    'id',
    'revision',
    'response',
  ])
  check(raw.system === 'zoho-sprints-export', 'Unsupported sprint export')
  check(
    raw.organization === scope.organization &&
      raw.product === scope.product &&
      versionLabel(raw.version) === scope.version,
    'Sprint export belongs to another product or version',
  )
  const exportedOn = day(raw.day)
  check(exportedOn <= scope.asOf, 'Sprint export is newer than the mission date')
  const { id, revision } = raw
  check(identifier(id) && exportIdPattern.test(id), 'Invalid sprint export ID')
  check(
    typeof revision === 'number' &&
      Number.isSafeInteger(revision) &&
      revision >= 1 &&
      revision <= maxRevision,
    'Invalid sprint export revision',
  )
  return { id, revision, day: exportedOn, ...parseResponse(raw.response) }
}

/** Items are proposals (`ticket`), valid from the export day, never rules or decisions. */
function toItem(source: string, version: string, exported: SprintExport, entry: SprintItem) {
  const { itemId, itemName, description, requirement: claim } = entry
  const item: KnowledgeItem = {
    id: sprintItemId(exported.id, itemId, exported.revision),
    source,
    kind: 'ticket',
    origin: `zoho-sprints#${exported.id}@r${exported.revision}/item/${itemId}`,
    line: exported.revision,
    version,
    text: description ? `${itemName}\n\n${description}` : itemName,
    validFrom: exported.day,
    ...(claim && { claim }),
  }
  return item
}

/** The sprint source holds only adapter output, never curated or Desk knowledge. */
function priorSprints(view: KnowledgeView, source: string) {
  const items = view.items.filter((item) => item.source === source).map(plain)
  check(
    items.every((item) => item.kind === 'ticket' && item.id.startsWith(prefix)),
    'Sprint source contains knowledge from another adapter',
  )
  return items
}

function checkRevision(
  prior: KnowledgeItem[],
  incoming: KnowledgeItem[],
  batch: SprintExport,
  unavailable: boolean,
) {
  check(incoming.length > 0, 'Cannot import an empty sprint revision')
  check(
    prior.every((item) => item.id.startsWith(prefix + batch.id + ':')),
    'Use a separate source per sprint export',
  )
  const latest = prior.reduce((n, item) => Math.max(n, item.line), 0)
  check(
    batch.revision >= latest && prior.every((item) => (item.validFrom ?? '') <= batch.day),
    'Sprint revision out of order',
  )
  if (batch.revision !== latest) return
  check(!unavailable, 'A newer sprint revision is required after unavailability')
  const ids = new Set(incoming.map((item) => item.id))
  const previous = prior.filter((item) => item.line === latest)
  check(
    previous.length === ids.size && previous.every((item) => ids.has(item.id)),
    'Sprint revision membership changed',
  )
}

function accumulate(prior: KnowledgeItem[], incoming: KnowledgeItem[]) {
  const merged = new Map(prior.map((item) => [item.id, item]))
  for (const item of incoming) {
    const known = merged.get(item.id)
    check(
      !known || fingerprint(known) === fingerprint(item),
      'Sprint item changed without a new export revision',
    )
    merged.set(item.id, item)
  }
  return merged
}

function requireSource(grant: KnowledgeScope, source: string) {
  check(identifier(source) && grant.sources.includes(source), 'Sprint source is not authorized')
}

/** A failed or non-success read marks the source unavailable and keeps every stored revision. */
function markUnavailable(root: string, grant: KnowledgeScope, source: string) {
  const { before, view } = amendKnowledge(root, grant, (stored) => {
    priorSprints(stored, source)
    return { items: [], unavailable: [source] }
  })
  const log: SprintSyncLog = {
    ...logEntry(source, before, view, { received: 0, added: [] }),
    status: 'unavailable',
  }
  return { view, log }
}

/**
 * Import one sprint export as ticket proposals. Replaying a revision is idempotent, a new
 * revision adds history, and claims stay proposals or conflicts until a reviewed decision.
 * `payload === undefined` records an unavailable read without removing earlier revisions.
 */
export function importSprints(
  root: string,
  scope: KnowledgeScope,
  source: string,
  payload: unknown,
): { view: KnowledgeView; log: SprintSyncLog } {
  const grant = parseScope(scope)
  requireSource(grant, source)
  if (payload === undefined) return markUnavailable(root, grant, source)
  const exported = parseSprintExport(grant, payload)
  if (!exported.available) return markUnavailable(root, grant, source)
  const incoming = exported.items.map((entry) => toItem(source, grant.version, exported, entry))
  let added: string[] = []
  const { before, view } = amendKnowledge(root, grant, (stored) => {
    const prior = priorSprints(stored, source)
    checkRevision(
      prior,
      incoming,
      exported,
      stored.gaps.some((gap) => gap.source === source && gap.reason === 'unavailable'),
    )
    const known = new Set(prior.map((item) => item.id))
    added = [...new Set(incoming.map((item) => item.id))].filter((id) => !known.has(id))
    return { items: [...accumulate(prior, incoming).values()] }
  })
  const { id, revision } = exported
  const log: SprintSyncLog = {
    ...logEntry(source, before, view, { received: incoming.length, added }),
    export: { id, revision, day: exported.day },
  }
  return { view, log }
}
