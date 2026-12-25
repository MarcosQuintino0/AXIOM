import { createHash } from 'node:crypto'
import { types } from 'node:util'

import { isRecord, requireThat } from '../../src/core/shared/assertions.js'

const protocol = 'knowledge-seal/1'
const maxPairs = 1000
const maxSessions = maxPairs * 2
const hashPattern = /^[0-9a-f]{64}$/
const inputKeys = ['assignments', 'receipts']
const assignmentKeys = ['pair', 'side', 'attempt', 'scenario']
const receiptKeys = ['attempt', 'scenario', 'delivery', 'status']

interface Assignment {
  pair: string
  side: 'control' | 'candidate'
  attempt: string
  scenario: string
}
interface Receipt {
  attempt: string
  scenario: string
  delivery: string
  status: 'completed' | 'failed'
}
interface Seal {
  protocol: typeof protocol
  pairs: number
  sessions: number
  completed: number
  failed: number
  digest: string
}

function isHash(value: unknown): value is string {
  return typeof value === 'string' && hashPattern.test(value)
}

function isSide(value: unknown): value is Assignment['side'] {
  return value === 'control' || value === 'candidate'
}

function isStatus(value: unknown): value is Receipt['status'] {
  return value === 'completed' || value === 'failed'
}

/** Read plain data only. Running a getter could change values or throw private text. */
function readValue(source: object, key: string, message: string): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(source, key)
  requireThat(descriptor?.enumerable === true && 'value' in descriptor, message)
  return descriptor.value
}

/** Copy the exact fields. Reflect.ownKeys also exposes symbols and hidden fields. */
function readFields(value: unknown, keys: string[], message: string) {
  requireThat(!types.isProxy(value) && isRecord(value), message)
  requireThat(Reflect.ownKeys(value).length === keys.length, message)
  const fields: Record<string, unknown> = {}
  for (const key of keys) fields[key] = readValue(value, key, message)
  return fields
}

/** Check the length before visiting items. A hole has no descriptor, so it is refused. */
function readList(value: unknown, message: string): unknown[] {
  requireThat(!types.isProxy(value) && Array.isArray(value), message)
  const length = value.length
  requireThat(length >= 2 && length <= maxSessions, message)
  requireThat(Reflect.ownKeys(value).length === length + 1, message)
  return Array.from({ length }, (_, index) => readValue(value, String(index), message))
}

function parseAssignment(value: unknown): Assignment {
  const message = 'Invalid seal assignment'
  const { pair, side, attempt, scenario } = readFields(value, assignmentKeys, message)
  requireThat(isHash(pair) && isSide(side), message)
  requireThat(isHash(attempt) && isHash(scenario), message)
  return { pair, side, attempt, scenario }
}

function parseReceipt(value: unknown): Receipt {
  const message = 'Invalid seal receipt'
  const { attempt, scenario, delivery, status } = readFields(value, receiptKeys, message)
  requireThat(isHash(attempt) && isHash(scenario), message)
  requireThat(isHash(delivery) && isStatus(status), message)
  return { attempt, scenario, delivery, status }
}

function indexAttempts<T extends { attempt: string }>(items: T[], message: string) {
  const index = new Map(items.map((item) => [item.attempt, item]))
  requireThat(index.size === items.length, message)
  return index
}

/** Each pair has one control and one candidate for the same scenario. */
function countPairs(assignments: Assignment[]) {
  const groups = new Map<string, Assignment[]>()
  for (const assignment of assignments) {
    const group = groups.get(assignment.pair) ?? []
    group.push(assignment)
    groups.set(assignment.pair, group)
  }
  for (const group of groups.values()) {
    const [first, second] = group
    requireThat(group.length === 2 && first && second, 'Incomplete seal pair')
    requireThat(first.side !== second.side, 'Repeated seal side')
    requireThat(first.scenario === second.scenario, 'Mismatched seal pair scenario')
  }
  return groups.size
}

/** Equal sizes and unique attempts leave no room for an extra receipt once all are matched. */
function matchReceipts(assignments: Assignment[], receipts: Receipt[]) {
  requireThat(receipts.length === assignments.length, 'Incomplete seal receipts')
  const index = indexAttempts(receipts, 'Repeated seal receipt')
  return assignments.map(({ attempt, pair, side, scenario }) => {
    const receipt = index.get(attempt)
    requireThat(receipt !== undefined, 'Missing seal receipt')
    requireThat(receipt.scenario === scenario, 'Mismatched seal receipt scenario')
    return [attempt, pair, side, scenario, receipt.delivery, receipt.status].join(' ')
  })
}

/** Lines start with a unique fixed-length attempt, so the default sort orders them by attempt. */
function digestLines(lines: string[]) {
  const ordered = [...lines].sort()
  return createHash('sha256')
    .update([protocol, ...ordered, ''].join('\n'))
    .digest('hex')
}

/**
 * Check that a paired batch is closed: every assigned attempt has exactly one opaque receipt.
 * This does not certify isolation, authorship, independence between families or any gain.
 */
export function checkedBatch(input: unknown) {
  const fields = readFields(input, inputKeys, 'Invalid seal input')
  const assignments = readList(fields.assignments, 'Invalid seal assignments').map(parseAssignment)
  const receipts = readList(fields.receipts, 'Invalid seal receipts').map(parseReceipt)
  indexAttempts(assignments, 'Repeated seal attempt')
  const pairs = countPairs(assignments)
  const lines = matchReceipts(assignments, receipts)
  const completed = receipts.filter(({ status }) => status === 'completed').length
  const seal: Seal = {
    protocol,
    pairs,
    sessions: assignments.length,
    completed,
    failed: receipts.length - completed,
    digest: digestLines(lines),
  }
  return { assignments, receipts, seal }
}

/** Only aggregates may leave the evaluator. */
export function sealBatch(input: unknown): Seal {
  return checkedBatch(input).seal
}
