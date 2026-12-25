import type { ExperimentResult, RunRecord } from '../../../src/contracts/planning.js'
import type { ExplorationAttempt } from '../../../src/modules/exploration-search.js'
import type { ExplorationSpec } from '../../../src/modules/exploration-spec.js'
import { load } from '../load.js'
import type { Area } from '../types.js'

type Search = typeof import('../../../src/modules/exploration-search.js')
type Spec = typeof import('../../../src/modules/exploration-spec.js')
type Product = { search: Search; spec: Spec }
type Values = Record<string, unknown>

interface Journey {
  id: string
  parameters: Record<string, unknown[]>
  /** The planted defect. Journeys without it are correct. */
  broken?: (values: Values) => boolean
}

const count = (size: number) => Array.from({ length: size }, (_, index) => index + 1)

const JOURNEYS: readonly Journey[] = [
  {
    id: 'shipping-limit',
    parameters: { subtotal: [250, 320, 150, 199, 201, 200] },
    broken: (v) => v['subtotal'] === 200,
  },
  {
    id: 'bulk-quantity',
    parameters: { quantity: [1, 2, 5, 10, 100] },
    broken: (v) => v['quantity'] === 100,
  },
  {
    id: 'coupon-and-payment',
    parameters: { coupon: ['none', 'ten', 'half'], payment: ['pix', 'card', 'slip'] },
    broken: (v) => v['coupon'] === 'half' && v['payment'] === 'slip',
  },
  {
    id: 'zone-and-weight',
    parameters: { zone: ['north', 'south', 'east'], weight: [1, 5, 30], express: [false, true] },
    broken: (v) => v['zone'] === 'north' && v['weight'] === 30,
  },
  { id: 'one-bad-month', parameters: { month: count(12) }, broken: (v) => v['month'] === 2 },
  {
    id: 'rare-installments',
    parameters: { installments: count(10), card: ['gold', 'basic'] },
    broken: (v) => v['installments'] === 7 && v['card'] === 'basic',
  },
  { id: 'profile-ok', parameters: { name: ['Ana', 'Bo', 'Cy'] } },
  { id: 'search-ok', parameters: { page: count(5), size: [10, 50] } },
  { id: 'cancel-ok', parameters: { reason: ['late', 'wrong', 'other'] } },
]

/** Fixed seeds, so one lucky order does not decide the reading. */
const SEEDS = Array.from({ length: 10 }, (_, index) => 'seed-' + (index + 1))
/** Executions available to each campaign: enough for replays, not for every combination. */
const RUNS = 40

function scenario({ id, parameters }: Journey) {
  return {
    id,
    title: id,
    source: 'Synthetic contract',
    expected: 'The answer follows the rule',
    alternative: 'The rule may have an exception',
    parameters,
    control: Object.fromEntries(Object.entries(parameters).map(([key, list]) => [key, list[0]])),
    steps: [
      {
        action: 'api',
        url: '/' + id,
        query: Object.fromEntries(Object.keys(parameters).map((key) => [key, { $param: key }])),
        saveAs: 'answer',
      },
    ],
    checks: [
      {
        id: 'rule',
        kind: 'property',
        operator: 'equals',
        actual: { ref: 'answer', path: ['body', 'ok'] },
        expected: true,
      },
    ],
  }
}

/** Run one selected action against the synthetic rules instead of a browser. */
function execute(
  { search, spec }: Product,
  campaign: ExplorationSpec,
  choice: NonNullable<ReturnType<Search['selectWork']>['selected']>,
  number: number,
): ExplorationAttempt {
  const compiled = campaign.byId.get(choice.scenario)!
  const plan = spec.compileCase(compiled, choice.variant)
  const values = spec.parametersFor(compiled, choice.variant.indices)
  const failed = JOURNEYS.find(({ id }) => id === choice.scenario)?.broken?.(values)
  const result: ExperimentResult = failed
    ? {
        status: 'failed',
        error: {
          step: plan.steps.length,
          action: 'assert',
          operator: 'equals',
          actual: false,
          expected: true,
          message: 'Rule broken',
        },
      }
    : {
        status: 'passed',
        observations: [{ step: plan.steps.length, action: 'assert', saveAs: 'rule' }],
      }
  const run: RunRecord = {
    id: 'E' + number,
    status: result.status,
    steps: plan.steps.length,
    checked: true,
  }
  return {
    number,
    run: run.id,
    scenario: choice.scenario,
    phase: choice.phase,
    variant: choice.variant,
    focus: choice.focus,
    replayOf: choice.replayOf,
    ...search.classify(compiled, plan, result, run),
  }
}

/** Journeys with a reproduced divergence, and journeys with any divergence at all. */
function explore(product: Product, seed: string) {
  const mission = { url: 'http://127.0.0.1:1/' }
  const campaign = product.spec.explorationSpec(
    // type rationale: the campaign only reads the candidates and the mission address.
    { state: { candidates: [] }, mission } as never,
    { seed, scenarios: JOURNEYS.map(scenario) },
    RUNS,
  )
  const attempts: ExplorationAttempt[] = []
  while (attempts.length < RUNS) {
    const budget = { runs: RUNS - attempts.length, steps: 1000, stop: false }
    const { selected } = product.search.selectWork(campaign, attempts, budget)
    if (!selected) break
    attempts.push(execute(product, campaign, selected, attempts.length + 1))
  }
  const { divergences } = product.search.summarize(campaign, attempts)
  return {
    proven: new Set(divergences.filter((d) => d.status === 'reproduced').map((d) => d.scenario)),
    reported: new Set(divergences.map((d) => d.scenario)),
  }
}

/** What the guided search finds with a fixed number of executions. */
export const exploration: Area = {
  name: 'Busca de defeitos',
  async cases(root) {
    const product = {
      search: await load<Search>(root, 'src/modules/exploration-search.ts'),
      spec: await load<Spec>(root, 'src/modules/exploration-spec.ts'),
    }
    return JOURNEYS.map(({ id, broken }) => ({
      id,
      defect: Boolean(broken),
      total: SEEDS.length,
      check: () =>
        SEEDS.filter((seed) => {
          const found = explore(product, seed)
          return broken ? found.proven.has(id) : !found.reported.has(id)
        }).length,
    }))
  },
}
