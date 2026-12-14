/** Reject calendar rollover before parsing an ISO date or an instant with an explicit zone. */
export function isCalendarTime(value: unknown): value is string {
  if (
    typeof value !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}(?:T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d))?$/.test(
      value,
    )
  )
    return false
  const day = value.slice(0, 10)
  return Number.isFinite(Date.parse(value)) && new Date(day).toISOString().slice(0, 10) === day
}
