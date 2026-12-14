import type { ComparisonExecution, ExecutionGroups } from '../compare-records.js'
import {
  type ComparisonCheck,
  type TimingReport,
  type TimingSummary,
  verdict,
} from './assessment.js'
import { missing, observed } from './observed.js'

function summarizeTimes(all: unknown[]): TimingSummary | undefined {
  const isTimeSample = (value: unknown): value is number =>
    typeof value === 'number' && Number.isFinite(value) && value >= 0
  if (!all.every(isTimeSample)) return undefined
  const samples = [...all].sort((a, b) => a - b)
  const min = samples[0]
  const max = samples.at(-1)
  const left = samples[Math.floor((samples.length - 1) / 2)]
  const right = samples[Math.floor(samples.length / 2)]
  if (min === undefined || max === undefined || left === undefined || right === undefined)
    return undefined
  return { samples: all, min, median: (left + right) / 2, max }
}

/** Compare time ranges against both thresholds and keep ambiguous samples inconclusive. */
export function timeReport(
  groups: ExecutionGroups,
  item: Pick<ComparisonCheck, 'at' | 'timing' | 'rule'>,
): TimingReport {
  const values = (execution: ComparisonExecution) => {
    if (item.at === 'duration') return observed(execution, 'duration')
    if (execution.result?.status !== 'passed' || typeof item.at !== 'number') return missing
    const index = execution.indexes[item.at - 1]
    return execution.result.observations?.find((observation) => observation.step === index)
      ?.durationMs
  }
  const base = summarizeTimes(groups[0].map(values))
  const next = summarizeTimes(groups[1].map(values))
  if (!base || !next) return verdict('inconclusive', 'Amostra de tempo incompleta')
  const deltaMs = next.median - base.median
  const metrics = {
    baseline: base,
    candidate: next,
    medianDeltaMs: deltaMs,
    medianDeltaRatio: base.median ? deltaMs / base.median : null,
  }
  if (!item.timing)
    return {
      ...verdict('inconclusive', 'Tempos medidos sem limite de desempenho declarado'),
      ...metrics,
    }
  const { maxIncreaseMs, maxIncreaseRatio } = item.timing
  const threshold = (value: number) => Math.max(maxIncreaseMs, maxIncreaseRatio * value)
  const assessment =
    next.min - base.max > threshold(base.max)
      ? verdict('regression', 'Todas as amostras excederam os dois limites')
      : next.max - base.min <= threshold(base.min)
        ? verdict('unchanged', 'As amostras ficaram dentro dos limites')
        : verdict('inconclusive', 'A dispersão das amostras atravessou os limites')
  return { ...assessment, ...metrics, source: item.rule?.source }
}
