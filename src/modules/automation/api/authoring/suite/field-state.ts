import type { Assertion } from '../../capture/runner/api-capture-model.js'
import type { Captura } from './conferencia.js'

/** What a read can say about one field. No content is kept. */
export type FieldState = 'absent' | 'null' | 'value' | 'unreadable'

/** One state expected of a field. An unreadable read can never be the expectation. */
export interface FieldStateCheck {
  criterion: string
  stage: Assertion['subject']['stage']
  target: string
  /** Dotted path, such as `cliente.cpf` or `itens.0.preco`. */
  path: string
  body: unknown
  expected: Exclude<FieldState, 'unreadable'>
}

const forbidden = new Set(['', '__proto__', 'constructor', 'prototype'])

function holds(value: unknown, key: string): value is object {
  if (Array.isArray(value)) return /^(?:0|[1-9]\d*|length)$/u.test(key)
  if (typeof value !== 'object' || value === null) return false
  const prototype: unknown = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

/**
 * Read the state of a field, using own properties only. A parent that is missing or is not a plain
 * object or list, a body that was not parsed and a getter that throws are all unreadable.
 */
export function fieldState(body: unknown, path: string): FieldState {
  const keys = path.split('.')
  if (keys.some((key) => forbidden.has(key))) throw new Error('Invalid field path')
  let current = body
  try {
    for (const [position, key] of keys.entries()) {
      if (!holds(current, key)) return 'unreadable'
      if (!Object.hasOwn(current, key))
        return position === keys.length - 1 ? 'absent' : 'unreadable'
      current = Reflect.get(current, key)
    }
  } catch {
    return 'unreadable'
  }
  if (current === null) return 'null'
  return current === undefined ? 'unreadable' : 'value'
}

/** Record the state of a field as a normal comparison, labeled `<path> (estado)`. */
export function checkFieldState(capture: Captura, check: FieldStateCheck) {
  const { criterion, stage, target, path, body, expected } = check
  capture.equal({
    criterion,
    subject: { stage, target, field: path + ' (estado)' },
    actual: fieldState(body, path),
    expected,
  })
}
