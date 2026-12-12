import { digest } from '../core/store.mjs'
import { canonical } from './exploration-spec.mjs'

const noRemoval = (indices) => ({ indices, removed: [] })
const comparable = (attempt) => ['case', 'control'].includes(attempt.phase)
const tested = (attempt) => comparable(attempt) && ['passed', 'failed'].includes(attempt.outcome)
const shrinkPhase = (attempt) => ['shrink', 'confirm-shrink'].includes(attempt.phase)
const checkKey = (entry) => entry.failure?.signature

function mismatch(actual, expected) {
  if (typeof actual === 'number' && typeof expected === 'number') return Math.sign(actual - expected)
  if (Array.isArray(actual) && Array.isArray(expected)) return `array:${Math.sign(actual.length - expected.length)}`
  const type = (value) => value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value
  return [type(actual), type(expected)]
}

export function classify(scenario, plan, result, run) {
  const passed = result.observations?.filter(({ action, saveAs }) => action === 'assert' && scenario.checkIds.has(saveAs))
    .map(({ saveAs }) => saveAs) ?? []
  if (result.status === 'passed' && passed.length === scenario.checks.length) return { outcome: 'passed', passed }
  const step = plan.steps[result.error?.step - 1]
  const id = step?.saveAs
  if (result.unsettledNetwork?.length) {
    return { outcome: 'error', passed, error: result.unsettledNetwork[0].message }
  }
  if (result.status !== 'failed' || !run.checked || !scenario.checkIds.has(id)) {
    const prerequisite = result.status === 'failed' ? 'Pré-condição do cenário não satisfeita' : undefined
    return { outcome: 'error', passed, error: prerequisite ?? result.error?.message ?? result.message ?? 'Execução incompleta' }
  }
  const { operator, actual, expected } = result.error
  return {
    outcome: 'failed', passed,
    failure: {
      check: id, operator,
      signature: digest(JSON.stringify([id, operator, mismatch(actual, expected)])),
      evidence: digest(JSON.stringify(canonical([id, operator, actual, expected]))),
    },
  }
}

export function reproduced(attempts, confirmation) {
  const prior = attempts[confirmation.replayOf - 1]
  return prior?.failure && prior.failure.evidence === confirmation.failure?.evidence
}

function* features(indices) {
  for (const [i, value] of indices.entries()) {
    yield `${i}:${value}`
    for (let j = i + 1; j < indices.length; j++) yield `${i}:${value},${j}:${indices[j]}`
  }
}

function observedFeatures(attempts) {
  return new Set(attempts.filter(tested).flatMap((attempt) => [...features(attempt.variant.indices)]))
}

function gcd(a, b) {
  while (b) [a, b] = [b, a % b]
  return a
}

function nextVariant(scenario, seed, attempts) {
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
  let best
  let novelty = -1
  let inspected = 0
  for (let offset = 0n; offset < size && inspected < 12; offset++, ordinal = (ordinal + stride) % size) {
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
  return { variant: best, novelty }
}

function triggeredBy({ when }, attempts) {
  if (!when) return undefined
  return attempts.find((attempt) => {
    if (when.scenario !== attempt.scenario) return false
    const original = attempts[attempt.replayOf - 1]
    const hasCheck = !when.check || attempt.failure?.check === when.check || original?.failure?.check === when.check
    if (when.outcome === 'reproduced') return hasCheck && attempt.phase === 'replay' && reproduced(attempts, attempt)
    if (when.outcome === 'inconclusive') {
      return hasCheck && ((attempt.phase === 'replay' && !reproduced(attempts, attempt)) ||
        (attempt.phase === 'control' && attempt.outcome !== 'passed'))
    }
    if (when.outcome === 'error') return comparable(attempt) && ['error', 'interrupted'].includes(attempt.outcome)
    if (when.outcome === 'passed') return attempt.phase === 'case' && attempt.outcome === 'passed' && (!when.check || attempt.passed.includes(when.check))
    return hasCheck && attempt.phase === 'case' && attempt.outcome === 'failed'
  })
}

function* smallerVariants(scenario, { indices, removed }) {
  const zero = indices.map(() => 0)
  if (indices.some(Boolean)) yield { indices: zero, removed }
  for (const [axis, value] of indices.entries()) {
    for (let i = 0; i < value; i++) yield { indices: indices.with(axis, i), removed }
  }
  const additions = scenario.steps.flatMap((step, index) => step.removable && !removed.includes(index) ? [index] : [])
  if (additions.length) yield { indices, removed: [...removed, ...additions].sort((a, b) => a - b) }
  for (const index of additions) yield { indices, removed: [...removed, index].sort((a, b) => a - b) }
}

function findShrink(scenario, best, records, signature) {
  const variantKey = (variant) => JSON.stringify(variant)
  const seen = new Set(records.filter((attempt) => attempt.focus === signature || attempt.phase === 'control')
    .map((attempt) => variantKey(attempt.variant)))
  for (const variant of smallerVariants(scenario, best.variant)) {
    if (!seen.has(variantKey(variant))) return variant
  }
  return undefined
}

function failureGroups(records) {
  const groups = new Map()
  for (const initial of records.filter((attempt) => attempt.phase === 'case' && attempt.failure)) {
    const signature = checkKey(initial)
    const group = groups.get(signature) ?? []
    group.push(initial)
    groups.set(signature, group)
  }
  return groups
}

function verifiedSample(attempts, records, signature) {
  return records.findLast((entry) => ['replay', 'confirm-shrink'].includes(entry.phase) &&
    entry.focus === signature && reproduced(attempts, entry))
}

export function selectWork(spec, attempts, budget) {
  const choices = []
  const cases = attempts.filter(({ phase }) => phase === 'case').length
  const shrinkLeft = spec.maxShrinkRuns - attempts.filter(shrinkPhase).length
  const add = (scenario, phase, variant, tier, reason, extra = {}) => {
    const steps = scenario.steps.length + scenario.checks.length - variant.removed.length
    const reserve = phase === 'shrink' ? 2 : 1
    const blocked = budget.stop || budget.runs < reserve || budget.steps < reserve * steps
    choices.push({ scenario: scenario.id, phase, variant, tier, priority: scenario.weight, reason, steps, blocked, ...extra })
  }

  for (const scenario of spec.scenarios) {
    const trigger = triggeredBy(scenario, attempts)
    if (scenario.when && !trigger) continue
    const records = attempts.filter((attempt) => attempt.scenario === scenario.id)
    const control = records.find(({ phase }) => phase === 'control')
    const count = records.filter(({ phase }) => phase === 'case').length
    if (scenario.control && !control) {
      if (cases < spec.maxCases) add(scenario, 'control', noRemoval(scenario.control), trigger ? 6 : 5, 'Verificar a asserção com o controle declarado', { evidence: trigger?.run })
      continue
    }
    if (control && control.outcome !== 'passed') continue

    if (scenario.repeatable) {
      for (const [focus, group] of failureGroups(records)) {
        const best = verifiedSample(attempts, records, focus)
        if (!best) {
          const candidate = group.find((candidate) => !records.some((attempt) => attempt.replayOf === candidate.number))
          if (candidate) add(scenario, 'replay', candidate.variant, 8, 'Conferir se a mesma asserção falha com os mesmos valores', { focus, replayOf: candidate.number, evidence: candidate.run })
          continue
        }
        const proposed = records.findLast((attempt) => attempt.phase === 'shrink' && attempt.focus === focus &&
          checkKey(attempt) === focus && !records.some((row) => row.replayOf === attempt.number))
        if (shrinkLeft >= 1 && proposed) {
          add(scenario, 'confirm-shrink', proposed.variant, 7, 'Confirmar os valores observados na reprodução reduzida', { focus, replayOf: proposed.number, evidence: proposed.run })
          continue
        }
        if (shrinkLeft >= 2) {
          const variant = findShrink(scenario, best, records, focus)
          if (variant) add(scenario, 'shrink', variant, 4, 'Experimentar valores menores ou passos dispensáveis após replay', { focus, evidence: best.run })
        }
      }
    }

    if (cases < spec.maxCases) {
      const sample = nextVariant(scenario, spec.seed, records)
      if (sample) {
        const tier = !count ? (trigger ? 6 : 5) : 3
        const reason = trigger && !count ? 'Seguir o gatilho observado' : !count ? 'Cobrir um cenário ainda sem amostra' :
          sample.novelty ? 'Cobrir valores ou pares ainda sem observação' : 'Testar outra combinação de valores'
        add(scenario, 'case', sample.variant, tier, reason, { novelty: sample.novelty, count, evidence: trigger?.run ?? control?.run })
      }
    }
  }

  choices.sort((a, b) => b.tier - a.tier || b.priority - a.priority || (a.count ?? 0) - (b.count ?? 0) ||
    (b.novelty ?? 0) - (a.novelty ?? 0))
  return { choices, selected: choices.find(({ blocked }) => !blocked) }
}

function jsonCount(count) {
  return count <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(count) : count.toString()
}

export function summarize(spec, attempts) {
  const coverage = []
  const divergences = []
  for (const scenario of spec.scenarios) {
    const records = attempts.filter((attempt) => attempt.scenario === scenario.id)
    const control = records.find(({ phase }) => phase === 'control')
    const trigger = triggeredBy(scenario, attempts)
    const measured = records.filter(tested)
    coverage.push({
      scenario: scenario.id, possible: jsonCount(scenario.combinations), sampled: records.filter(comparable).length,
      observed: measured.length,
      checks: scenario.checks.map(({ id, kind }) => ({
        id, kind, passed: measured.filter(({ passed }) => passed.includes(id)).length,
        failed: measured.filter(({ failure }) => failure?.check === id).length,
      })),
      control: control ? { run: control.run, outcome: control.outcome } : scenario.control ? { outcome: 'pending' } : null,
      gate: scenario.when ? { ...scenario.when, run: trigger?.run } : undefined,
    })
    for (const [signature, group] of failureGroups(records)) {
      const replay = records.find((entry) => entry.phase === 'replay' && entry.focus === signature && reproduced(attempts, entry))
      const best = verifiedSample(attempts, records, signature)
      const first = group[0]
      divergences.push({
        scenario: scenario.id, check: first.failure.check, status: replay ? 'reproduced' : 'unconfirmed',
        runs: group.map((entry) => entry.run),
        run: replay ? attempts[replay.replayOf - 1].run : first.run, replay: replay?.run,
        minimized: best?.phase === 'confirm-shrink' ? {
          run: attempts[best.replayOf - 1].run, replay: best.run,
          removedSteps: best.variant.removed.map((index) => index + 1), indices: best.variant.indices,
        } : undefined,
      })
    }
  }
  return { coverage, divergences }
}
