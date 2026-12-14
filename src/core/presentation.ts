import type { JsonObject } from './types.js'
// Preserve raw evidence. Avoid feeding repeated trees, redirects and success logs back into the model.
export function concise(result: JsonObject): JsonObject {
  const seen = new Map()
  const passed: number[] = []
  let remaining = 12000
  const tree = (value: JsonObject | undefined, id: number | string) => {
    const key = JSON.stringify(value)
    if (!key) return value
    if (key.length > 100 || value?.aria) {
      if (seen.has(key)) return { sameAs: seen.get(key) }
      seen.set(key, id)
    }
    if (key.length > Math.min(remaining, 6000)) {
      const read = 'evidence ' + result.id + (id === 'final' ? '' : ' ' + id)
      return {
        omitted: true,
        characters: key.length,
        read,
        ...(value?.status !== undefined ? { status: value.status } : {}),
      }
    }
    remaining -= key.length
    return value
  }
  const observations = result.observations
    ?.filter((o: JsonObject) => {
      if (o.action !== 'assert') return o.value !== undefined
      passed.push(o.step)
      return false
    })
    .map((o: JsonObject) => {
      const value = tree(o.value, o.step)
      return {
        step: o.step,
        action: o.action,
        value,
        saveAs: o.saveAs,
      }
    })
  const logs = result.logs?.filter((l: JsonObject) => /error|warning/i.test(l.type)).slice(-4)
  return {
    id: result.id,
    status: result.status,
    ...(result.riskEvidence
      ? {
          riskEvidence: result.riskEvidence.map(({ risk, step, outcome }: JsonObject) => ({
            risk,
            step,
            outcome,
          })),
        }
      : {}),
    uncheckedAssertions: result.uncheckedAssertions,
    observations,
    ...(passed.length ? { passedAssertions: passed } : {}),
    finalSnapshot:
      result.observations?.some((o: JsonObject) => o.action === 'api') &&
      result.observations.every((o: JsonObject) => ['api', 'assert'].includes(o.action))
        ? undefined
        : tree(result.finalSnapshot, 'final'),
    error: result.error ?? result.message,
    ...(result.unsettledNetwork?.length ? { unsettledNetwork: result.unsettledNetwork } : {}),
    logs,
    durationMs: result.durationMs,
    remainingRuns: result.remainingRuns,
  }
}
