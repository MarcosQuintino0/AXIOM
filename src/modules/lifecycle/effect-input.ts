import { isRecord } from '../../contracts/record.js'

/** Longest accepted identifier or state value; longer text is treated as malformed. */
export const MAX_EFFECT_TEXT = 512
/** Largest accepted list of states, events or protected keys. */
export const MAX_EFFECT_ITEMS = 10_000

/** Observed value of one declared subject. */
export interface EffectState {
  key: string
  value: string
}

/** One entry of the append-only history, attributed to the operation that wrote it. */
export interface EffectEvent {
  key: string
  before: string
  after: string
  operation: string
}

/** Projection of the declared subjects and their history, as reported by one source. */
export interface EffectSnapshot {
  source: string
  states: EffectState[]
  events: EffectEvent[]
}

const STATE_FIELDS = ['key', 'value'] as const
const EVENT_FIELDS = ['key', 'before', 'after', 'operation'] as const
const SNAPSHOT_FIELDS = ['source', 'states', 'events'] as const

/**
 * Accept only plain objects whose own keys are exactly `fields`, all stored as data properties.
 * Accessors are rejected so that a value cannot change between validation and use.
 */
export function exactRecord(
  value: unknown,
  fields: readonly string[],
): value is Record<string, unknown> {
  if (!isRecord(value)) return false
  const prototype: unknown = Object.getPrototypeOf(value)
  if (prototype !== Object.prototype && prototype !== null) return false
  const keys = Reflect.ownKeys(value)
  return (
    keys.length === fields.length &&
    fields.every((field) => {
      const descriptor = Object.getOwnPropertyDescriptor(value, field)
      return descriptor !== undefined && 'value' in descriptor
    })
  )
}

/** Non-empty bounded text without surrounding whitespace, so that two spellings never alias. */
export function isIdentifier(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= MAX_EFFECT_TEXT &&
    value.trim() === value
  )
}

/** Bounded state text. Empty values are allowed because an observer may report an empty state. */
export function isStateValue(value: unknown): value is string {
  return typeof value === 'string' && value.length <= MAX_EFFECT_TEXT
}

/** Parse every item of a bounded dense array, or nothing at all when any item is rejected. */
export function parseList<T>(
  value: unknown,
  parse: (item: unknown) => T | undefined,
): T[] | undefined {
  if (!Array.isArray(value) || value.length > MAX_EFFECT_ITEMS) return undefined
  const list: readonly unknown[] = value
  const items: T[] = []
  for (let index = 0; index < list.length; index += 1) {
    if (!Object.hasOwn(list, index)) return undefined
    const item = parse(list[index])
    if (item === undefined) return undefined
    items.push(item)
  }
  return items
}

function parseState(value: unknown): EffectState | undefined {
  if (!exactRecord(value, STATE_FIELDS)) return undefined
  const { key, value: state } = value
  return isIdentifier(key) && isStateValue(state) ? { key, value: state } : undefined
}

function parseEvent(value: unknown): EffectEvent | undefined {
  if (!exactRecord(value, EVENT_FIELDS)) return undefined
  const { key, before, after, operation } = value
  const valid =
    isIdentifier(key) && isStateValue(before) && isStateValue(after) && isIdentifier(operation)
  return valid ? { key, before, after, operation } : undefined
}

/**
 * Copy an untrusted snapshot into a detached, validated value.
 * Returns `undefined` for any malformed, oversized or non-plain input instead of throwing.
 */
export function parseSnapshot(value: unknown): EffectSnapshot | undefined {
  if (!exactRecord(value, SNAPSHOT_FIELDS)) return undefined
  const { source } = value
  if (!isIdentifier(source)) return undefined
  const states = parseList(value.states, parseState)
  const events = parseList(value.events, parseEvent)
  return states && events ? { source, states, events } : undefined
}
