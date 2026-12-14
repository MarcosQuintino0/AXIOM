import { isDeepStrictEqual as equal } from 'node:util'

import type { ComparisonStatus } from '../contracts/comparison.js'
import type { PropertyPath } from '../contracts/planning.js'
import { requireThat as check } from '../core/shared/assertions.js'
import { isRecord } from '../tools/browser-values.js'
import {
  decodeScreenshot,
  pixelDiff,
  type Screenshot,
  type ScreenshotRegion,
} from '../tools/visual-diff.js'
import {
  type ArtifactReceipt,
  checkShape,
  checkText,
  type ComparisonPrecondition,
  type ComparisonStep,
  readArtifact,
  validatePath,
  type VersionCheck,
} from './compare-scope.js'

type ComparisonPoint = number | 'screenshot' | 'accessibility' | 'layout' | 'duration'
type ComparisonMode = 'exact' | 'unordered'

interface ComparisonRule {
  source: string
  expectation: 'preserve' | 'change'
  baseline?: unknown
  candidate?: unknown
}

interface VisualOptions {
  channelTolerance: number
  maxChangedRatio: number
  maxNoiseRatio: number
  region: ScreenshotRegion | undefined
}

interface TimingOptions {
  maxIncreaseMs: number
  maxIncreaseRatio: number
}

interface ComparisonCheck {
  id: string
  at: ComparisonPoint
  layer: string
  path?: PropertyPath | undefined
  mode?: ComparisonMode | undefined
  rule?: ComparisonRule | undefined
  visual?: VisualOptions | undefined
  timing?: TimingOptions | undefined
}

interface CapturedObservation {
  step: number
  action: string
  value?: unknown
  durationMs?: number | undefined
}

interface CapturedError {
  message?: string
  step?: number
  action: string
  actual?: unknown
  expected?: unknown
  operator?: string
}

/** Runner evidence consumed by the comparison, including recordings from older runs. */
export interface ComparisonRunResult {
  status: string
  observations?: readonly CapturedObservation[] | undefined
  finalSnapshot?: unknown
  durationMs?: number | undefined
  unsettledNetwork?: readonly unknown[] | undefined
  error?: CapturedError | undefined
}

/** Replay metadata used to locate observations and verify evidence. */
export interface ComparisonExecution {
  side: string
  indexes: readonly number[]
  artifactsVerified?: boolean | undefined
  result?: ComparisonRunResult | undefined
  origin?: string | undefined
  layoutStep?: number | undefined
  versionStep?: number | undefined
  version?: string | undefined
  artifacts?: Record<string, ArtifactReceipt> | undefined
  attempt?: number | undefined
  status?: string | undefined
}

type ExecutionGroups = readonly [readonly ComparisonExecution[], readonly ComparisonExecution[]]

/** Inputs required to assess a pair of groups of repeated executions. */
export interface ComparisonInput {
  checks: readonly ComparisonCheck[]
  steps: readonly ComparisonStep[]
  assertionSource?: string | undefined
  fixture: { preconditions: readonly ComparisonPrecondition[] }
  versionCheck?: VersionCheck | undefined
  groups: ExecutionGroups
  directory?: string | undefined
  saveDiff?: ((name: string, bytes: Buffer) => ArtifactReceipt) | undefined
}

/** Outcome of an observed difference against the applicable comparison rule. */
export type { ComparisonStatus } from '../contracts/comparison.js'

interface Verdict {
  status: ComparisonStatus
  reason: string
}

type PixelMetrics = ReturnType<typeof pixelDiff>['metrics']

interface VisualEvidence extends PixelMetrics {
  baselineNoise: number
  candidateNoise: number
  crossPixelRatio: { min: number; max: number }
  baselineHash: string
  candidateHash: string
  difference: ArtifactReceipt | undefined
}

interface TimingSummary {
  samples: number[]
  min: number
  median: number
  max: number
}

interface TimingMetrics {
  baseline: TimingSummary
  candidate: TimingSummary
  medianDeltaMs: number
  medianDeltaRatio: number | null
}

type TimingReport = Verdict & Partial<TimingMetrics> & { source?: string | undefined }

/** One assessed check in a comparison report. */
export interface ComparisonObservation extends Verdict {
  id: string
  at: ComparisonPoint
  layer: string
  source?: string | undefined
  baseline?: unknown
  candidate?: unknown
  changedPaths?: PropertyPath[]
  aria?: { removed: string[]; added: string[] } | undefined
  visual?: VisualEvidence
  medianDeltaMs?: number
  medianDeltaRatio?: number | null
}

const layers = new Map([
  ['text', 'ui'],
  ['select', 'ui'],
  ['cells', 'ui'],
  ['controls', 'ui'],
  ['geometry', 'responsiveness'],
  ['assert', 'assertion'],
  ['api', 'api'],
  ['download', 'download'],
  ['database', 'database'],
  ['networkWait', 'network'],
  ['snapshot', 'accessibility'],
  ['inspect', 'accessibility'],
])
const finalLayers = {
  screenshot: 'visual',
  accessibility: 'accessibility',
  layout: 'responsiveness',
  duration: 'timing',
}

function isFinalPoint(value: unknown): value is keyof typeof finalLayers {
  return typeof value === 'string' && Object.hasOwn(finalLayers, value)
}

function isInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value)
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}
const idPattern = /^[a-z0-9][a-z0-9-]{0,39}$/i
const has = (obj: object, name: PropertyKey) => Object.hasOwn(obj, name)
const missing = Symbol('missing')

function sameRoute(value: unknown, origin: string | undefined) {
  check(typeof value === 'string', 'URL ausente na evidência')
  const url = new URL(value)
  if (url.origin !== origin) return value
  return url.pathname + url.search + url.hash
}

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical)
  if (isRecord(value)) {
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [key, canonical(value[key])]),
    )
  }
  return value
}

function unordered(list: unknown) {
  check(Array.isArray(list), 'A comparação sem ordem exige listas')
  return list.map(canonical).sort((a, b) => {
    const first = JSON.stringify(a),
      second = JSON.stringify(b)
    return first < second ? -1 : first > second ? 1 : 0
  })
}

/** Projects a value by its recorded path, distinguishing absence from a null value. */
export function project(value: unknown, path: PropertyPath = []): unknown {
  for (const key of path) {
    if (!isRecord(value) || !has(value, key)) return missing
    value = value[key]
  }
  return value
}

function defaults(steps: readonly ComparisonStep[]): ComparisonCheck[] {
  return [
    ...steps.flatMap(({ action, format }, i) => {
      const layer = layers.get(action)
      if (!layer) return []
      const isCsv =
        (action === 'download' && format !== 'text') || (action === 'api' && format === 'csv')
      return [{ id: `${action}-${i + 1}`, at: i + 1, layer: isCsv ? 'csv' : layer }]
    }),
    { id: 'accessibility', at: 'accessibility', layer: 'accessibility' },
    { id: 'horizontal-overflow', at: 'layout', layer: 'responsiveness', path: ['overflow', 'x'] },
    { id: 'screenshot', at: 'screenshot', layer: 'visual', visual: visualOptions() },
  ]
}

function visualOptions(input: unknown = {}): VisualOptions {
  checkShape(input, ['channelTolerance', 'maxChangedRatio', 'maxNoiseRatio', 'region'], 'visual')
  const { channelTolerance = 12, maxChangedRatio = 0, maxNoiseRatio = 0, region } = input
  check(
    isInteger(channelTolerance) &&
      channelTolerance >= 0 &&
      channelTolerance < 255 &&
      isFiniteNumber(maxChangedRatio) &&
      isFiniteNumber(maxNoiseRatio) &&
      maxChangedRatio >= 0 &&
      maxChangedRatio < 1 &&
      maxNoiseRatio >= 0 &&
      maxNoiseRatio < 1 &&
      maxNoiseRatio <= maxChangedRatio,
    'Tolerâncias visuais inválidas',
  )
  let area: ScreenshotRegion | undefined
  if (region !== undefined) {
    checkShape(region, ['x', 'y', 'width', 'height'], 'visual.region')
    const { x, y, width, height } = region
    const validCoordinate = (value: unknown): value is number =>
      isInteger(value) && value >= 0 && value <= 4096
    check(
      validCoordinate(x) &&
        validCoordinate(y) &&
        validCoordinate(width) &&
        validCoordinate(height) &&
        width > 0 &&
        height > 0,
      'Região visual inválida',
    )
    area = { x, y, width, height }
  }
  return { channelTolerance, maxChangedRatio, maxNoiseRatio, region: area }
}

function timingOptions(input: unknown): TimingOptions {
  checkShape(input, ['maxIncreaseMs', 'maxIncreaseRatio'], 'timing')
  const { maxIncreaseMs, maxIncreaseRatio } = input
  check(
    isFiniteNumber(maxIncreaseMs) &&
      maxIncreaseMs >= 0 &&
      maxIncreaseMs <= 45000 &&
      isFiniteNumber(maxIncreaseRatio) &&
      maxIncreaseRatio >= 0 &&
      maxIncreaseRatio <= 10,
    'Informe limites válidos de aumento em ms e fração para timing',
  )
  return { maxIncreaseMs, maxIncreaseRatio }
}

function normalizedRule(input: unknown, mode: ComparisonMode): ComparisonRule {
  checkShape(input, ['source', 'expectation', 'baseline', 'candidate'], 'rule')
  const source = checkText(input.source, 'rule.source')
  const { expectation } = input
  check(
    expectation === 'preserve' || expectation === 'change',
    'rule.expectation deve ser preserve ou change',
  )
  if (input.expectation === 'preserve')
    check(!has(input, 'candidate'), 'Uma regra de preservação usa o valor de referência')
  const rule: ComparisonRule = { ...input, source, expectation }
  if (mode === 'unordered') {
    for (const side of ['baseline', 'candidate'] as const)
      if (has(rule, side)) rule[side] = unordered(rule[side])
  }
  if (input.expectation === 'change') {
    check(
      has(rule, 'baseline') && has(rule, 'candidate') && !equal(rule.baseline, rule.candidate),
      'Informe valores de referência e candidata distintos para uma mudança prevista',
    )
  }
  return rule
}

/** Validates comparison checks against the replay and its repetition count. */
export function validateChecks(
  input: unknown,
  steps: readonly ComparisonStep[],
  repeats: number,
): ComparisonCheck[] {
  if (input === undefined) return defaults(steps)
  check(
    Array.isArray(input) && input.length >= 1 && input.length <= 100,
    'Informe de 1 a 100 verificações',
  )
  const ids = new Set<string>()
  return input.map((item) => {
    checkShape(item, ['id', 'at', 'path', 'mode', 'rule', 'visual', 'timing'], 'check')
    const { id, at, path, mode = 'exact' } = item
    check(
      typeof id === 'string' && idPattern.test(id) && !ids.has(id),
      'ID de verificação inválido ou duplicado',
    )
    ids.add(id)
    const step = isInteger(at) ? steps[at - 1] : undefined
    const timing = item.timing !== undefined ? timingOptions(item.timing) : undefined
    const finalLayer = isFinalPoint(at) ? finalLayers[at] : undefined
    const stepLayer = step && layers.get(step.action)
    check(
      (isInteger(at) && step && (timing || stepLayer)) || isFinalPoint(at),
      'Verificação aponta para um passo ou observação inexistente',
    )
    check(mode === 'exact' || mode === 'unordered', 'Modo de comparação inválido')
    const isCsv =
      (step?.action === 'download' && step.format !== 'text') ||
      (step?.action === 'api' && step.format === 'csv')
    const layer = timing ? 'timing' : isCsv ? 'csv' : (stepLayer ?? finalLayer)
    check(layer, 'Verificação aponta para um passo ou observação inexistente')
    if (path !== undefined) validatePath(path)
    const rule = item.rule === undefined ? undefined : normalizedRule(item.rule, mode)
    if (at === 'screenshot') {
      check(!path && mode === 'exact' && !timing, 'Use visual para delimitar uma captura')
      if (rule?.expectation === 'change')
        check(
          [rule.baseline, rule.candidate].every(
            (v) => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v),
          ),
          'Mudança visual prevista exige SHA-256 das duas capturas aprovadas',
        )
      else
        check(
          !rule || !has(rule, 'baseline'),
          'A regra visual de preservação usa as tolerâncias em visual',
        )
    } else check(item.visual === undefined, 'visual exige at=screenshot')
    if (timing || at === 'duration') {
      check(
        !path &&
          mode === 'exact' &&
          (!timing ||
            (repeats >= 3 &&
              rule?.expectation === 'preserve' &&
              !has(rule, 'baseline') &&
              (at === 'duration' || Number.isInteger(at)))),
        'Um limite de tempo exige três amostras e uma regra de preservação',
      )
      check(timing || !rule, 'Use timing para declarar um limite de tempo')
    }
    return {
      ...item,
      id,
      at,
      layer,
      rule,
      timing,
      visual: at === 'screenshot' ? visualOptions(item.visual) : undefined,
    }
  })
}

function observed(execution: ComparisonExecution, at: ComparisonPoint): unknown {
  const { result, indexes, origin, layoutStep } = execution
  if (!result || !['passed', 'failed'].includes(result.status)) return missing
  if (at === 'accessibility') {
    if (result.status !== 'passed') return missing
  }
  if (at === 'duration') return result.status === 'passed' ? result.durationMs : missing
  const targetStep = typeof at === 'number' ? indexes[at - 1] : layoutStep
  const seen =
    at === 'accessibility'
      ? { action: 'snapshot', value: result.finalSnapshot }
      : result.observations?.find((row) => row.step === targetStep)
  const error = result.error
  if (
    !seen &&
    typeof at === 'number' &&
    Number.isInteger(at) &&
    result.status === 'failed' &&
    error &&
    error.step === targetStep &&
    error.action === 'assert' &&
    ['actual', 'expected', 'operator'].every((key) => has(error, key))
  ) {
    const { actual, expected, operator } = error
    return { actual, expected, operator, passed: false }
  }
  if (!seen || !has(seen, 'value')) return missing
  const { action, value } = seen
  if (action === 'assert') return { ...(isRecord(value) ? value : {}), passed: true }
  if (action === 'snapshot')
    return !isRecord(value) || value.truncated
      ? missing
      : { ...value, url: sameRoute(value.url, origin) }
  if (
    action === 'networkWait' ||
    action === 'database' ||
    action === 'controls' ||
    action === 'download'
  ) {
    if (!isRecord(value)) return missing
    if (action === 'networkWait') return { ...value, url: sameRoute(value.url, origin) }
    if (action === 'database')
      return value.hasMore ? missing : { ...value, rows: unordered(value.rows) }
    if (
      action === 'controls' &&
      typeof value.count === 'number' &&
      Array.isArray(value.controls) &&
      value.count > value.controls.length
    )
      return missing
    if (action === 'download')
      return Object.fromEntries(Object.entries(value).filter(([key]) => key !== 'artifact'))
  }
  return value
}

/** Validates the observation and expected value for each fixture precondition. */
export function validatePreconditions(
  items: unknown,
  steps: readonly ComparisonStep[],
): ComparisonPrecondition[] {
  check(Array.isArray(items) && items.length <= 12, 'Use até 12 precondições da massa')
  return items.map((item: unknown) => {
    checkShape(item, ['step', 'path', 'equals'], 'fixture.preconditions')
    const { step, path, equals } = item
    const planned = isInteger(step) ? steps[step - 1] : undefined
    check(
      isInteger(step) && planned && layers.has(planned.action) && has(item, 'equals'),
      'A precondição deve indicar um passo observável e seu valor',
    )
    if (path !== undefined) validatePath(path)
    if (path === undefined) return { ...item, step, equals }
    return { ...item, step, path, equals }
  })
}

function fixtureProblems(
  execution: ComparisonExecution,
  fixture: ComparisonInput['fixture'],
  versionCheck: VersionCheck | undefined,
) {
  const errors = []
  if (versionCheck) {
    const version = execution.result?.observations?.find(
      (row) => row.step === execution.versionStep && row.action === 'api',
    )?.value
    if (
      !isRecord(version) ||
      version.status !== 200 ||
      project(version.body, versionCheck.path) !== execution.version
    ) {
      errors.push('A versão servida não corresponde à versão registrada')
    }
  }
  for (const item of fixture.preconditions) {
    const value = execution.result?.observations?.find(
      (row) => row.step === execution.indexes[item.step - 1],
    )?.value
    if (value === undefined || !equal(project(value, item.path), item.equals)) {
      errors.push(`O passo ${item.step} não comprovou a precondição da massa`)
    }
  }
  return errors
}

function example(value: unknown) {
  const result = JSON.stringify(value)
  return result === undefined || result.length <= 240
    ? value
    : { preview: result.slice(0, 240), truncated: true }
}

function changedPaths(base: unknown, candidate: unknown) {
  const changes: PropertyPath[] = []
  function visit(previous: unknown, current: unknown, path: PropertyPath) {
    if (changes.length === 12 || equal(previous, current)) return
    if (
      isRecord(previous) &&
      isRecord(current) &&
      Array.isArray(previous) === Array.isArray(current) &&
      path.length < 12
    ) {
      for (const key of new Set([...Object.keys(previous), ...Object.keys(current)])) {
        visit(
          has(previous, key) ? previous[key] : missing,
          has(current, key) ? current[key] : missing,
          [...path, key],
        )
        if (changes.length === 12) break
      }
    } else changes.push(path)
  }
  visit(base, candidate, [])
  return changes
}

function ariaDelta(base: unknown, candidate: unknown) {
  if (
    !isRecord(base) ||
    !isRecord(candidate) ||
    typeof base.aria !== 'string' ||
    typeof candidate.aria !== 'string'
  )
    return undefined
  const left = base.aria
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
  const right = candidate.aria
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
  function removed(originalLines: string[], remainingLines: string[]) {
    const counts = new Map<string, number>()
    for (const line of remainingLines) counts.set(line, (counts.get(line) ?? 0) + 1)
    return originalLines
      .filter((line: string) => {
        const count = counts.get(line) ?? 0
        if (count) counts.set(line, count - 1)
        return count === 0
      })
      .slice(0, 12)
  }
  return { removed: removed(left, right), added: removed(right, left) }
}

const stable = (samples: unknown[]) => samples.every((row: unknown) => equal(row, samples[0]))
const verdict = (status: ComparisonStatus, reason: string): Verdict => ({ status, reason })

function valueVerdict(
  base: unknown,
  candidate: unknown,
  rule: ComparisonRule | undefined,
  step: ComparisonStep | undefined,
  assertionSource: string | undefined,
) {
  if (rule) {
    if (has(rule, 'baseline') && !equal(base, rule.baseline))
      return verdict('inconclusive', 'A referência não corresponde ao oráculo')
    if (rule.expectation === 'change')
      return equal(candidate, rule.candidate)
        ? verdict('expected-change', 'As duas versões correspondem aos valores previstos')
        : verdict('inconclusive', 'A candidata não corresponde à mudança prevista')
    return equal(base, candidate)
      ? verdict('unchanged', 'A observação preservou o valor de referência')
      : verdict('regression', 'A candidata violou a regra de preservação registrada')
  }
  if (
    assertionSource &&
    step?.action === 'assert' &&
    isRecord(base) &&
    isRecord(candidate) &&
    base.passed === true &&
    candidate.passed === false &&
    base.operator === candidate.operator &&
    equal(base.expected, candidate.expected)
  ) {
    return verdict('regression', 'A mesma asserção passou na referência e falhou na candidata')
  }
  if (step?.action === 'assert' && isRecord(base) && base.passed === false)
    return verdict('inconclusive', 'A asserção já falhava na referência')
  return equal(base, candidate)
    ? verdict('unchanged', 'A observação se repetiu nas duas versões')
    : verdict('inconclusive', 'Diferença reproduzida sem oráculo para classificá-la')
}

function valueReport(
  groups: ExecutionGroups,
  item: ComparisonCheck,
  step: ComparisonStep | undefined,
  assertionSource: string | undefined,
) {
  const sample = (execution: ComparisonExecution) => {
    const value = project(observed(execution, item.at), item.path)
    return value !== missing && item.mode === 'unordered' ? unordered(value) : value
  }
  const [baseline, candidate] = [groups[0].map(sample), groups[1].map(sample)]
  if (
    !baseline.length ||
    !candidate.length ||
    [...baseline, ...candidate].some((value) => value === missing || value === undefined)
  )
    return verdict('inconclusive', 'Observação ausente, incompleta ou truncada')
  if (!stable(baseline) || !stable(candidate))
    return verdict('inconclusive', 'A observação variou entre repetições da mesma versão')
  const [base, next] = [baseline[0], candidate[0]]
  const source = item.rule?.source ?? assertionSource
  return {
    ...valueVerdict(base, next, item.rule, step, assertionSource),
    source,
    baseline: example(base),
    candidate: example(next),
    changedPaths: changedPaths(base, next),
    aria: item.layer === 'accessibility' ? ariaDelta(base, next) : undefined,
  }
}

function summarizeTimes(all: unknown[]): TimingSummary | undefined {
  const isTimeSample = (value: unknown): value is number => isFiniteNumber(value) && value >= 0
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

function timeReport(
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

function visualReport(
  groups: ExecutionGroups,
  item: ComparisonCheck,
  directory: string | undefined,
  saveDiff: ComparisonInput['saveDiff'],
  screenshotCache: Map<string, Screenshot>,
) {
  check(item.visual && directory, 'Configuração visual ausente')
  const { channelTolerance, maxChangedRatio, maxNoiseRatio, region } = item.visual
  const imageFor = (execution: ComparisonExecution) => {
    check(
      execution.result?.status === 'passed',
      'Uma das capturas pertence a uma execução incompleta',
    )
    const receipt = execution.artifacts?.screenshot
    check(receipt, 'Captura ausente em uma das repetições')
    let image = screenshotCache.get(receipt.hash)
    if (!image) {
      image = decodeScreenshot(readArtifact(directory, receipt))
      screenshotCache.set(receipt.hash, image)
    }
    return { image, hash: receipt.hash }
  }
  const [baseline, candidate] = [groups[0].map(imageFor), groups[1].map(imageFor)]
  const [firstBaseline] = baseline
  const [firstCandidate] = candidate
  check(firstBaseline && firstCandidate, 'Captura ausente em uma das repetições')
  type Frame = ReturnType<typeof imageFor>
  const measure = (a: Frame, b: Frame, options: { details?: boolean; image?: boolean } = {}) =>
    pixelDiff(a.image, b.image, { channelTolerance, region, ...options })
  const noise = (group: Frame[]) =>
    Math.max(
      0,
      ...group.flatMap((a, i) => group.slice(i + 1).map((b) => measure(a, b).metrics.pixelRatio)),
    )
  const baselineNoise = noise(baseline),
    candidateNoise = noise(candidate)
  const { metrics, png } = measure(firstBaseline, firstCandidate, { details: true, image: true })
  const cross = baseline.flatMap((a, i) =>
    candidate.map((b, j) => (i || j ? measure(a, b).metrics.pixelRatio : metrics.pixelRatio)),
  )
  const lowest = Math.min(...cross),
    highest = Math.max(...cross)
  const evidence: VisualEvidence = {
    ...metrics,
    baselineNoise,
    candidateNoise,
    crossPixelRatio: { min: lowest, max: highest },
    baselineHash: firstBaseline.hash,
    candidateHash: firstCandidate.hash,
    difference: png ? saveDiff?.(item.id, png) : undefined,
  }
  let assessment: Verdict
  if (
    baselineNoise > maxNoiseRatio ||
    candidateNoise > maxNoiseRatio ||
    (lowest <= maxChangedRatio && highest > maxChangedRatio)
  ) {
    assessment = verdict('inconclusive', 'A variação entre capturas impede uma conclusão visual')
  } else if (item.rule?.expectation === 'change') {
    const { baseline: approvedBaseline, candidate: approvedCandidate } = item.rule
    const baseApproved = baseline.every((frame) => frame.hash === approvedBaseline)
    const nextApproved = candidate.every((frame) => frame.hash === approvedCandidate)
    assessment =
      baseApproved && nextApproved && lowest > maxChangedRatio
        ? verdict('expected-change', 'As capturas reproduziram a mudança visual aprovada')
        : verdict('inconclusive', 'As capturas não correspondem à mudança visual aprovada')
  } else if (highest <= maxChangedRatio)
    assessment = verdict('unchanged', 'Capturas dentro da tolerância')
  else
    assessment =
      item.rule?.expectation === 'preserve'
        ? verdict('regression', 'Diferença visual reproduzida acima da tolerância')
        : verdict('inconclusive', 'Diferença visual reproduzida sem regra de preservação')
  return { ...assessment, source: item.rule?.source, visual: evidence }
}

/** Assesses matched observations from repeated, sealed replays. */
export function compareObservations({
  checks,
  steps,
  assertionSource,
  fixture,
  versionCheck,
  groups,
  directory,
  saveDiff,
}: ComparisonInput) {
  const missingRun = groups.some((group) =>
    group.some((run) => !run.result || !run.artifactsVerified),
  )
  const problems = missingRun
    ? ['Uma repetição ou sua evidência está incompleta']
    : [
        ...new Set(
          groups.flatMap((group) =>
            group.flatMap((run) => [
              ...fixtureProblems(run, fixture, versionCheck),
              ...(run.result?.unsettledNetwork?.length
                ? ['Uma repetição terminou com intervenção de rede pendente']
                : []),
            ]),
          ),
        ),
      ].sort()
  const screenshotCache = new Map<string, Screenshot>()
  const observations = checks.map((item): ComparisonObservation => {
    let comparison: Omit<ComparisonObservation, 'id' | 'at' | 'layer'>
    if (problems.length) comparison = verdict('inconclusive', problems.join('. '))
    else {
      try {
        if (item.at === 'screenshot')
          comparison = visualReport(groups, item, directory, saveDiff, screenshotCache)
        else if (item.layer === 'timing') comparison = timeReport(groups, item)
        else {
          const position = typeof item.at === 'number' ? item.at - 1 : undefined
          const step = position === undefined ? undefined : steps[position]
          const productRef = (operand: unknown) =>
            position !== undefined &&
            isRecord(operand) &&
            typeof operand.ref === 'string' &&
            steps
              .slice(0, position)
              .some(
                (planned) =>
                  planned.saveAs === operand.ref &&
                  planned.action !== 'assert' &&
                  layers.has(planned.action),
              )
          const target =
            isRecord(step?.actual) &&
            step.actual.target &&
            Object.keys(step.actual).every((key) => ['target', 'property'].includes(key))
          const source =
            !item.path && (target || productRef(step?.actual) || productRef(step?.expected))
              ? assertionSource
              : undefined
          comparison = valueReport(groups, item, step, source)
        }
      } catch (cause) {
        comparison = verdict(
          'inconclusive',
          `Evidência indisponível. ${cause instanceof Error ? cause.message : String(cause)}`,
        )
      }
    }
    return { id: item.id, at: item.at, layer: item.layer, ...comparison }
  })
  let duration
  if (!missingRun) duration = timeReport(groups, { at: 'duration' })
  const runProblems = groups.flatMap((group) =>
    group
      .filter((run) => run.result?.status === 'error' || !run.result)
      .map((run) => ({
        side: run.side,
        attempt: run.attempt,
        error: run.result?.error?.action ?? run.status,
      })),
  )
  return { observations, duration, problems, runProblems }
}
