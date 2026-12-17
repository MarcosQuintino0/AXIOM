import { safeLabel } from '../../../context/safety.js'
import type { Discovery, InventorySignal } from './types.js'

export const httpMethods = [
  'get',
  'put',
  'post',
  'delete',
  'options',
  'head',
  'patch',
  'trace',
  'query',
]

/** Bound a single display label and apply the shared evidence redaction. */
export function inventoryLabel(value: string) {
  return safeLabel(value.replace(/\s+/g, ' ').trim())
}

/** Accept a literal navigation value without schemes, query data or open-ended constructs. */
export function navigationPath(value: string, allowRelative = false) {
  if (!value || value.length > 500 || safeLabel(value, 500) !== value) return undefined
  if (value.startsWith('//') || /[\s\\?#<>"'=]/.test(value)) return undefined
  if (value.startsWith('/')) return value
  if (allowRelative && !/^[A-Za-z][\w+.-]*:/.test(value)) return value
  return undefined
}

/** Count physical newlines, preserving offsets for reports from multi-line sources. */
export function countNewlines(value: string) {
  return [...value.matchAll(/\r\n|[\n\r]/g)].length
}

/** Return the result of a discovery with explicit limits on enumerating dynamic or informal content. */
export function discoverPartial(items: InventorySignal[], note: string): Discovery {
  return {
    items,
    status: 'partial',
    notes: items.length ? [note] : [note, 'no-recognized-signals'],
  }
}
