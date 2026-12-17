import { hasErrorCode, requireThat as check } from '../../core/shared/assertions.js'
import { digest } from '../../core/shared/hash.js'
import { type CatalogSource, selectProduct } from './catalog.js'
import { ingestKnowledge, readKnowledge } from './index.js'
import { lineId, manualSources } from './merge.js'
import { readInput, readLocal } from './paths.js'
import type { KnowledgeItem, KnowledgeScope, KnowledgeView } from './types.js'
import { parseItem, parseScope } from './validation.js'

const maxBytes = 4 * 1024 * 1024
const maxItems = 10000

/** Select one product without loading files for other grants or opening the store. */
export function inventory(root: string, grant: KnowledgeScope, catalog: string) {
  const scope = parseScope(grant)
  return selectProduct(scope, readLocal(root, catalog))
}

function location(source: CatalogSource) {
  return source.path + ' · ' + source.component + '@' + source.revision
}

function corresponds(row: KnowledgeItem, source: CatalogSource) {
  const managed = row.id === lineId(row.source, row.line)
  if (source.kind === 'stored') return !managed
  return (
    managed &&
    row.origin === location(source) &&
    row.kind === source.kind &&
    row.validFrom === source.validFrom &&
    row.validTo === source.validTo
  )
}

/** Recheck the catalog before allowing old evidence to guide a new task. */
export function readCollection(root: string, grant: KnowledgeScope, catalog: string) {
  const { selected, scope, excluded } = inventory(root, grant, catalog)
  const sources = new Map(selected.map((source) => [source.id, source]))
  const view = readKnowledge(root, scope)
  for (const item of view.items) {
    const source = sources.get(item.source)
    check(
      source && corresponds(item, source),
      'Catalog differs from saved source. Preview and synchronize again.',
    )
  }
  return { ...view, excluded }
}

function declaration(line: string, kind: CatalogSource['kind']) {
  if (!line.startsWith('@claim ') || (kind !== 'rule' && kind !== 'document')) return undefined
  const match = /^@claim ([^=]+)=(.+)$/.exec(line)
  check(match, 'Invalid claim')
  return { key: match[1], value: match[2] }
}

interface Limits {
  bytes: number
  items: number
}
function collect(root: string, source: CatalogSource, version: string, limits: Limits) {
  const { id, kind, path, validFrom, validTo } = source
  check(path && kind !== 'stored', 'Expected staged source')
  const content = readInput(root, path, Math.min(256 * 1024, limits.bytes))
  limits.bytes -= Buffer.byteLength(content)
  check(!content.includes('\0'), 'Binary input')
  const items: KnowledgeItem[] = []
  for (const [index, raw] of content.split(/\r\n?|\n/).entries()) {
    const text = raw.trim()
    if (!text) continue
    check(--limits.items >= 0, 'Batch too large')
    const line = index + 1
    const item = parseItem({
      id: lineId(id, line),
      origin: location(source),
      source: id,
      kind,
      version,
      line,
      text,
      validFrom,
      validTo,
      claim: declaration(text, kind),
    })
    items.push(item)
  }
  check(items.length, 'Empty source')
  return { items, hash: digest(content) }
}

function blockedSources(view: KnowledgeView) {
  const issues = new Map<string, string>()
  for (const source of manualSources(view.items)) issues.set(source, 'manual-source')
  for (const gap of view.gaps) if (gap.reason === 'revoked') issues.set(gap.source, 'revoked')
  return issues
}

function issueReason(error: unknown) {
  if (hasErrorCode(error, 'ENOENT')) return 'missing'
  if (error instanceof Error && error.message === 'Empty source') return 'empty'
  if (error instanceof Error && error.message === 'Batch too large') return 'item-limit'
  return 'unreadable-invalid-or-over-limit'
}

function stage(root: string, selection: ReturnType<typeof inventory>) {
  const { scope, selected } = selection
  const current = readKnowledge(root, scope)
  const issues: { source: string; reason: string }[] = []
  const inputs: { source: string; hash: string; records: number }[] = []
  const items: KnowledgeItem[] = []
  const limits = { bytes: maxBytes, items: maxItems }
  const blocked = blockedSources(current)
  for (const entry of selected) {
    const source = entry.id
    if (entry.kind === 'stored') continue
    const reason = blocked.get(source)
    if (reason) {
      issues.push({ source, reason })
      continue
    }
    try {
      const file = collect(root, entry, scope.version, limits)
      inputs.push({ source, hash: file.hash, records: file.items.length })
      items.push(...file.items)
    } catch (error) {
      issues.push({ source, reason: issueReason(error) })
    }
  }
  if (Buffer.byteLength(JSON.stringify({ items })) > maxBytes)
    issues.push({ source: '*', reason: 'batch-size' })
  const revision = current.revision
  const ready = issues.length === 0 && items.length > 0
  const token = ready ? digest(JSON.stringify({ selection, revision, inputs, items })) : null
  return { ...selection, revision, issues, inputs, items, token }
}

/** Rebuild exactly the proposed batch before committing. Never import a partial source. */
export function preview(root: string, grant: KnowledgeScope, catalog: string) {
  return stage(root, inventory(root, grant, catalog))
}

/** Bind a write to the inspected files, selected grant and last stored revision. */
export function applyPreview(root: string, grant: KnowledgeScope, catalog: string, token: string) {
  const proposed = preview(root, grant, catalog)
  check(proposed.token && token === proposed.token, 'Incomplete or changed preview. Preview again.')
  const { revision, items, conflicts, gaps } = ingestKnowledge(
    root,
    proposed.scope,
    { items: proposed.items },
    proposed.revision,
  )
  return { revision, records: items.length, conflicts, gaps }
}
