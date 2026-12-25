import { isDeepStrictEqual } from 'node:util'

import { isRecord, requireThat } from '../../src/core/shared/assertions.js'

const maxBytes = 16_000_000
const maxPairs = 256
const maxChars = 6000
const maxText = 2000
const maxHits = 5
const contextKeys = ['organization', 'product', 'version', 'revision', 'asOf', 'hits']

const openRoutes = ['prepared', 'resume']
const guardedRoutes = ['independent-review', 'clarify', 'blocked']
const statuses = ['consulted', 'unavailable', 'not-configured', 'not-requested', 'blocked']
const tasks = ['investigate', 'plan']

interface Call {
  task: string
  text: string
  result: Record<string, unknown>
}
interface Packet {
  route: string
  status: string
  calls: Call[]
}
interface Pair {
  native: Packet
  lab: Packet
}

function hasExactKeys(value: unknown, keys: string[]): value is Record<string, unknown> {
  return isRecord(value) && isDeepStrictEqual(Object.keys(value).sort(), [...keys].sort())
}

function isOneOf(allowed: string[], value: unknown) {
  return typeof value === 'string' && allowed.includes(value)
}

/** Each hit has one citation, in the same order and with the same id. */
function hasMatchingCitations(hits: unknown[], citations: unknown[]) {
  return (
    hits.length === citations.length &&
    hits.every((hit, index) => {
      const citation = citations[index]
      return (
        isRecord(hit) &&
        typeof hit.id === 'string' &&
        hasExactKeys(citation, ['id', 'role']) &&
        citation.id === hit.id &&
        typeof citation.role === 'string'
      )
    })
  )
}

/** Rebuild the context in transport order. This checks consistency, not origin or security. */
function isContext(context: string, hits: unknown[], result: Record<string, unknown>) {
  const labels = [result.organization, result.product, result.version, result.asOf]
  if (!labels.every((v) => typeof v === 'string' && v.trim().length > 0)) return false
  if (!Number.isSafeInteger(result.revision)) return false
  if (hits.length === 0) return context === ''
  try {
    const parsed: unknown = JSON.parse(context)
    if (!hasExactKeys(parsed, contextKeys)) return false
    const { organization, product, version, revision, asOf } = result
    const ordered = { organization, product, version, revision, asOf, hits: parsed.hits }
    return JSON.stringify(ordered) === context && isDeepStrictEqual(parsed.hits, hits)
  } catch {
    return false
  }
}

/** Check the known result fields. Extra fields are allowed here and still take part in equality. */
function isResult(value: unknown, task: unknown) {
  if (!isRecord(value) || !Array.isArray(value.hits) || !Array.isArray(value.citations))
    return false
  const hits = Array.from<unknown>(value.hits)
  return (
    value.task === task &&
    hits.length <= maxHits &&
    hasMatchingCitations(hits, Array.from<unknown>(value.citations)) &&
    typeof value.nextAction === 'string' &&
    value.maxChars === maxChars &&
    typeof value.context === 'string' &&
    value.context.length <= maxChars &&
    value.usedChars === value.context.length &&
    isContext(value.context, hits, value)
  )
}

function isCall(value: unknown): value is Call {
  return (
    hasExactKeys(value, ['task', 'text', 'result']) &&
    isOneOf(tasks, value.task) &&
    typeof value.text === 'string' &&
    value.text.trim().length > 0 &&
    value.text.length <= maxText &&
    isResult(value.result, value.task)
  )
}

/** Only a consulted packet on an open route has calls. Every other state has none. */
function hasValidDelivery(route: unknown, status: unknown, count: number) {
  return status === 'consulted' ? isOneOf(openRoutes, route) && count > 0 : count === 0
}

function isPacket(value: unknown): value is Packet {
  return (
    hasExactKeys(value, ['route', 'status', 'calls']) &&
    isOneOf([...openRoutes, ...guardedRoutes], value.route) &&
    isOneOf(statuses, value.status) &&
    Array.isArray(value.calls) &&
    Array.from<unknown>(value.calls).every(isCall) &&
    hasValidDelivery(value.route, value.status, value.calls.length)
  )
}

function isPair(value: unknown): value is Pair {
  return hasExactKeys(value, ['native', 'lab']) && isPacket(value.native) && isPacket(value.lab)
}

/** Stop at the first chunk over the limit, before the input is joined into one buffer. */
export async function readParity(source: AsyncIterable<unknown> | Iterable<unknown>) {
  const chunks: Uint8Array[] = []
  let size = 0
  for await (const chunk of source) {
    requireThat(chunk instanceof Uint8Array, 'Expected raw parity bytes')
    size += chunk.byteLength
    requireThat(size <= maxBytes, 'Parity input too large')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks, size)
}

/** Decode strictly, because replacement characters could make different inputs look equal. */
export function decodeParity(raw: Uint8Array): unknown {
  requireThat(raw.byteLength <= maxBytes, 'Parity input too large')
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw))
}

function parsePairs(input: unknown): Pair[] {
  requireThat(hasExactKeys(input, ['pairs']) && Array.isArray(input.pairs), 'Invalid parity input')
  // Array.from turns holes into undefined, so a sparse list is refused
  const pairs = Array.from<unknown>(input.pairs)
  requireThat(pairs.length >= 1 && pairs.length <= maxPairs, 'Invalid number of parity pairs')
  requireThat(pairs.every(isPair), 'Invalid parity pair')
  return pairs
}

/** Measure equality only. The counts do not certify security or approve either side. */
export function compareParity(input: unknown) {
  const pairs = parsePairs(input)
  const drift = (pick: (packet: Packet) => unknown) =>
    pairs.filter(({ native, lab }) => !isDeepStrictEqual(pick(native), pick(lab))).length
  return {
    protocol: 'knowledge-parity/1',
    pairs: pairs.length,
    bothConsulted: pairs.filter(
      ({ native, lab }) => native.status === 'consulted' && lab.status === 'consulted',
    ).length,
    equal: pairs.length - drift((packet) => packet),
    drift: {
      route: drift((packet) => packet.route),
      status: drift((packet) => packet.status),
      query: drift((packet) => packet.calls.map(({ task, text }) => ({ task, text }))),
      payload: drift((packet) => packet.calls.map(({ result }) => result)),
    },
  }
}
