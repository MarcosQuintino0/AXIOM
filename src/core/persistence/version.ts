import { isRecord } from '../shared/assertions.js'

/** Normalize older numeric version labels in memory, after checking or recording the original hash. */
export function normalizeVersionLabel(value: unknown): unknown {
  if (!isRecord(value) || typeof value.version !== 'number' || !Number.isFinite(value.version)) {
    return value
  }
  return { ...value, version: String(value.version) }
}
