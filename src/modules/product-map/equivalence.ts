import { isRecord, requireThat as check } from '../../core/shared/assertions.js'
import { authorizedCriterion, readKnowledgeReferences } from './connections.js'
import { sameDelivery } from './engine/delivery.js'
import { readMapJson, relativeSource } from './files.js'
import { loadCriterion } from './query.js'
import { fields, parseDelivery } from './validation.js'

/** What the caller computed on its own. The link has to repeat it exactly. */
export interface LinkExpectation {
  missionDigest: string
  originalDigest: string
  /** Exact product ID of the delivery. */
  product: string
  /** Measured operation, such as "GET /orders". */
  api: string
}

/**
 * `rejected`: refused before any knowledge was read. `unavailable`: no current approval, without
 * telling whether the rule is missing, expired, contested or outside the grant.
 */
export type RequiredField =
  { status: 'approved'; field: string } | { status: 'rejected' } | { status: 'unavailable' }

function parseLink(value: unknown) {
  const raw = fields(value, 'schema blind missionDigest originalDigest delivery map request api')
  check(raw.schema === 1, 'Expected equivalence link schema 1')
  check(raw.blind === false, 'Blind or unspecified missions cannot use product knowledge')
  return {
    missionDigest: raw.missionDigest,
    originalDigest: raw.originalDigest,
    delivery: parseDelivery(raw.delivery),
    map: relativeSource(raw.map),
    request: relativeSource(raw.request),
    api: raw.api,
  }
}

/** The map has to cite the criterion in the scope file that the request names. */
function citedKnowledge(value: unknown, scopeFile: string, criterion: string) {
  const config = fields(value, 'scopeFile references')
  check(config.scopeFile === scopeFile, 'Knowledge scope file mismatch')
  check(
    Array.isArray(config.references) &&
      config.references.some((ref: unknown) => isRecord(ref) && ref.criterion === criterion),
    'Criterion without a knowledge reference',
  )
  return config
}

/** Every refusal that needs no knowledge. Sessions and inventory are never opened. */
async function prepare(root: string, file: string, expected: LinkExpectation) {
  const link = parseLink(await readMapJson(root, file))
  check(
    link.missionDigest === expected.missionDigest &&
      link.originalDigest === expected.originalDigest,
    'Mission identity mismatch',
  )
  check(link.delivery.product === expected.product, 'Mission product mismatch')
  check(link.api === expected.api, 'Measured operation mismatch')
  const { raw, catalog, request } = await loadCriterion(root, link.map, link.request, new Map())
  check(sameDelivery(catalog.delivery, link.delivery), 'Link delivery mismatch')
  const criterion = catalog.criteria.find((row) => row.id === request.criterion)
  check(criterion?.revision === request.revision, 'Criterion revision mismatch')
  check(
    criterion.layer === 'backend' && criterion.operation === expected.api,
    'Criterion belongs to another layer or operation',
  )
  const knowledge = citedKnowledge(raw.knowledge, request.scopeFile, criterion.id)
  return { root, catalog, criterion, knowledge, api: expected.api }
}

/**
 * The grant date governs validity, so an old date would revive an expired approval and miss a
 * later refutation. Only a grant dated today, in UTC like every knowledge date, is current.
 */
const isCurrent = (asOf: string) => asOf === new Date().toISOString().slice(0, 10)

/** Field named by the structured claim of the approved rule, never by its text. */
function approvedField({ root, catalog, criterion, knowledge, api }: Prepared): string | undefined {
  const { view, references, scope } = readKnowledgeReferences(root, catalog, knowledge)
  const ref = references.get(criterion.id)
  if (!ref || !isCurrent(scope.asOf)) return undefined
  const authorized = authorizedCriterion(view, catalog.delivery, ref, criterion)
  if (authorized?.authority !== 'approved') return undefined
  const rule = view.items.find((item) => item.id === ref.item && item.digest === ref.digest)
  const prefix = `response-field:${api}#`
  if (rule?.claim?.value !== 'required' || !rule.claim.key.startsWith(prefix)) return undefined
  return rule.claim.key.slice(prefix.length)
}

type Prepared = Awaited<ReturnType<typeof prepare>>

/**
 * Response field that an approved backend criterion requires for one operation. Failures become a
 * fixed status, so neither the map nor the knowledge store leaks through an error message.
 */
export async function requiredResponseField(
  root: string,
  file: string,
  expected: LinkExpectation,
): Promise<RequiredField> {
  let prepared: Prepared
  try {
    prepared = await prepare(root, file, expected)
  } catch {
    return { status: 'rejected' }
  }
  try {
    const field = approvedField(prepared)
    return field === undefined ? { status: 'unavailable' } : { status: 'approved', field }
  } catch {
    return { status: 'unavailable' }
  }
}
