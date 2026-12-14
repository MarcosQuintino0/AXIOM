import { setTimeout as delay } from 'node:timers/promises'

import type { SessionName } from './browser-types.js'
import { isRecord } from './browser-values.js'

/** Extracts a displayable message from an arbitrary rejection. */
export function errorMessage(cause: unknown): string {
  return isRecord(cause) && 'message' in cause ? String(cause.message) : String(cause)
}

/** Validates a declarative session name. */
export function isSessionName(name: unknown): name is SessionName {
  return name === 'primary' || name === 'secondary'
}

/** Reads a mandatory string while retaining the field name in validation errors. */
export function requiredString(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value.length)
    throw new Error(`${field} must be a non-empty string`)
  return value
}

function isViewportDimension(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 4096
}

/** Reads a browser viewport within the supported size range. */
export function viewportSize({ width, height }: { width?: unknown; height?: unknown }) {
  if (!isViewportDimension(width) || !isViewportDimension(height)) {
    throw new Error('Viewport width and height must be integers between 1 and 4096')
  }
  return { width, height }
}

/** Reads a fixed browser time with an explicit UTC offset. */
export function clockTime(time: unknown): Date {
  if (
    typeof time !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(time) ||
    !Number.isFinite(Date.parse(time))
  ) {
    throw new Error('time must be an ISO 8601 date-time with Z or a numeric UTC offset')
  }
  return new Date(time)
}

/** Bounds the time spent waiting for an operation and clears the timer on settlement. */
export async function withinTime<T>(
  operation: Promise<T>,
  timeout: number,
  message = 'Execution time budget exhausted',
): Promise<T> {
  const timer = new AbortController()
  const expiry = delay(timeout, undefined, { signal: timer.signal }).then(() => {
    throw new Error(message)
  })
  try {
    return await Promise.race([operation, expiry])
  } finally {
    timer.abort()
  }
}
