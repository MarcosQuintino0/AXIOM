import { requireThat } from '../../core/shared/assertions.js'
import type { EffectEvent, EffectSnapshot, EffectState } from './effect-input.js'
import {
  exactRecord,
  isIdentifier,
  isStateValue,
  parseList,
  parseSnapshot,
} from './effect-input.js'

export type { EffectEvent, EffectSnapshot, EffectState } from './effect-input.js'

/**
 * Expected observable transition: `target` moves from `from` to `to` while every `protected`
 * subject keeps its value. `source` names the trusted observer whose snapshots are accepted.
 */
export interface EffectRule {
  source: string
  target: string
  from: string
  to: string
  protected: string[]
}

/**
 * `supported` means the observation proves the rule; `violated` means a consistent observation
 * contradicts it; `unknown` means the evidence cannot decide either way.
 */
export type EffectVerdict = 'supported' | 'violated' | 'unknown'

const RULE_FIELDS = ['source', 'target', 'from', 'to', 'protected'] as const

type StateMap = ReadonlyMap<string, string>

function invalidRule(condition: unknown, field: string): asserts condition {
  requireThat(condition, `Invalid effect rule: ${field}`)
}

function parseProtected(value: unknown, target: string): string[] {
  const keys = parseList(value, (item) => (isIdentifier(item) ? item : undefined))
  invalidRule(keys, 'protected')
  const unique = new Set(keys)
  invalidRule(unique.size === keys.length && !unique.has(target), 'protected')
  return keys
}

/**
 * Validate an untrusted rule and return a detached copy.
 *
 * @throws Error whose message names only the rejected field, never the received value, when the
 * shape is not exact, a text is empty, padded or oversized, `from` equals `to`, or `protected`
 * repeats a key or includes the target.
 */
export function parseEffectRule(value: unknown): EffectRule {
  invalidRule(exactRecord(value, RULE_FIELDS), 'shape')
  const { source, target, from, to } = value
  invalidRule(isIdentifier(source), 'source')
  invalidRule(isIdentifier(target), 'target')
  invalidRule(isStateValue(from), 'from')
  invalidRule(isStateValue(to) && to !== from, 'to')
  return { source, target, from, to, protected: parseProtected(value.protected, target) }
}

/** Index the states of exactly the declared subjects; duplicates, gaps or extras are ambiguous. */
function stateMap(states: EffectState[], subjects: ReadonlySet<string>): StateMap | undefined {
  const map = new Map<string, string>()
  for (const { key, value } of states) {
    if (!subjects.has(key) || map.has(key)) return undefined
    map.set(key, value)
  }
  return map.size === subjects.size ? map : undefined
}

/** Each key's history must chain without gaps and end at the reported state. */
function historyMatches(events: EffectEvent[], states: StateMap): boolean {
  const latest = new Map<string, string>()
  for (const { key, before, after } of events) {
    if (!states.has(key)) return false
    const previous = latest.get(key)
    if (previous !== undefined && previous !== before) return false
    latest.set(key, after)
  }
  return [...latest].every(([key, value]) => states.get(key) === value)
}

function projection(
  snapshot: EffectSnapshot,
  source: string,
  subjects: ReadonlySet<string>,
): StateMap | undefined {
  if (snapshot.source !== source) return undefined
  const states = stateMap(snapshot.states, subjects)
  return states && historyMatches(snapshot.events, states) ? states : undefined
}

function sameEvent(left: EffectEvent, right: EffectEvent | undefined): boolean {
  return (
    right !== undefined &&
    left.key === right.key &&
    left.before === right.before &&
    left.after === right.after &&
    left.operation === right.operation
  )
}

/**
 * Return the events appended by `operation`, requiring the earlier history to be an unchanged
 * prefix, the operation to be new to it, and every appended event to belong to it.
 */
function appendedEvents(
  prior: EffectEvent[],
  current: EffectEvent[],
  operation: string,
): EffectEvent[] | undefined {
  if (current.length <= prior.length) return undefined
  if (!prior.every((event, index) => sameEvent(event, current[index]))) return undefined
  if (prior.some((event) => event.operation === operation)) return undefined
  const appended = current.slice(prior.length)
  return appended.every((event) => event.operation === operation) ? appended : undefined
}

/** Replay appended events from the initial states, recording every key whose value changed. */
function replay(initial: StateMap, events: EffectEvent[]) {
  const states = new Map(initial)
  const changed = new Set<string>()
  for (const { key, before, after } of events) {
    if (states.get(key) !== before) return undefined
    if (before !== after) changed.add(key)
    states.set(key, after)
  }
  return { states, changed }
}

function sameStates(left: StateMap, right: StateMap): boolean {
  return left.size === right.size && [...left].every(([key, value]) => right.get(key) === value)
}

function judge(
  rule: EffectRule,
  operation: string,
  before: EffectSnapshot,
  after: EffectSnapshot,
): EffectVerdict {
  const subjects = new Set([rule.target, ...rule.protected])
  const initial = projection(before, rule.source, subjects)
  const final = projection(after, rule.source, subjects)
  if (!initial || !final) return 'unknown'
  const appended = appendedEvents(before.events, after.events, operation)
  const trace = appended && replay(initial, appended)
  if (!trace || !sameStates(trace.states, final)) return 'unknown'
  if (initial.get(rule.target) !== rule.from) return 'unknown'
  if (rule.protected.some((key) => trace.changed.has(key))) return 'violated'
  return final.get(rule.target) === rule.to ? 'supported' : 'violated'
}

/**
 * Decide whether `operation` produced the transition declared by `rule`.
 *
 * Both snapshots must come from `rule.source` and project exactly the target and protected
 * subjects, with histories that chain and end at the reported states. `after` must extend the
 * `before` history unchanged with at least one event, all attributed to `operation`, which must
 * not appear earlier. Replaying those events from the initial states must reproduce the final
 * states, and the target must start at `rule.from`. Any malformed, ambiguous, stale or
 * inconsistent evidence yields `unknown`; this function never throws.
 *
 * With consistent evidence, any effective change to a protected subject, even one later
 * reverted, is `violated`, as is a target that does not end at `rule.to`. Writes that keep the
 * value unchanged are allowed.
 */
export function assessEffect(
  rule: EffectRule,
  operation: string,
  before: unknown,
  after: unknown,
): EffectVerdict {
  try {
    const trusted = parseEffectRule(rule)
    if (!isIdentifier(operation)) return 'unknown'
    const initial = parseSnapshot(before)
    const final = parseSnapshot(after)
    return initial && final ? judge(trusted, operation, initial, final) : 'unknown'
  } catch {
    return 'unknown'
  }
}
