// Preserve raw evidence. Avoid feeding repeated trees, redirects and success logs back into the model.
export function concise(result) {
  const seen = new Map()
  const tree = (value, id) => {
    if (!value?.aria) return value
    const key = JSON.stringify(value)
    if (seen.has(key)) return { sameAs: seen.get(key) }
    seen.set(key, id)
    return value
  }
  const observations = result.observations
    ?.filter((o) => o.value !== undefined)
    .map((o) => {
      const value = tree(o.value, o.step)
      const size = JSON.stringify(value)?.length ?? 0
      return {
        step: o.step,
        action: o.action,
        value:
          size <= 13000
            ? value
            : { omitted: true, characters: size, read: 'evidence ' + result.id + ' ' + o.step },
        saveAs: o.saveAs,
      }
    })
  const logs = result.logs?.filter((l) => /error|warning/i.test(l.type)).slice(-4)
  return {
    id: result.id,
    status: result.status,
    uncheckedAssertions: result.uncheckedAssertions,
    observations,
    finalSnapshot: result.observations?.some(o=>o.action==='api') && result.observations.every(o=>['api','assert'].includes(o.action))
      ? undefined : tree(result.finalSnapshot, 'final'),
    error: result.error ?? result.message,
    ...(result.unsettledNetwork?.length?{unsettledNetwork:result.unsettledNetwork}:{}),
    logs,
    durationMs: result.durationMs,
    remainingRuns: result.remainingRuns,
  }
}
