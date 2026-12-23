import { requireThat as check } from '../../../../core/shared/assertions.js'
import { choice, entries, fields, label } from '../../../product-map/validation.js'
import { boundedInteger, instant } from '../workflow/input-fields.js'
import { parseAmount } from './money.js'

const identifierPattern = /^[A-Za-z0-9][A-Za-z0-9._:/@#-]*$/
const tokenNames = ['uncachedInput', 'cacheRead', 'cacheWrite', 'output'] as const

/** Components of a receipt's token usage; `total` is kept apart. */
export const tokenFields = [...tokenNames, 'total'] as const
export type TokenField = (typeof tokenFields)[number]
export type Tokens = Partial<Record<TokenField, number>>
export type Origin = 'measured' | 'reported' | 'estimated'
export type Cost = { units: bigint; currency: string; origin: Origin }

/** Only identifiers are accepted, so prompts and message contents cannot travel in a receipt. */
function identifier(value: unknown) {
  const text = label(value, 200)
  check(identifierPattern.test(text), 'Expected an identifier without spaces')
  return text
}

function optional<T>(value: unknown, parse: (item: unknown) => T): T | undefined {
  return value === undefined || value === null ? undefined : parse(value)
}

function identifiers(value: unknown, limit: number) {
  const list = entries(value, identifier, limit)
  check(new Set(list).size === list.length, 'Expected unique identifiers')
  return [...list].sort()
}

const count = (value: unknown) => boundedInteger(value, 0, Number.MAX_SAFE_INTEGER)

function parseTokens(value: unknown): Tokens {
  const raw = fields(value, tokenFields.join(' '))
  const tokens: Tokens = {}
  for (const name of tokenFields) {
    const parsed = optional(raw[name], count)
    if (parsed !== undefined) tokens[name] = parsed
  }
  const known = tokenNames.flatMap((name) => tokens[name] ?? [])
  const sum = known.reduce((total, item) => total + item, 0)
  check(Number.isSafeInteger(sum), 'Token counts exceed the safe integer range')
  if (known.length === tokenNames.length) {
    check(tokens.total === undefined || tokens.total === sum, 'Token total differs from its parts')
    tokens.total = sum
  }
  check(tokens.total === undefined || tokens.total >= sum, 'Token total is below its known parts')
  return tokens
}

function parseCost(value: unknown): Cost {
  const raw = fields(value, 'amount currency origin')
  const currency = label(raw.currency, 3)
  check(/^[A-Z]{3}$/.test(currency), 'Expected a three letter currency code')
  return {
    units: parseAmount(raw.amount),
    currency,
    origin: choice(raw.origin, ['measured', 'reported', 'estimated']),
  }
}

function parseReceipt(value: unknown) {
  const raw = fields(
    value,
    'id stage agent attempt kind outcome criteria model effort tokens durationMs startedAt cost evidence',
  )
  return {
    id: identifier(raw.id),
    stage: identifier(raw.stage),
    agent: identifier(raw.agent),
    attempt: boundedInteger(raw.attempt, 1, 1_000_000),
    kind: choice(raw.kind, ['work', 'correction', 'retry', 'review']),
    outcome: choice(raw.outcome, ['ok', 'failed', 'cancelled', 'unknown']),
    criteria: optional(raw.criteria, (item) => identifiers(item, 100)) ?? [],
    model: optional(raw.model, identifier),
    effort: optional(raw.effort, identifier),
    tokens: optional(raw.tokens, parseTokens) ?? {},
    durationMs: optional(raw.durationMs, (item) => boundedInteger(item, 0, 1_000_000_000_000)),
    startedAt: optional(raw.startedAt, instant),
    cost: optional(raw.cost, parseCost),
    evidence: identifier(raw.evidence),
  }
}

export type Receipt = ReturnType<typeof parseReceipt>

/** Collapse identical repeats and refuse an ID that describes two different receipts. */
function deduplicate(receipts: Receipt[]) {
  const seen = new Map<string, { receipt: Receipt; content: string }>()
  const repeated = new Set<string>()
  for (const receipt of receipts) {
    const content = JSON.stringify(receipt, (_, item: unknown) =>
      typeof item === 'bigint' ? String(item) : item,
    )
    const earlier = seen.get(receipt.id)
    if (!earlier) seen.set(receipt.id, { receipt, content })
    else {
      check(earlier.content === content, 'Two different receipts share one ID')
      repeated.add(receipt.id)
    }
  }
  return {
    receipts: [...seen.values()].map((item) => item.receipt),
    deduplicated: [...repeated].sort(),
  }
}

function parseExpected(value: unknown) {
  const raw = fields(value, 'stages agents')
  const list = (item: unknown) => identifiers(item, 1000)
  return {
    stages: optional(raw.stages, list) ?? [],
    agents: optional(raw.agents, list) ?? [],
  }
}

function parseProof(value: unknown) {
  const raw = fields(value, 'requirement revision review')
  return {
    requirement: identifier(raw.requirement),
    revision: identifier(raw.revision),
    review: identifier(raw.review),
  }
}

function parseProofs(value: unknown) {
  const proofs = entries(value, parseProof, 10000)
  const identities = new Set(proofs.map((item) => item.requirement + ' ' + item.revision))
  check(identities.size === proofs.length, 'Repeated accepted proof')
  return proofs
}

/** Validate a consumption file. Every list is bounded and every object is closed. */
export function parseConsumption(value: unknown) {
  const raw = fields(value, 'schema expected acceptedProofs receipts')
  check(raw.schema === 1, 'Expected consumption schema 1')
  return {
    schema: 1 as const,
    expected: optional(raw.expected, parseExpected) ?? { stages: [], agents: [] },
    acceptedProofs: optional(raw.acceptedProofs, parseProofs),
    ...deduplicate(entries(raw.receipts, parseReceipt, 5000)),
  }
}

export type Consumption = ReturnType<typeof parseConsumption>
