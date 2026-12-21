import type { BudgetRemaining } from '../contracts/planning.js'
import { digest } from '../core/shared/hash.js'
import {
  comparable,
  type DecisionMetadata,
  type ExplorationAttempt,
  type ExplorationChoice,
  type Failure,
  type Phase,
  previousAttempt,
  reproduced,
  tested,
  triggeredBy,
} from './exploration/attempts.js'
import type { CompiledScenario, ExplorationSpec, ScenarioVariant } from './exploration-spec.js'

export {
  classify,
  type ExplorationAttempt,
  type ExplorationChoice,
} from './exploration/attempts.js'

const noRemoval = (indices: number[]): ScenarioVariant => ({ indices, removed: [] })
const shrinkPhase = (attempt: ExplorationAttempt) =>
  ['shrink', 'confirm-shrink'].includes(attempt.phase)

function* features(indices: number[]) {
  for (const [i, value] of indices.entries()) {
    yield `${i}:${value}`
    for (let j = i + 1; j < indices.length; j++) yield `${i}:${value},${j}:${indices[j]}`
  }
}

function observedFeatures(attempts: ExplorationAttempt[]) {
  return new Set(
    attempts.filter(tested).flatMap((attempt) => [...features(attempt.variant.indices)]),
  )
}

function gcd(dividend: bigint, divisor: bigint) {
  while (divisor) [dividend, divisor] = [divisor, dividend % divisor]
  return dividend
}

function nextVariant(
  scenario: CompiledScenario,
  seed: ExplorationSpec['seed'],
  attempts: ExplorationAttempt[],
) {
  const size = scenario.combinations
  const basis = digest(JSON.stringify([seed, scenario.id]))
  let ordinal = BigInt(`0x${basis.slice(0, 32)}`) % size
  let stride = BigInt(`0x${basis.slice(32)}`) % size
  while (gcd(stride, size) !== 1n) stride++

  const seen = new Set(attempts.filter(comparable).map(({ variant }) => variant.indices.join(',')))
  if (scenario.control) seen.add(scenario.control.join(','))
  if (BigInt(seen.size) === size) return undefined
  const covered = observedFeatures(attempts)
  const lengths = [...scenario.domains.values()].map((domain) => BigInt(domain.length))
  let best: ScenarioVariant | undefined
  let novelty = -1
  let inspected = 0
  for (
    let offset = 0n;
    offset < size && inspected < 12;
    offset++, ordinal = (ordinal + stride) % size
  ) {
    let number = ordinal
    const indices = lengths.map((length) => {
      const index = Number(number % length)
      number /= length
      return index
    })
    if (seen.has(indices.join(','))) continue
    inspected++
    let score = 0
    for (const feature of features(indices)) score += Number(!covered.has(feature))
    if (score > novelty) {
      best = noRemoval(indices)
      novelty = score
    }
  }
  return best ? { variant: best, novelty } : undefined
}

function* removals(scenario: CompiledScenario, { indices, removed }: ScenarioVariant) {
  const additions = scenario.steps.flatMap((step, index) =>
    step.removable && !removed.includes(index) ? [index] : [],
  )
  if (additions.length) yield { indices, removed: [...removed, ...additions].sort((a, b) => a - b) }
  for (const index of additions)
    yield { indices, removed: [...removed, index].sort((a, b) => a - b) }
}

function* smallerVariants(
  scenario: CompiledScenario,
  variant: ScenarioVariant,
): Generator<ScenarioVariant> {
  const { indices, removed } = variant
  const zero = indices.map(() => 0)
  if (indices.some(Boolean)) yield { indices: zero, removed }
  for (const [axis, value] of indices.entries()) {
    for (let i = 0; i < value; i++) yield { indices: indices.with(axis, i), removed }
  }
  yield* removals(scenario, variant)
}

function* untried(
  candidates: Iterable<ScenarioVariant>,
  records: ExplorationAttempt[],
  signature: string,
) {
  const variantKey = (variant: ScenarioVariant) => JSON.stringify(variant)
  const seen = new Set(
    records
      .filter((attempt) => attempt.focus === signature || attempt.phase === 'control')
      .map((attempt) => variantKey(attempt.variant)),
  )
  for (const variant of candidates) if (!seen.has(variantKey(variant))) yield variant
}

function findShrink(
  scenario: CompiledScenario,
  best: ExplorationAttempt,
  records: ExplorationAttempt[],
  signature: string,
) {
  for (const variant of untried(smallerVariants(scenario, best.variant), records, signature))
    return variant
  return undefined
}

function failureGroups(records: ExplorationAttempt[]) {
  const groups = new Map<string, (ExplorationAttempt & { failure: Failure })[]>()
  for (const initial of records) {
    if (initial.phase !== 'case' || !initial.failure) continue
    const signature = initial.failure.signature
    const group = groups.get(signature) ?? []
    group.push({ ...initial, failure: initial.failure })
    groups.set(signature, group)
  }
  return groups
}

function verifiedSample(
  attempts: ExplorationAttempt[],
  records: ExplorationAttempt[],
  signature: string,
) {
  return records.findLast(
    (entry) =>
      ['replay', 'confirm-shrink'].includes(entry.phase) &&
      entry.focus === signature &&
      reproduced(attempts, entry),
  )
}

type WorkBudget = Pick<BudgetRemaining, 'runs' | 'steps' | 'stop'>
interface ChoiceReason extends DecisionMetadata {
  tier: number
  reason: string
  count?: number
}

const stepCount = (scenario: CompiledScenario, variant: ScenarioVariant) =>
  scenario.steps.length + scenario.checks.length - variant.removed.length

function isBlocked(budget: WorkBudget, phase: Phase, steps: number) {
  // A reduction must leave enough budget to replay the smaller example.
  const reserve = phase === 'shrink' ? 2 : 1
  return budget.stop || budget.runs < reserve || budget.steps < reserve * steps
}

function choiceCollector(budget: WorkBudget) {
  const choices: ExplorationChoice[] = []
  const add = (
    scenario: CompiledScenario,
    phase: Phase,
    variant: ScenarioVariant,
    { tier, reason, ...extra }: ChoiceReason,
  ) => {
    const steps = stepCount(scenario, variant)
    const blocked = isBlocked(budget, phase, steps)
    choices.push({
      scenario: scenario.id,
      phase,
      variant,
      tier,
      priority: scenario.weight,
      reason,
      steps,
      blocked,
      ...extra,
    })
  }

  return { choices, add }
}

interface SearchContext {
  spec: ExplorationSpec
  attempts: ExplorationAttempt[]
  cases: number
  shrinkLeft: number
  add: ReturnType<typeof choiceCollector>['add']
}

function scenarioHistory(scenario: CompiledScenario, attempts: ExplorationAttempt[]) {
  const records = attempts.filter((attempt) => attempt.scenario === scenario.id)
  const control = records.find(({ phase }) => phase === 'control')

  const trigger = triggeredBy(scenario, attempts)
  return { scenario, records, control, trigger }
}

type ScenarioHistory = ReturnType<typeof scenarioHistory>

function unconfirmedShrink(records: ExplorationAttempt[], focus: string) {
  return records.findLast(
    (attempt) =>
      attempt.phase === 'shrink' &&
      attempt.focus === focus &&
      attempt.failure?.signature === focus &&
      !records.some((row) => row.replayOf === attempt.number),
  )
}

function addReplay(
  add: SearchContext['add'],
  { scenario, records }: ScenarioHistory,
  group: ExplorationAttempt[],
  focus: string,
) {
  const candidate = group.find(
    (candidate) => !records.some((attempt) => attempt.replayOf === candidate.number),
  )
  if (candidate)
    add(scenario, 'replay', candidate.variant, {
      tier: 8,
      reason: 'Conferir se a mesma asserção falha com os mesmos valores',
      focus,
      replayOf: candidate.number,
      evidence: candidate.run,
    })
}

function addFollowUps({ attempts, shrinkLeft, add }: SearchContext, history: ScenarioHistory) {
  const { scenario, records } = history
  for (const [focus, group] of failureGroups(records)) {
    const best = verifiedSample(attempts, records, focus)
    if (!best) {
      addReplay(add, history, group, focus)
      continue
    }
    const proposed = unconfirmedShrink(records, focus)
    if (shrinkLeft >= 1 && proposed) {
      add(scenario, 'confirm-shrink', proposed.variant, {
        tier: 7,
        reason: 'Confirmar os valores observados na reprodução reduzida',
        focus,
        replayOf: proposed.number,
        evidence: proposed.run,
      })
      continue
    }
    if (shrinkLeft < 2) continue
    const variant = findShrink(scenario, best, records, focus)
    if (variant)
      add(scenario, 'shrink', variant, {
        tier: 4,
        reason: 'Experimentar valores menores ou passos dispensáveis após replay',
        focus,
        evidence: best.run,
      })
  }
}

function addCase(
  { spec, add }: SearchContext,
  { scenario, records, trigger, control }: ScenarioHistory,
) {
  const count = records.filter(({ phase }) => phase === 'case').length
  const sample = nextVariant(scenario, spec.seed, records)
  if (!sample) return
  const tier = !count ? (trigger ? 6 : 5) : 3
  const reason =
    trigger && !count
      ? 'Seguir o gatilho observado'
      : !count
        ? 'Cobrir um cenário ainda sem amostra'
        : sample.novelty
          ? 'Cobrir valores ou pares ainda sem observação'
          : 'Testar outra combinação de valores'
  add(scenario, 'case', sample.variant, {
    tier,
    reason,
    novelty: sample.novelty,
    count,
    evidence: trigger?.run ?? control?.run,
  })
}

function addScenario(context: SearchContext, scenario: CompiledScenario) {
  const { spec, attempts, cases, add } = context
  const history = scenarioHistory(scenario, attempts)
  const { trigger, control } = history
  if (scenario.when && !trigger) return
  if (scenario.control && !control) {
    if (cases >= spec.maxCases) return
    add(scenario, 'control', noRemoval(scenario.control), {
      tier: trigger ? 6 : 5,
      reason: 'Verificar a asserção com o controle declarado',
      evidence: trigger?.run,
    })
    return
  }
  if (control && control.outcome !== 'passed') return

  if (scenario.repeatable) addFollowUps(context, history)
  if (cases < spec.maxCases) addCase(context, history)
}

function fittingRemoval(
  spec: ExplorationSpec,
  attempts: ExplorationAttempt[],
  budget: WorkBudget,
  { scenario: id, focus }: ExplorationChoice,
) {
  const scenario = spec.byId.get(id)
  if (!scenario || focus === undefined) return undefined
  const records = attempts.filter((attempt) => attempt.scenario === id)
  const best = verifiedSample(attempts, records, focus)
  if (!best) return undefined
  // Only removals of authorized steps from the confirmed sample, so long value domains stay unscanned.
  for (const variant of untried(removals(scenario, best.variant), records, focus)) {
    const steps = stepCount(scenario, variant)
    if (!isBlocked(budget, 'shrink', steps)) return { variant, steps }
  }
  return undefined
}

/** Offer a smaller reduction by removing steps when no ordinary choice fits the budget. */
function removalFallback(
  spec: ExplorationSpec,
  attempts: ExplorationAttempt[],
  budget: WorkBudget,
  choices: ExplorationChoice[],
): ExplorationChoice | undefined {
  // After a stop or with fewer than two runs no reduction can run, so skip the search.
  if (budget.stop || budget.runs < 2) return undefined
  for (const choice of choices) {
    if (choice.phase !== 'shrink') continue
    const removal = fittingRemoval(spec, attempts, budget, choice)
    if (removal)
      return {
        ...choice,
        ...removal,
        reason: 'Retirar passos dispensáveis porque a redução anterior não cabe no orçamento',
        blocked: false,
      }
  }
  return undefined
}

/** Rank feasible next steps from the campaign's observed attempts and budget. */
export function selectWork(
  spec: ExplorationSpec,
  attempts: ExplorationAttempt[],
  budget: WorkBudget,
) {
  const { choices, add } = choiceCollector(budget)
  const cases = attempts.filter(({ phase }) => phase === 'case').length
  const shrinkLeft = spec.maxShrinkRuns - attempts.filter(shrinkPhase).length

  const context = { spec, attempts, cases, shrinkLeft, add }
  for (const scenario of spec.scenarios) addScenario(context, scenario)
  // Stable sorting leaves exact ties in the order declared by the campaign.
  choices.sort(
    (a, b) =>
      b.tier - a.tier ||
      b.priority - a.priority ||
      (a.count ?? 0) - (b.count ?? 0) ||
      (b.novelty ?? 0) - (a.novelty ?? 0),
  )
  const selected = choices.find(({ blocked }) => !blocked)
  if (selected) return { choices, selected }
  const fallback = removalFallback(spec, attempts, budget, choices)
  if (fallback) choices.push(fallback)
  return { choices, selected: fallback }
}

function jsonCount(count: bigint) {
  return count <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(count) : count.toString()
}

function scenarioCoverage({ scenario, control, trigger, records }: ScenarioHistory) {
  const measured = records.filter(tested)
  return {
    scenario: scenario.id,
    possible: jsonCount(scenario.combinations),
    sampled: records.filter(comparable).length,
    observed: measured.length,
    checks: scenario.checks.map(({ id, kind }) => ({
      id,
      kind,
      passed: measured.filter(({ passed }) => passed?.includes(id)).length,
      failed: measured.filter(({ failure }) => failure?.check === id).length,
    })),
    control: control
      ? { run: control.run, outcome: control.outcome }
      : scenario.control
        ? { outcome: 'pending' }
        : null,
    gate: scenario.when ? { ...scenario.when, run: trigger?.run } : undefined,
  }
}

function scenarioDivergences(
  { scenario, records }: ScenarioHistory,
  attempts: ExplorationAttempt[],
) {
  const divergences = []
  for (const [signature, group] of failureGroups(records)) {
    const replay = records.find(
      (entry) =>
        entry.phase === 'replay' && entry.focus === signature && reproduced(attempts, entry),
    )
    const best = verifiedSample(attempts, records, signature)
    const first = group[0]
    if (!first) continue
    divergences.push({
      scenario: scenario.id,
      check: first.failure.check,
      status: replay ? 'reproduced' : 'unconfirmed',
      runs: group.map((entry) => entry.run),
      run: replay ? previousAttempt(attempts, replay.replayOf)?.run : first.run,
      replay: replay?.run,
      minimized:
        best?.phase === 'confirm-shrink'
          ? {
              run: previousAttempt(attempts, best.replayOf)?.run,
              replay: best.run,
              removedSteps: best.variant.removed.map((index) => index + 1),
              indices: best.variant.indices,
            }
          : undefined,
    })
  }

  return divergences
}

/** Summarize checked scenario coverage and confirmed divergences. */
export function summarize(spec: ExplorationSpec, attempts: ExplorationAttempt[]) {
  const coverage = []
  const divergences = []
  for (const scenario of spec.scenarios) {
    const history = scenarioHistory(scenario, attempts)
    coverage.push(scenarioCoverage(history))
    divergences.push(...scenarioDivergences(history, attempts))
  }
  return { coverage, divergences }
}
