/** Return the current instant in UTC for persisted records. */
export function now(): string {
  return new Date().toISOString()
}
