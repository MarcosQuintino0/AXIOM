import { isRecord, requireThat } from '../shared/assertions.js'

function count(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

/** Validate saved cumulative samples before summing. An absent ledger is handled by the caller. */
export function usageTotals(samples: unknown) {
  requireThat(Array.isArray(samples), 'Invalid session usage: expected an array')
  const agents = new Set<string>()
  let total = 0
  let cached = 0
  for (const [index, sample] of samples.entries()) {
    const path = 'Invalid session usage[' + index + ']'
    requireThat(isRecord(sample), path)
    const { agent, input, output, at } = sample
    requireThat(
      typeof agent === 'string' && /^[a-z0-9_-]{1,48}$/i.test(agent) && !agents.has(agent),
      path + '.agent',
    )
    agents.add(agent)
    requireThat(count(input), path + '.input')
    requireThat(count(output), path + '.output')
    requireThat(count(sample.cached) && sample.cached <= input, path + '.cached')
    requireThat(typeof at === 'string' && Number.isFinite(Date.parse(at)), path + '.at')
    total += input + output
    cached += sample.cached
    requireThat(Number.isSafeInteger(total), 'Invalid session usage total')
  }
  return { total, cached }
}
