import { requireThat as check } from '../../../core/shared/assertions.js'
import { fields, list, oneOf } from '../input-fields.js'

const SOURCES = ['openapi', 'code'] as const
const SIDES = ['reference', 'defect', 'control'] as const
const OUTCOMES = ['detected', 'missed', 'wrong-effect', 'false-positive', 'incomplete'] as const
type Outcome = (typeof OUTCOMES)[number]
type Source = (typeof SOURCES)[number]

function label(value: unknown): string {
  check(
    typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/u.test(value),
    'Invalid pilot identifier',
  )
  return value
}

function unique<T>(items: T[], where: string) {
  check(new Set(items).size === items.length, 'Duplicate ' + where)
  return items
}

function product(value: unknown) {
  const row = fields(value, 'product', ['id', 'families'])
  const families = list(row.families, 'families', 100).map((item) => {
    const family = fields(item, 'family', ['id', 'effect', 'required'])
    const required = unique(list(family.required, 'required', 60).map(label), 'required check')
    const effect = label(family.effect)
    check(required.includes(effect), 'Expected effect must be required')
    return { id: label(family.id), effect, required }
  })
  check(families.length > 0, 'Empty pilot families')
  unique(
    families.map((item) => item.id),
    'family',
  )
  return { id: label(row.id), families }
}

type Family = ReturnType<typeof product>['families'][number]

function side(value: unknown) {
  const item = fields(value, 'run', ['id', 'side', 'revision', 'clean', 'checks', 'technical'])
  check(
    typeof item.clean === 'boolean' && typeof item.technical === 'boolean',
    'Expected clean and technical flags',
  )
  check(
    typeof item.revision === 'string' && /^[a-f0-9]{64}$/u.test(item.revision),
    'Expected frozen SHA-256',
  )
  const results = list(item.checks, 'checks', 60).map((entry) => {
    const result = fields(entry, 'comparison', ['id', 'passed'])
    check(typeof result.passed === 'boolean', 'Invalid comparison result')
    return { id: label(result.id), passed: result.passed }
  })
  unique(
    results.map((result) => result.id),
    'comparison',
  )
  return {
    id: label(item.id),
    side: oneOf(item.side, 'side', SIDES),
    revision: item.revision,
    clean: item.clean,
    technical: item.technical,
    results,
  }
}

type Side = ReturnType<typeof side>

function trial(value: unknown) {
  const item = fields(value, 'trial', [
    'product',
    'source',
    'generation',
    'family',
    'discovery',
    'runs',
  ])
  const runs = list(item.runs, 'runs', 3).map(side)
  unique(
    runs.map((run) => run.side),
    'trial side',
  )
  return {
    product: label(item.product),
    family: label(item.family),
    source: oneOf(item.source, 'source', SOURCES),
    generation: label(item.generation),
    discovery: oneOf(item.discovery, 'discovery', ['exact', 'partial', 'missing']),
    runs,
  }
}

type Trial = ReturnType<typeof trial>
type Slot = Pick<Trial, 'product' | 'source' | 'generation' | 'family'>

function key(slot: Slot) {
  return [slot.product, slot.source, slot.generation, slot.family].join(':')
}

function assessSide(run: Side, required: string[]) {
  const ids = new Set(run.results.map((result) => result.id))
  return (
    run.clean &&
    !run.technical &&
    ids.size === required.length &&
    required.every((id) => ids.has(id))
  )
}

function verdict(family: Family, runs: Side[]): Outcome {
  const defect = runs.find((run) => run.side === 'defect')
  if (!defect || runs.length !== 3) return 'incomplete'
  if (!runs.every((run) => run.revision === defect.revision && assessSide(run, family.required)))
    return 'incomplete'
  if (runs.some((run) => run !== defect && run.results.some((result) => !result.passed)))
    return 'false-positive'
  const failed = defect.results.filter((result) => !result.passed)
  if (!failed.length) return 'missed'
  return failed.some((result) => result.id === family.effect) ? 'detected' : 'wrong-effect'
}

function observe(slot: Slot, family: Family, pending: Map<string, Trial>) {
  const id = key(slot)
  const row = pending.get(id)
  pending.delete(id)
  const runs = row?.runs ?? []
  return {
    ...slot,
    discovery: row?.discovery ?? 'missing',
    outcome: verdict(family, runs),
    residueOrUnknown: runs.some((run) => !run.clean),
    technical: runs.some((run) => run.technical),
  }
}

function cohort(
  target: ReturnType<typeof product>,
  source: Source,
  generations: string[],
  pending: Map<string, Trial>,
) {
  const observations = generations.flatMap((generation) =>
    target.families.map((family) =>
      observe({ product: target.id, source, generation, family: family.id }, family, pending),
    ),
  )
  const counts = OUTCOMES.map((outcome): [Outcome, number] => [
    outcome,
    observations.filter((item) => item.outcome === outcome).length,
  ])
  return {
    product: target.id,
    source,
    expected: observations.length,
    exactDiscovery: observations.filter((item) => item.discovery === 'exact').length,
    detectedWithExactDiscovery: observations.filter(
      (item) => item.discovery === 'exact' && item.outcome === 'detected',
    ).length,
    outcomes: Object.fromEntries(counts),
    observations,
  }
}

/** Reconcile the predeclared grid and three-sided laboratory receipts without promoting coverage. */
export function assessPortability(value: unknown) {
  const input = fields(value, 'pilot', ['schema', 'products', 'generations', 'trials'])
  check(input.schema === 1, 'Invalid portability schema')
  const products = list(input.products, 'products', 20).map(product)
  const generations = unique(list(input.generations, 'generations', 10).map(label), 'generation')
  check(products.length > 0 && generations.length > 0, 'Empty pilot grid')
  unique(
    products.map((item) => item.id),
    'product',
  )
  const expected =
    products.reduce((sum, item) => sum + item.families.length, 0) *
    generations.length *
    SOURCES.length
  check(expected <= 2000, 'Pilot grid too large')
  const trials = list(input.trials, 'trials', expected).map(trial)
  unique(trials.map(key), 'pilot opportunity')
  unique(
    trials.flatMap((row) => row.runs.map((run) => run.id)),
    'pilot run',
  )
  const pending = new Map(trials.map((row) => [key(row), row]))
  const groups = products.flatMap((target) =>
    SOURCES.map((source) => cohort(target, source, generations, pending)),
  )
  check(!pending.size, 'Trial outside pilot grid')
  return {
    schema: 1,
    kind: 'api-portability',
    acceptance: 'not-granted',
    expected,
    received: trials.length,
    groups,
  }
}
