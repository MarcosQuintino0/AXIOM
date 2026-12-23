import { isRecord } from '../../../contracts/record.js'
import { documentReader } from '../api/references.js'
import { compareText } from './contract-changes.js'

/** One compared document with its bounded local reference reader. */
export interface Side {
  document: Record<string, unknown>
  read: (source: unknown) => unknown
}

/** The two documents being compared. */
export interface Sides {
  left: Side
  right: Side
}

/** Corresponding values, `first` read from the left document and `second` from the right one. */
export interface ValuePair<Value = unknown> {
  first: Value
  second: Value
}

type Mode = 'node' | 'map' | 'set' | 'literal'
type Walk = Sides & { defaults: boolean; budget: number; seen: Set<string> }
/** How the current pair must be read and how deep it is. */
type Step = { mode: Mode; depth: number }

const annotations = new Set([
  'description',
  'summary',
  'title',
  'example',
  'examples',
  'externalDocs',
])
const nameMaps = new Set([
  'properties',
  'patternProperties',
  '$defs',
  'definitions',
  'content',
  'headers',
  'encoding',
])
const unorderedLists = new Set(['enum', 'required', 'type'])
const maxDepth = 400
const maxNodes = 100_000

/** Wrap a parsed document for reference resolution. */
export function sideOf(document: Record<string, unknown>): Side {
  return { document, read: documentReader(document) }
}

/** Serialize a literal with sorted keys. The text is for comparison only and is never reported. */
export function stableText(value: unknown, depth = 0): string {
  if (depth > maxDepth) return '"(depth)"'
  if (Array.isArray(value))
    return '[' + value.map((item: unknown) => stableText(item, depth + 1)).join(',') + ']'
  if (!isRecord(value)) return JSON.stringify(value) ?? 'null'
  const members = Object.keys(value)
    .sort(compareText)
    .map((key) => JSON.stringify(key) + ':' + stableText(value[key], depth + 1))
  return '{' + members.join(',') + '}'
}

/**
 * Follow a local reference. Meaningful siblings are kept beside a `$target` member so that they are
 * never silently dropped. Unresolvable references are returned unchanged.
 */
export function expand(side: Side, value: unknown): unknown {
  if (!isRecord(value) || !Object.hasOwn(value, '$ref')) return value
  const target = side.read({ $ref: value.$ref })
  if (target === undefined) return value
  const siblings = Object.entries(value).filter(([key]) => key !== '$ref' && !annotations.has(key))
  return siblings.length ? { ...Object.fromEntries(siblings), $target: target } : target
}

function hasRef(value: unknown): value is Record<string, unknown> {
  return isRecord(value) && Object.hasOwn(value, '$ref')
}

function childMode(mode: Mode, key: string): Mode {
  if (mode === 'literal') return 'literal'
  if (mode === 'map') return 'node'
  if (nameMaps.has(key)) return 'map'
  if (unorderedLists.has(key)) return 'set'
  return key === 'default' || key === 'const' ? 'literal' : 'node'
}

function keysOf(value: Record<string, unknown>, mode: Mode, walk: Walk): string[] {
  const keys = Object.keys(value).sort(compareText)
  if (mode !== 'node') return keys
  return keys.filter((key) => !annotations.has(key) && (walk.defaults || key !== 'default'))
}

function sameList({ first, second }: ValuePair<unknown[]>, { mode, depth }: Step, walk: Walk) {
  if (first.length !== second.length) return false
  if (mode === 'set') {
    const sorted = (list: unknown[]) => list.map((item) => stableText(item)).sort(compareText)
    return stableText(sorted(first)) === stableText(sorted(second))
  }
  return first.every((item, index) =>
    sameValue({ first: item, second: second[index] }, { mode, depth: depth + 1 }, walk),
  )
}

function sameRecord(
  { first, second }: ValuePair<Record<string, unknown>>,
  { mode, depth }: Step,
  walk: Walk,
): boolean {
  const names = keysOf(first, mode, walk)
  const others = keysOf(second, mode, walk)
  if (names.length !== others.length) return false
  return names.every(
    (key, index) =>
      key === others[index] &&
      sameValue(
        { first: first[key], second: second[key] },
        { mode: childMode(mode, key), depth: depth + 1 },
        walk,
      ),
  )
}

function sameReferenced({ first, second }: ValuePair, depth: number, walk: Walk): boolean {
  const left = expand(walk.left, first)
  const right = expand(walk.right, second)
  // Neither side could be followed: the reference text is all there is to compare.
  if (left === first && right === second) {
    return (
      isRecord(first) &&
      isRecord(second) &&
      sameRecord({ first, second }, { mode: 'node', depth }, walk)
    )
  }
  if (hasRef(first) && hasRef(second)) {
    const pair = stableText([first, second])
    if (walk.seen.has(pair)) return true
    walk.seen.add(pair)
  }
  return sameValue({ first: left, second: right }, { mode: 'node', depth: depth + 1 }, walk)
}

function sameValue(values: ValuePair, step: Step, walk: Walk): boolean {
  const { first, second } = values
  const { mode, depth } = step
  walk.budget -= 1
  if (walk.budget < 0 || depth > maxDepth) return false
  if (mode === 'node' && (hasRef(first) || hasRef(second)))
    return sameReferenced(values, depth, walk)
  if (Array.isArray(first) || Array.isArray(second)) {
    if (!Array.isArray(first) || !Array.isArray(second)) return false
    return sameList({ first, second }, step, walk)
  }
  if (!isRecord(first) || !isRecord(second)) return first === second
  return sameRecord({ first, second }, step, walk)
}

/**
 * Structural equality that follows local references, ignores annotations and ignores the order of
 * keys, `required`, `enum` and type lists. Exceeding a bound counts as a difference.
 */
export function equivalent({ left, right }: Sides, values: ValuePair, defaults = true): boolean {
  const walk: Walk = { left, right, defaults, budget: maxNodes, seen: new Set() }
  return sameValue(values, { mode: 'node', depth: 0 }, walk)
}
