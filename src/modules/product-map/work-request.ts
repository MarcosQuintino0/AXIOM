import type { Delivery } from '../../contracts/product-map.js'
import { requireThat as check } from '../../core/shared/assertions.js'
import { sameDelivery } from './engine/delivery.js'
import type { KnowledgeAuthorityReference } from './evidence/knowledge.js'
import { catalogFields, entries, fields, label, parseDelivery } from './validation.js'
import { type Concept, conceptsOf } from './work-search.js'

const maxText = 500
const maxRows = 30
const defaultRows = 10

/** A closed, non-blind search for existing work about one topic of an exact delivery. */
export interface WorkRequest {
  scopeFile: string
  delivery: Delivery
  topic: Concept[]
  limit: number
  /** Fill the remaining rows with weak matches, labeled for review. */
  expand: boolean
  /** Return the rows as a positional table. */
  brief: boolean
}

function flag(value: unknown) {
  check(value === undefined || typeof value === 'boolean', 'Expected a boolean work option')
  return value === true
}

function rowLimit(value: unknown) {
  if (value === undefined) return defaultRows
  check(
    typeof value === 'number' && Number.isSafeInteger(value) && value >= 1 && value <= maxRows,
    'Expected a work limit from 1 to ' + maxRows,
  )
  return value
}

/** Parse the closed request; blind, unspecified or uninformative requests are rejected. */
export function parseWorkRequest(value: unknown): WorkRequest {
  const raw = fields(value, 'schema blind scopeFile delivery text limit expand brief')
  check(raw.schema === 1, 'Expected work request schema 1')
  check(raw.blind === false, 'Blind or unspecified requests cannot query the product map')
  const topic = conceptsOf(label(raw.text, maxText))
  check(topic.length > 0, 'Describe the topic with at least one informative term')
  return {
    scopeFile: label(raw.scopeFile),
    delivery: parseDelivery(raw.delivery),
    topic,
    limit: rowLimit(raw.limit),
    expand: flag(raw.expand),
    brief: flag(raw.brief),
  }
}

function knowledgeLink(value: unknown): [string, KnowledgeAuthorityReference] {
  const { criterion, item, decision, digest } = fields(value, 'criterion item decision digest')
  return [label(criterion), { item: label(item), decision: label(decision), digest: label(digest) }]
}

/**
 * Bind the map to the requested delivery and knowledge scope before any private store is opened.
 * Returns the declared knowledge reference of each criterion.
 */
export function requestedLinks(map: unknown, request: WorkRequest) {
  const raw = fields(map, catalogFields)
  check(sameDelivery(parseDelivery(raw.delivery), request.delivery), 'Request delivery mismatch')
  check(raw.knowledge !== undefined, 'Knowledge configuration is required to find existing work')
  const config = fields(raw.knowledge, 'scopeFile references')
  check(label(config.scopeFile) === request.scopeFile, 'Knowledge scope file mismatch')
  return new Map(entries(config.references, knowledgeLink))
}
