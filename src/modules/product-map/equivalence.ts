import type { Criterion, Delivery, ProductInput } from '../../contracts/product-map.js'
import { isRecord, requireThat as check } from '../../core/shared/assertions.js'
import {
  authorizedCriterion,
  prepareAuthorizedCriterion,
  readKnowledgeReferences,
} from './connections.js'
import { sameDelivery } from './engine/delivery.js'
import { readMapJson, relativeSource } from './files.js'
import { loadCriterion } from './query.js'
import { catalogFields, entries, fields, label, parseCatalog, parseDelivery } from './validation.js'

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
type Refusal = { status: 'rejected' } | { status: 'unavailable' }

export type RequiredField = { status: 'approved'; field: string } | Refusal

/** `schema` is the link version: only schema 2 covers every field rule of the operation. */
export type RequiredFields = { status: 'approved'; fields: string[]; schema: 1 | 2 } | Refusal

/** A link that passed every check that needs no knowledge. `resolve` is what reads the store. */
interface FieldLookup {
  schema: 1 | 2
  resolve: () => string[] | undefined
}

/** Namespace of the structured claims about response fields: "response-field:GET /orders#id". */
const FIELD_CLAIM = 'response-field:'

const MAX_OPERATIONS = 500

/** Fixed segments only: a template, an encoded character or ".." could name another operation. */
const LITERAL_READ = /^GET (?:\/(?!\.{1,2}(?:\/|$))[A-Za-z0-9._~-]+)+$/

const claimPrefix = (api: string) => `${FIELD_CLAIM}${api}#`

/** Check what both link versions share and return the exact delivery that they name. */
function missionDelivery(raw: Record<string, unknown>, expected: LinkExpectation): Delivery {
  check(raw.blind === false, 'Blind or unspecified missions cannot use product knowledge')
  check(
    raw.missionDigest === expected.missionDigest && raw.originalDigest === expected.originalDigest,
    'Mission identity mismatch',
  )
  const delivery = parseDelivery(raw.delivery)
  check(delivery.product === expected.product, 'Mission product mismatch')
  return delivery
}

/** The map has to cite one of the criteria in the scope file that the link or request names. */
function citedKnowledge(value: unknown, scopeFile: string, criteria: readonly Criterion[]) {
  const config = fields(value, 'scopeFile references')
  check(config.scopeFile === scopeFile, 'Knowledge scope file mismatch')
  const ids = new Set(criteria.map(({ id }) => id))
  check(
    Array.isArray(config.references) &&
      config.references.some(
        (ref: unknown) =>
          isRecord(ref) && typeof ref.criterion === 'string' && ids.has(ref.criterion),
      ),
    'Criterion without a knowledge reference',
  )
  return config
}

/** Every refusal of schema 1 that needs no knowledge. Sessions and inventory are never opened. */
async function prepareSingle(root: string, value: unknown, expected: LinkExpectation) {
  const link = fields(value, 'schema blind missionDigest originalDigest delivery map request api')
  check(link.schema === 1, 'Expected equivalence link schema 1')
  const delivery = missionDelivery(link, expected)
  check(link.api === expected.api, 'Measured operation mismatch')
  const mapFile = relativeSource(link.map)
  const requestFile = relativeSource(link.request)
  const { raw, catalog, request } = await loadCriterion(root, mapFile, requestFile, new Map())
  check(sameDelivery(catalog.delivery, delivery), 'Link delivery mismatch')
  const criterion = catalog.criteria.find((row) => row.id === request.criterion)
  check(criterion?.revision === request.revision, 'Criterion revision mismatch')
  check(
    criterion.layer === 'backend' && criterion.operation === expected.api,
    'Criterion belongs to another layer or operation',
  )
  const knowledge = citedKnowledge(raw.knowledge, request.scopeFile, [criterion])
  return { root, catalog, criterion, knowledge, api: expected.api }
}

function literalOperation(value: unknown) {
  const operation = label(value, 520)
  check(LITERAL_READ.test(operation), 'Expected a GET operation with a fixed path')
  return operation
}

/** The grant is the exact list: neither a prefix nor an alias extends it. */
function checkGrantedOperation(value: unknown, api: string) {
  const operations = entries(value, literalOperation, MAX_OPERATIONS)
  check(new Set(operations).size === operations.length, 'Duplicate granted operation')
  check(operations.includes(api), 'Measured operation outside the grant')
}

const operationCriteria = (catalog: ProductInput, api: string) =>
  catalog.criteria.filter((row) => row.layer === 'backend' && row.operation === api)

/** Every refusal of schema 2 that needs no knowledge. Sessions and inventory are never read. */
async function prepareSet(root: string, value: unknown, expected: LinkExpectation) {
  const link = fields(
    value,
    'schema blind missionDigest originalDigest delivery map scopeFile operations',
  )
  check(link.schema === 2, 'Expected equivalence link schema 2')
  const delivery = missionDelivery(link, expected)
  checkGrantedOperation(link.operations, expected.api)
  const mapFile = relativeSource(link.map)
  const scopeFile = relativeSource(link.scopeFile)
  const raw = fields(await readMapJson(root, mapFile), catalogFields)
  const catalog = parseCatalog(raw)
  check(sameDelivery(catalog.delivery, delivery), 'Link delivery mismatch')
  const criteria = operationCriteria(catalog, expected.api)
  const knowledge = citedKnowledge(raw.knowledge, scopeFile, criteria)
  return { root, catalog, criteria, knowledge, api: expected.api }
}

type PreparedSingle = Awaited<ReturnType<typeof prepareSingle>>
type PreparedSet = Awaited<ReturnType<typeof prepareSet>>

/**
 * The grant date governs validity, so an old date would revive an expired approval and miss a
 * later refutation. Only a grant dated today, in UTC like every knowledge date, is current.
 */
const isCurrent = (asOf: string) => asOf === new Date().toISOString().slice(0, 10)

/** Field named by the structured claim of the approved rule, never by its text. */
function approvedField(prepared: PreparedSingle): string | undefined {
  const { root, catalog, criterion, knowledge, api } = prepared
  const { view, references, scope } = readKnowledgeReferences(root, catalog, knowledge)
  const ref = references.get(criterion.id)
  if (!ref || !isCurrent(scope.asOf)) return undefined
  const authorized = authorizedCriterion(view, catalog.delivery, ref, criterion)
  if (authorized?.authority !== 'approved') return undefined
  const rule = view.items.find((item) => item.id === ref.item && item.digest === ref.digest)
  const prefix = claimPrefix(api)
  if (rule?.claim?.value !== 'required' || !rule.claim.key.startsWith(prefix)) return undefined
  return rule.claim.key.slice(prefix.length)
}

type GrantedKnowledge = ReturnType<typeof readKnowledgeReferences>

/**
 * IDs of the field rules that the criteria of the operation cite with a current approval. Throws
 * when a cited rule cannot be read in its exact version, because it could be a field rule, and
 * when a field rule names another operation or lacks approval.
 */
function approvedRules(prepared: PreparedSet, { view, references }: GrantedKnowledge) {
  const { catalog, criteria, api } = prepared
  const records = new Map(view.items.map((item) => [item.id, item]))
  const approved = new Set<string>()
  const approve = prepareAuthorizedCriterion(view, catalog.delivery)
  for (const criterion of criteria) {
    const ref = references.get(criterion.id)
    if (!ref) continue
    const rule = records.get(ref.item)
    check(rule?.digest === ref.digest && !rule.stale, 'Cited rule is not available')
    const { claim } = rule
    if (!claim?.key.startsWith(FIELD_CLAIM)) continue
    check(claim.key.startsWith(claimPrefix(api)), 'Field rule belongs to another operation')
    if (claim.value !== 'required') continue
    const authorized = approve(ref, criterion)
    check(authorized?.authority === 'approved', 'Field rule without a current approval')
    approved.add(rule.id)
  }
  return approved
}

/**
 * Every field that the visible rules require for the operation. One rule without an approved
 * criterion refuses the whole set: a partial answer would look like full coverage.
 */
function requiredFields(prepared: PreparedSet): string[] | undefined {
  const granted = readKnowledgeReferences(prepared.root, prepared.catalog, prepared.knowledge)
  if (!isCurrent(granted.scope.asOf)) return undefined
  // Never claim the set is intact after a known loss. Empty and expired sources add no active rules.
  const incomplete = granted.view.gaps.some(
    ({ reason }) => reason !== 'missing' && reason !== 'outside-validity',
  )
  if (incomplete) return undefined
  const approved = approvedRules(prepared, granted)
  const prefix = claimPrefix(prepared.api)
  const names: string[] = []
  for (const { id, kind, claim } of granted.view.items) {
    if (kind !== 'rule' || claim?.value !== 'required' || !claim.key.startsWith(prefix)) continue
    const name = claim.key.slice(prefix.length)
    if (!name || !approved.has(id)) return undefined
    names.push(name)
  }
  return names.length ? [...new Set(names)].sort() : undefined
}

async function singleLookup(
  root: string,
  value: unknown,
  expected: LinkExpectation,
): Promise<FieldLookup> {
  const prepared = await prepareSingle(root, value, expected)
  const resolve = () => {
    const field = approvedField(prepared)
    return field === undefined ? undefined : [field]
  }
  return { schema: 1, resolve }
}

async function setLookup(
  root: string,
  value: unknown,
  expected: LinkExpectation,
): Promise<FieldLookup> {
  const prepared = await prepareSet(root, value, expected)
  return { schema: 2, resolve: () => requiredFields(prepared) }
}

/** Failures become a fixed status, so neither the map nor the store leaks through a message. */
async function settle(prepare: () => Promise<FieldLookup>): Promise<RequiredFields> {
  let lookup: FieldLookup
  try {
    lookup = await prepare()
  } catch {
    return { status: 'rejected' }
  }
  try {
    const names = lookup.resolve()
    if (!names) return { status: 'unavailable' }
    return { status: 'approved', fields: names, schema: lookup.schema }
  } catch {
    return { status: 'unavailable' }
  }
}

/** Response field that an approved backend criterion requires for one operation. Schema 1 only. */
export async function requiredResponseField(
  root: string,
  file: string,
  expected: LinkExpectation,
): Promise<RequiredField> {
  const result = await settle(async () =>
    singleLookup(root, await readMapJson(root, file), expected),
  )
  if (result.status !== 'approved') return result
  const [field] = result.fields
  return field === undefined ? { status: 'unavailable' } : { status: 'approved', field }
}

/**
 * Response fields that the link requires for the measured operation. Schema 1 yields the field of
 * its criterion. Schema 2 yields all the required fields of the operation, sorted and without
 * repetition, or none when any visible field rule is not approved through the map.
 */
export async function requiredResponseFields(
  root: string,
  file: string,
  expected: LinkExpectation,
): Promise<RequiredFields> {
  return settle(async () => {
    const value = await readMapJson(root, file)
    const lookup = isRecord(value) && value.schema === 2 ? setLookup : singleLookup
    return lookup(root, value, expected)
  })
}
