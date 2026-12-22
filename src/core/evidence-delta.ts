import type { ExperimentResult } from '../contracts/planning.js'
import { isRecord, requireThat } from './shared/assertions.js'

/** One difference. An absent `before` or `after` means that the path did not exist on that side. */
export interface EvidenceChange {
  path: (string | number)[]
  before?: unknown
  after?: unknown
}

/** The differences between the values of two observations of one run. */
export interface EvidenceDelta {
  id: string
  from: number
  to: number
  changes: EvidenceChange[]
}

const MAX_DEPTH = 100
const MAX_CHANGES = 200

type Path = EvidenceChange['path']

function parseSteps(detail: string): [number, number] {
  const match = /^delta:([1-9]\d*):([1-9]\d*)$/.exec(detail)
  const from = Number(match?.[1])
  const to = Number(match?.[2])
  requireThat(
    Number.isSafeInteger(from) && Number.isSafeInteger(to) && from !== to,
    'Expected delta:FROM:TO with two distinct positive step numbers',
  )
  return [from, to]
}

function observedValue(observations: unknown, step: number): unknown {
  const entries: unknown[] = Array.isArray(observations) ? observations : []
  const matches = entries.filter(isRecord).filter((entry) => entry['step'] === step)
  const [match] = matches
  requireThat(match, `Observation not found: ${step}`)
  requireThat(matches.length === 1, `Ambiguous observation: ${step}`)
  requireThat(
    Object.hasOwn(match, 'value') && match['value'] !== undefined,
    `Observation without value: ${step}`,
  )
  return match['value']
}

/** Pairs still to be compared, or undefined when two values already differ in shape. */
function childPairs(left: unknown, right: unknown): [unknown, unknown][] | undefined {
  if (Array.isArray(left) && Array.isArray(right)) {
    if (left.length !== right.length) return undefined
    return left.map((item, index) => [item, right[index]])
  }
  if (!isRecord(left) || !isRecord(right)) return undefined
  const keys = Object.keys(left)
  const others = Object.keys(right)
  if (keys.length !== others.length || keys.some((key, index) => key !== others[index])) {
    return undefined
  }

  return keys.map((key) => [left[key], right[key]])
}

/** Iterative equality, including key order, so that deep JSON cannot overflow the stack. */
function identical(before: unknown, after: unknown): boolean {
  const pending: [unknown, unknown][] = [[before, after]]
  for (let pair = pending.pop(); pair; pair = pending.pop()) {
    const [left, right] = pair
    if (left === right) continue
    const children = childPairs(left, right)
    if (!children) return false
    for (const child of children) pending.push(child)
  }
  return true
}

function keepsKeyOrder(before: object, after: object): boolean {
  const shared = Object.keys(before).filter((key) => Object.hasOwn(after, key))
  // A path alone cannot place an inserted key before a surviving key.
  const others = Object.keys(after)
  return shared.every((key, index) => key === others[index])
}

function collectItems(
  before: unknown[],
  after: unknown[],
  path: Path,
  changes: EvidenceChange[],
): void {
  const length = Math.max(before.length, after.length)
  for (let index = 0; index < length && changes.length <= MAX_CHANGES; index += 1) {
    const next = [...path, index]
    if (index >= before.length) changes.push({ path: next, after: after[index] })
    else if (index >= after.length) changes.push({ path: next, before: before[index] })
    else collect(before[index], after[index], next, changes)
  }
}

function collectMembers(
  before: Record<string, unknown>,
  after: Record<string, unknown>,
  path: Path,
  changes: EvidenceChange[],
): void {
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (changes.length > MAX_CHANGES) return
    const next = [...path, key]
    if (!Object.hasOwn(after, key)) changes.push({ path: next, before: before[key] })
    else if (!Object.hasOwn(before, key)) changes.push({ path: next, after: after[key] })
    else collect(before[key], after[key], next, changes)
  }
}

function collect(before: unknown, after: unknown, path: Path, changes: EvidenceChange[]): void {
  if (path.length < MAX_DEPTH) {
    if (Array.isArray(before) && Array.isArray(after)) {
      collectItems(before, after, path, changes)
      return
    }
    if (isRecord(before) && isRecord(after) && keepsKeyOrder(before, after)) {
      collectMembers(before, after, path, changes)
      return
    }
  }
  if (!identical(before, after)) changes.push({ path, before, after })
}

/**
 * Report the exact JSON differences between two observations selected by `delta:FROM:TO`.
 * Arrays are compared by index. An insertion before a retained key, a reorder, or a difference at the
 * depth limit, replaces that whole value. Too many changes collapse into one root replacement.
 * Throws when the selection is malformed, missing, ambiguous or has no value.
 */
export function evidenceDelta(
  id: string,
  observations: ExperimentResult['observations'],
  detail: string,
): EvidenceDelta {
  const [from, to] = parseSteps(detail)
  const before = observedValue(observations, from)
  const after = observedValue(observations, to)
  const changes: EvidenceChange[] = []
  collect(before, after, [], changes)
  const bounded = changes.length > MAX_CHANGES ? [{ path: [], before, after }] : changes
  return { id, from, to, changes: bounded }
}
