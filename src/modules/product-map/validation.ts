import { redact } from '../../context/safety.js'
import type {
  Binding,
  Criterion,
  Delivery,
  Observation,
  ProductInput,
} from '../../contracts/product-map.js'
import { isRecord, requireThat as check } from '../../core/shared/assertions.js'

type RecordData = Record<string, unknown>

/** Restrict untrusted manifests to a closed vocabulary, including nested entries. */
export function fields(value: unknown, names: string) {
  check(isRecord(value), 'Expected a JSON object')
  const allowed = new Set(names.split(' '))
  check(
    Object.keys(value).every((key) => allowed.has(key)),
    'Unexpected field in product map input',
  )
  return value
}

/** Preserve exact identifiers. Whitespace normalization must not join unrelated records. */
export function label(value: unknown, max = 180) {
  check(
    typeof value === 'string' && value.length > 0 && value.trim() === value && value.length <= max,
    'Expected a bounded nonempty product map field',
  )
  check(redact(value) === value && !/[\r\n\t]/.test(value), 'Use a safe single-line label')
  return value
}

/** Parse a closed list while retaining its literal type. */
export function choice<const T extends string>(value: unknown, allowed: readonly T[]) {
  const selected = allowed.find((item) => item === value)
  check(selected !== undefined, 'Expected one of ' + allowed.join(', '))
  return selected
}

/** Bound every collection before processing its entries. */
export function entries<T>(value: unknown, parse: (item: unknown) => T, limit = 50000): T[] {
  check(Array.isArray(value) && value.length <= limit, 'Expected a bounded array')
  return value.map((item: unknown, index) => {
    try {
      return parse(item)
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'Invalid input'
      throw new Error('Entry ' + (index + 1) + ' (' + parse.name + '): ' + reason, { cause: error })
    }
  })
}

/** Never accept a duplicate identity, even if the labels happen to agree. */
export function unique(rows: readonly { id: string }[], kind: string) {
  const ids = new Set(rows.map((row) => row.id))
  check(ids.size === rows.length, 'Duplicate ' + kind + ' ID')
  return ids
}

function components(value: unknown) {
  check(isRecord(value), 'Expected component revisions')
  const revisions = Object.entries(value).sort(([left], [right]) => (left < right ? -1 : 1))
  check(revisions.length > 0 && revisions.length <= 500, 'Expected 1 to 500 component revisions')
  return Object.fromEntries(revisions.map(([id, revision]) => [label(id), label(revision)]))
}

/** Rebuild the immutable delivery identity in canonical field order. */
export function parseDelivery(value: unknown): Delivery {
  const raw = fields(value, 'organization product version environment profile components')
  check(
    typeof raw.organization === 'string' && raw.organization.trim().length > 0,
    'Specify the delivery organization before accessing product data',
  )
  return {
    organization: label(raw.organization),
    product: label(raw.product),
    version: label(raw.version),
    environment: label(raw.environment),
    profile: label(raw.profile),
    components: components(raw.components),
  }
}

const modes = ['automated', 'manual'] as const
function reviewer(raw: RecordData) {
  return raw.reviewer === undefined ? {} : { reviewer: label(raw.reviewer) }
}
export const draftExpectation = 'Definir o efeito observável e a fonte independente.'

function parseCriterion(value: unknown): Criterion {
  const raw = fields(
    value,
    'id revision layer module area operation expected source authority reviewer mode risk',
  )
  check(
    raw.authority !== 'approved' || (raw.expected !== draftExpectation && raw.revision !== 'draft'),
    'Replace the draft with a reviewed criterion and revision',
  )
  return {
    id: label(raw.id),
    revision: label(raw.revision),
    layer: choice(raw.layer, ['frontend', 'backend']),
    module: label(raw.module),
    area: label(raw.area),
    ...(raw.operation !== undefined && { operation: label(raw.operation, 520) }),
    expected: label(raw.expected, 1000),
    source: label(raw.source, 500),
    authority: choice(raw.authority, ['approved', 'candidate', 'conflict', 'stale']),
    ...reviewer(raw),
    mode: choice(raw.mode, modes),
    risk: choice(raw.risk, ['low', 'medium', 'high']),
  }
}

/** Session steps are numbered from one in the sealed plan. */
export function assertionStep(value: unknown) {
  check(
    typeof value === 'number' && Number.isSafeInteger(value) && value >= 1,
    'Invalid assertion step',
  )
  return value
}

function parseBinding(value: unknown): Binding {
  const raw = fields(
    value,
    'id criterion revision test kind status reviewer assertion testRevision sessionStep',
  )
  return {
    id: label(raw.id),
    ...(raw.sessionStep !== undefined && { sessionStep: assertionStep(raw.sessionStep) }),
    criterion: label(raw.criterion),
    revision: label(raw.revision),
    test: label(raw.test, 500),
    kind: choice(raw.kind, modes),
    status: choice(raw.status, ['declared', 'reviewed', 'rejected']),
    ...reviewer(raw),
    ...(raw.assertion !== undefined && { assertion: label(raw.assertion, 1000) }),
    testRevision: label(raw.testRevision),
  }
}

/** Bound the serialized attempt tuple consistently in the map, import and release plan. */
export function runLabel(value: unknown) {
  return label(value, 3072)
}

/** Accept only explicit assertion outcomes from normalized external reports. */
function parseObservation(value: unknown): Observation {
  const raw = fields(value, 'binding run testRevision delivery checked outcome')
  check(typeof raw.checked === 'boolean', 'Expected explicit checked flag')
  return {
    binding: label(raw.binding),
    run: runLabel(raw.run),
    testRevision: label(raw.testRevision),
    delivery: parseDelivery(raw.delivery),
    checked: raw.checked,
    outcome: choice(raw.outcome, ['passed', 'failed', 'inconclusive']),
  }
}

/** Validate the complete cross-source graph before computing any coverage totals. */
export function validateLinks(input: ProductInput): ProductInput {
  const criteria = unique(input.criteria, 'criterion')
  const bindings = unique(input.bindings, 'binding')
  for (const binding of input.bindings) check(criteria.has(binding.criterion), 'Unknown criterion')
  const results = new Map<string, Observation>()
  for (const result of input.observations) {
    check(bindings.has(result.binding), 'Unknown binding')
    const context = result.delivery
    check(context.product === input.delivery.product, 'Observation belongs to a different product')
    check(
      context.organization === input.delivery.organization,
      'Observation belongs to a different organization',
    )
    const key = JSON.stringify([result.binding, result.run, result.testRevision, result.delivery])
    const prior = results.get(key)
    check(
      !prior || JSON.stringify(prior) === JSON.stringify(result),
      'Conflicting observation for the same run',
    )
    results.set(key, result)
  }
  return { ...input, observations: [...results.values()] }
}

/** Closed top-level vocabulary of a reviewed map, including import instructions. */
export const catalogFields =
  'schema delivery criteria bindings observations knowledge sessions inventory'

/** Parse a reviewed catalog, with optional import instructions handled by the caller. */
export function parseCatalog(raw: RecordData): ProductInput {
  check(raw.schema === 1, 'Expected product map schema 1')
  return validateLinks({
    schema: 1,
    delivery: parseDelivery(raw.delivery),
    criteria: entries(raw.criteria, parseCriterion),
    bindings: entries(raw.bindings, parseBinding),
    observations: entries(raw.observations, parseObservation),
  })
}
