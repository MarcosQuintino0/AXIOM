/**
 * Check a context receipt, as declared by the sender, against what the receiver actually saw.
 * The receipt names the revision, index, configuration and authorization of the context and
 * lists at most three excerpts by opaque id, SHA-256 of their bytes and byte length, in the
 * order they must appear. Received content is hashed here, never trusted from the receiver.
 * Like `auditEvents`, a block reports the first failure and is never attributed to the QA.
 */
import { createHash } from 'node:crypto'

import { isRecord } from '../../../src/contracts/record.js'

const maxItems = 3
/** Total bytes of all excerpts in one delivery. */
const maxBytes = 2400
const identity = ['revision', 'index', 'configuration', 'authorization'] as const

type Identity = Record<(typeof identity)[number], string>

/** One excerpt, declared by the sender or measured from the bytes the receiver saw. */
interface Excerpt {
  id: string
  sha256: string
  bytes: number
}

/** Identity of the context plus its excerpts in delivery order. */
type Context = Identity & { items: Excerpt[] }

type DeliveryCode =
  | 'missing-receipt'
  | 'invalid-receipt'
  | 'invalid-received'
  | 'limit-exceeded'
  | 'duplicate-id'
  | 'duplicate-content'
  | 'identity-mismatch'
  | 'duplicate-on-resume'
  | 'missing-item'
  | 'unexpected-item'
  | 'order-mismatch'
  | 'content-mismatch'

/** First blocking problem. `id` is the excerpt involved, or `null` at context level. */
interface DeliveryFailure {
  code: DeliveryCode
  id: string | null
  field: string | null
}

type DeliveryResult =
  | { status: 'verified'; qaFault: false; items: number; bytes: number }
  | { status: 'blocked'; qaFault: false; failure: DeliveryFailure }

const opaquePattern = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,79}$/
const digestPattern = /^[0-9a-f]{64}$/

function opaque(value: unknown): value is string {
  return typeof value === 'string' && opaquePattern.test(value)
}

function fail(code: DeliveryCode, id: string | null = null, field: string | null = null) {
  return { code, id, field }
}

function isFailure(value: object): value is DeliveryFailure {
  return 'code' in value
}

function hasKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  return Object.keys(value).sort().join() === [...keys].sort().join()
}

/** Closed header shared by receipt and received view; `undefined` when it does not conform. */
function readHeader(raw: unknown): (Identity & { items: unknown[] }) | undefined {
  if (!isRecord(raw) || !hasKeys(raw, [...identity, 'items'])) return undefined
  const { revision, index, configuration, authorization, items } = raw
  if (!opaque(revision) || !opaque(index) || !opaque(configuration) || !opaque(authorization))
    return undefined
  if (!Array.isArray(items)) return undefined
  return { revision, index, configuration, authorization, items: Array.from<unknown>(items) }
}

function readDeclared(raw: unknown): Excerpt | undefined {
  if (!isRecord(raw) || !hasKeys(raw, ['id', 'sha256', 'bytes'])) return undefined
  const { id, sha256, bytes } = raw
  if (!opaque(id) || typeof sha256 !== 'string' || !digestPattern.test(sha256)) return undefined
  if (typeof bytes !== 'number' || !Number.isSafeInteger(bytes) || bytes < 0) return undefined
  return { id, sha256, bytes }
}

/** Hash the exact bytes the receiver saw; strings are taken as UTF-8. */
function digest(content: unknown): Omit<Excerpt, 'id'> | undefined {
  if (typeof content !== 'string' && !(content instanceof Uint8Array)) return undefined
  const bytes = typeof content === 'string' ? new TextEncoder().encode(content) : content
  return { sha256: createHash('sha256').update(bytes).digest('hex'), bytes: bytes.byteLength }
}

function readSeen(raw: unknown): Excerpt | undefined {
  if (!isRecord(raw) || !hasKeys(raw, ['id', 'content'])) return undefined
  const { id, content } = raw
  const measured = digest(content)
  return opaque(id) && measured ? { id, ...measured } : undefined
}

function readContext(
  raw: unknown,
  readItem: (item: unknown) => Excerpt | undefined,
  code: 'invalid-receipt' | 'invalid-received',
  field: string,
): Context | DeliveryFailure {
  const header = readHeader(raw)
  if (!header) return fail(code, null, field)
  const items: Excerpt[] = []
  for (const item of header.items) {
    const parsed = readItem(item)
    if (!parsed) return fail(code, null, `${field}.items`)
    items.push(parsed)
  }
  return { ...header, items }
}

function shapeFailure(items: readonly Excerpt[], field: string): DeliveryFailure | null {
  if (items.length > maxItems) return fail('limit-exceeded', null, `${field}.items`)
  const total = items.reduce((sum, item) => sum + item.bytes, 0)
  if (total > maxBytes) return fail('limit-exceeded', null, `${field}.bytes`)
  const ids = new Set<string>()
  const hashes = new Set<string>()
  for (const item of items) {
    if (ids.has(item.id)) return fail('duplicate-id', item.id, field)
    if (hashes.has(item.sha256)) return fail('duplicate-content', item.id, field)
    hashes.add(item.sha256)
    ids.add(item.id)
  }
  return null
}

/** A resumed attempt must not deliver again an id or the same bytes already delivered. */
function resumeFailure(previous: Context | null, items: readonly Excerpt[], field: string) {
  if (!previous) return null
  const ids = new Set(previous.items.map((item) => item.id))
  const hashes = new Set(previous.items.map((item) => item.sha256))
  const repeated = items.find((item) => ids.has(item.id) || hashes.has(item.sha256))
  return repeated ? fail('duplicate-on-resume', repeated.id, field) : null
}

function itemFailure(receipt: Context, received: Context): DeliveryFailure | null {
  const declared = new Set(receipt.items.map((item) => item.id))
  const extra = received.items.find((item) => !declared.has(item.id))
  if (extra) return fail('unexpected-item', extra.id, 'items')
  for (const [position, expected] of receipt.items.entries()) {
    const at = received.items.findIndex((item) => item.id === expected.id)
    const seen = received.items[at]
    if (!seen) return fail('missing-item', expected.id, 'items')
    if (at !== position) return fail('order-mismatch', expected.id, 'items')
    if (seen.sha256 !== expected.sha256 || seen.bytes !== expected.bytes)
      return fail('content-mismatch', expected.id, 'sha256')
  }
  return null
}

function comparison(receipt: Context, received: Context, previous: Context | null) {
  const mismatch = identity.find((key) => receipt[key] !== received[key])
  if (mismatch) return fail('identity-mismatch', null, mismatch)
  return (
    resumeFailure(previous, receipt.items, 'receipt') ??
    resumeFailure(previous, received.items, 'received') ??
    itemFailure(receipt, received)
  )
}

function readPrevious(raw: unknown): Context | DeliveryFailure | null {
  if (raw === undefined || raw === null) return null
  return readContext(raw, readDeclared, 'invalid-receipt', 'resumedFrom')
}

function blocked(failure: DeliveryFailure): DeliveryResult {
  return { status: 'blocked', qaFault: false, failure }
}

/**
 * Verify that the receiver saw exactly the declared context. `receipt` and `received` are
 * external data and validated here; a missing receipt blocks. `received` lists `{ id, content }`
 * with content as a string (UTF-8) or bytes. `resumedFrom`, when present, is the receipt of the
 * attempt being resumed: none of its ids or bytes may be delivered again.
 */
export function verifyDelivery(
  receipt: unknown,
  received: unknown,
  resumedFrom?: unknown,
): DeliveryResult {
  if (receipt === undefined || receipt === null) return blocked(fail('missing-receipt'))
  const declared = readContext(receipt, readDeclared, 'invalid-receipt', 'receipt')
  if (isFailure(declared)) return blocked(declared)
  const seen = readContext(received, readSeen, 'invalid-received', 'received')
  if (isFailure(seen)) return blocked(seen)
  const previous = readPrevious(resumedFrom)
  if (previous && isFailure(previous)) return blocked(previous)
  const failure =
    (previous && shapeFailure(previous.items, 'resumedFrom')) ??
    shapeFailure(declared.items, 'receipt') ??
    shapeFailure(seen.items, 'received') ??
    comparison(declared, seen, previous)
  if (failure) return blocked(failure)
  const bytes = seen.items.reduce((sum, item) => sum + item.bytes, 0)
  return { status: 'verified', qaFault: false, items: seen.items.length, bytes }
}
