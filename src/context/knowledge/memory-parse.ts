import { requireThat as check } from '../../core/shared/assertions.js'
import {
  type CheckSubject,
  type ComponentVersion,
  type MemoryCheck,
  type MemoryClaim,
  memoryClasses,
  type MemoryFact,
  type MemoryLedger,
  type MemoryQuarantine,
  type MemoryRetirement,
  type MemorySource,
  type ProductRef,
  sourceKinds,
  type SyntheticRecipe,
} from './memory-types.js'
import { day, identifier, object, text, versionLabel } from './validation.js'

/** Stack frames, log levels, clock times (HH:MM:SS) and ISO date-times mark raw log lines. */
const rawLog =
  /^\s*at\s|\b(TRACE|DEBUG|INFO|WARN|ERROR|FATAL)\b[\]:]|\b\d{1,2}:\d{2}:\d{2}\b|\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/
const digestPattern = /^[a-f0-9]{64}$/

function id(value: unknown, label: string): string {
  check(identifier(value), `Invalid memory ${label}`)
  return value
}

/**
 * A delivery uses the Knowledge version label format (for example `2026.12 RC`), so a check
 * derived from a Knowledge view binds to the same delivery the fact names.
 */
function delivery(value: unknown): string {
  check(typeof value === 'string' && value.length > 0, 'Invalid memory delivery')
  return versionLabel(value)
}

function oneOf<T extends string>(value: unknown, options: readonly T[], label: string): T {
  const found = options.find((option) => option === value)
  check(found, `Invalid memory ${label}`)
  return found
}

function list<T>(value: unknown, parse: (entry: unknown) => T, limit = 1000): T[] {
  check(Array.isArray(value) && value.length <= limit, 'Expected a bounded memory list')
  return Array.from(value, parse)
}

/**
 * Accept a short, single-line summary only. Raw logs, stack frames and timestamps stay out of
 * the common memory; keep them as evidence files and cite their digest instead.
 */
export function statement(value: unknown): string {
  const summary = text(value, 500).trim()
  check(!/[\r\n]/.test(summary) && !rawLog.test(summary), 'Raw logs cannot enter memory')
  return summary
}

/** Require a lowercase SHA-256 evidence digest. */
function evidenceDigest(value: unknown): string {
  check(typeof value === 'string' && digestPattern.test(value), 'Invalid memory evidence digest')
  return value
}

/** Parse the organization, scope and product triple. */
function parseProduct(value: unknown): ProductRef {
  const raw = object(value, ['organization', 'scope', 'product'])
  return {
    organization: id(raw.organization, 'organization'),
    scope: id(raw.scope, 'scope'),
    product: id(raw.product, 'product'),
  }
}

/** Parse a component pinned to a version. */
export function parseComponent(value: unknown): ComponentVersion {
  const raw = object(value, ['id', 'version'])
  return { id: id(raw.id, 'component'), version: versionLabel(raw.version) }
}

function parseSource(value: unknown): MemorySource {
  const raw = object(value, ['id', 'kind', 'revision'])
  return {
    id: id(raw.id, 'source'),
    kind: oneOf(raw.kind, sourceKinds, 'source kind'),
    revision: versionLabel(raw.revision),
  }
}

function parseRecipe(value: unknown): SyntheticRecipe {
  const raw = object(value, ['generator', 'seed', 'fields', 'provenance'])
  check(Number.isSafeInteger(raw.seed), 'Invalid synthetic seed')
  return {
    generator: id(raw.generator, 'generator'),
    seed: Number(raw.seed),
    fields: list(raw.fields, (field) => id(field, 'field'), 100),
    provenance: statement(raw.provenance),
  }
}

function parseClaim(value: unknown): MemoryClaim {
  const raw = object(value, ['key', 'value'])
  return { key: id(raw.key, 'claim'), value: text(raw.value, 200).trim() }
}

function optional<T>(value: unknown, parse: (entry: unknown) => T) {
  return value === undefined ? undefined : parse(value)
}

/** Parse what a check verified. At least one component version must be named. */
function parseSubject(value: unknown): CheckSubject {
  const raw = object(value, ['product', 'delivery', 'components', 'claim'])
  const components = list(raw.components, parseComponent, 100)
  check(components.length > 0, 'A memory check must name the verified components')
  return {
    product: parseProduct(raw.product),
    delivery: delivery(raw.delivery),
    components,
    claim: parseClaim(raw.claim),
  }
}

/** Parse an independent verification. A missing subject is kept absent and confirms nothing. */
export function parseCheck(value: unknown): MemoryCheck {
  const raw = object(value, ['source', 'checkedOn', 'evidence', 'subject'])
  const subject = optional(raw.subject, parseSubject)
  return {
    source: parseSource(raw.source),
    checkedOn: day(raw.checkedOn),
    evidence: evidenceDigest(raw.evidence),
    ...(subject && { subject }),
  }
}

const factFields = [
  ...['id', 'class', 'product', 'component', 'dependsOn', 'delivery', 'source', 'revision'],
  ...['statement', 'claim', 'recordedOn', 'validFrom', 'validTo', 'evidence'],
  ...['recipe', 'confirmation'],
]

/** Decode incoming and persisted facts through the same closed contract. */
export function parseFact(value: unknown): MemoryFact {
  const raw = object(value, factFields)
  check(
    typeof raw.revision === 'number' && Number.isSafeInteger(raw.revision) && raw.revision > 0,
    'Invalid memory revision',
  )
  const fact: MemoryFact = {
    id: id(raw.id, 'fact'),
    class: oneOf(raw.class, memoryClasses, 'class'),
    product: parseProduct(raw.product),
    component: parseComponent(raw.component),
    delivery: delivery(raw.delivery),
    source: parseSource(raw.source),
    revision: raw.revision,
    statement: statement(raw.statement),
    recordedOn: day(raw.recordedOn),
    validFrom: day(raw.validFrom),
    validTo: day(raw.validTo),
    evidence: list(raw.evidence, evidenceDigest),
  }
  check(fact.validFrom <= fact.validTo, 'Inverted memory validity')
  const dependsOn = optional(raw.dependsOn, (entry) => list(entry, parseComponent, 100))
  const claim = optional(raw.claim, parseClaim)
  const recipe = optional(raw.recipe, parseRecipe)
  const confirmation = optional(raw.confirmation, parseCheck)
  return {
    ...fact,
    ...(dependsOn && { dependsOn }),
    ...(claim && { claim }),
    ...(recipe && { recipe }),
    ...(confirmation && { confirmation }),
  }
}

function parseRetirement(value: unknown): MemoryRetirement {
  const raw = object(value, ['id', 'on', 'reason', 'contested'])
  check(raw.contested === undefined || raw.contested === true, 'Invalid memory retirement')
  const retirement = { id: id(raw.id, 'fact'), on: day(raw.on), reason: statement(raw.reason) }
  return raw.contested ? { ...retirement, contested: true } : retirement
}

function parseAlias(value: unknown) {
  const raw = object(value, ['from', 'to'])
  return { from: id(raw.from, 'alias'), to: id(raw.to, 'alias') }
}

function parseQuarantine(value: unknown): MemoryQuarantine {
  const raw = object(value, ['id', 'takenOn'])
  return { id: id(raw.id, 'fact'), takenOn: day(raw.takenOn) }
}

/** Decode a whole ledger, rejecting facts that belong to another product. */
export function parseLedger(value: unknown): MemoryLedger {
  const raw = object(value, ['product', 'facts', 'components', 'aliases', 'retired', 'quarantine'])
  const ledger: MemoryLedger = {
    product: parseProduct(raw.product),
    facts: list(raw.facts, parseFact, 100000),
    components: list(raw.components, parseComponent),
    aliases: list(raw.aliases, parseAlias),
    retired: list(raw.retired, parseRetirement, 100000),
    quarantine: list(raw.quarantine ?? [], parseQuarantine, 100000),
  }
  const key = productKey(ledger.product)
  check(
    ledger.facts.every((fact) => productKey(fact.product) === key),
    'Memory fact belongs to another product',
  )
  return ledger
}

/** Stable product key. Two products with the same name differ by organization or scope. */
export function productKey(product: ProductRef): string {
  return `${product.organization}/${product.scope}/${product.product}`
}
