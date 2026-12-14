import { requireThat as check } from '../../core/shared/assertions.js'
import type { RunContext } from '../../core/types.js'
import type { DatabaseReader } from '../../tools/browser.js'
import { isRecord } from '../../tools/browser-values.js'
import {
  checkShape,
  checkText,
  comparisonDatabases,
  type ComparisonPrecondition,
  type ComparisonStep,
  type ComparisonTargets,
  comparisonTargets,
  type ComparisonViewport,
  comparisonViewports,
  prepareSteps,
  validateCompareSteps,
  validateVersionCheck,
} from '../compare-scope.js'
import { databaseReader } from '../database.js'
import { verified } from '../investigation.js'
import { validateFixture } from '../lifecycle-regression.js'
import { remaining } from '../planning.js'
import { validateChecks, validatePreconditions } from './checks.js'

const experimentId = /^E[1-9]\d*$/
const sides = ['baseline', 'candidate'] as const
type Side = (typeof sides)[number]

interface ReplaySource {
  id: string
  planHash: string
  resultHash: string
}

interface ComparisonFixture {
  id: string
  setup: string
  synthetic: true
  isolated: true
  preconditions: ComparisonPrecondition[]
}

type PreparedReplay = ReturnType<typeof prepareSteps>
export type ReplayTask = PreparedReplay & {
  side: Side
  attempt: number
  viewport: ComparisonViewport
  version: string
  url: string
}
export type ReplayReaders = Partial<Record<Side, DatabaseReader | undefined>>

export interface ComparisonRequest extends ComparisonTargets {
  schema: number
  id: string
  fixture: ComparisonFixture
  source?: string | undefined
  replay?: ReplaySource | undefined
  steps: PreparedReplay['steps']
  viewports: ComparisonViewport[]
  checks: ReturnType<typeof validateChecks>
  repeats: number
  versionCheck: ReturnType<typeof validateVersionCheck>
}

function sourcePlan(
  ctx: RunContext,
  input: Record<string, unknown>,
): { steps: unknown; source?: unknown; replay?: ReplaySource } {
  if (input.replay === undefined) return { steps: input.steps }
  check(
    input.steps === undefined &&
      typeof input.replay === 'string' &&
      experimentId.test(input.replay),
    'Use steps ou o ID de um replay local',
  )
  const run = ctx.state.runs.find((row) => row.id === input.replay)
  check(
    run?.planHash && run.resultHash && ['passed', 'failed'].includes(run.status),
    'O replay exige um experimento local com plano e resultado concluídos',
  )
  const plan = verified(ctx.dir, run, 'plan')
  const result = verified(ctx.dir, run, 'result')
  check(
    result.status === run.status && Array.isArray(plan.steps) && run.steps === plan.steps.length,
    'O replay tem metadados incompatíveis com a evidência',
  )
  return {
    steps: plan.steps,
    source: plan.source,
    replay: { id: run.id, planHash: run.planHash, resultHash: run.resultHash },
  }
}

function chooseFixture(
  raw: unknown,
  planSteps: ComparisonStep[],
  grant: unknown,
): ComparisonFixture {
  checkShape(raw, ['id', 'setup', 'synthetic', 'isolated', 'preconditions'], 'fixture')
  const fixtureInput = {
    id: checkText(raw.id, 'fixture.id', 180),
    setup: checkText(raw.setup, 'fixture.setup'),
    synthetic: raw.synthetic,
    isolated: raw.isolated,
    preconditions: validatePreconditions(raw.preconditions ?? [], planSteps),
  }
  check(
    fixtureInput.synthetic === true && fixtureInput.isolated === true,
    'Confirme massa sintética e isolada para as duas versões',
  )
  const fixture: ComparisonFixture = { ...fixtureInput, synthetic: true, isolated: true }
  const allowedFixtures = isRecord(grant) ? grant.fixtures : undefined
  if (allowedFixtures !== undefined)
    check(
      Array.isArray(allowedFixtures) && allowedFixtures.includes(fixture.id),
      'Massa fora do escopo da missão',
    )
  return fixture
}

async function databaseReaders(
  ctx: RunContext,
  targets: ComparisonTargets,
  planSteps: ComparisonStep[],
): Promise<ReplayReaders> {
  const databases = await comparisonDatabases(
    ctx,
    targets,
    planSteps.some((step) => step.action === 'database'),
  )
  const readers: ReplayReaders = {}
  for (const side of sides) {
    const path = databases[side]
    if (path)
      readers[side] = databaseReader({
        ...ctx,
        mission: { ...ctx.mission, database: { ...ctx.mission.database, path } },
      })
  }
  return readers
}

function replayTasks(request: ComparisonRequest, baseline: URL) {
  const { steps: planSteps, viewports, repeats, versionCheck, fixture } = request
  return viewports.map((viewport) => ({
    viewport,
    runs: Array.from({ length: repeats }, (_, i) => {
      const order = i % 2 ? [...sides].reverse() : sides
      return order.map((side) => ({
        side,
        attempt: i + 1,
        viewport,
        ...request[side],
        ...prepareSteps(
          planSteps,
          baseline,
          request[side],
          viewport,
          versionCheck,
          fixture.preconditions,
        ),
      }))
    }).flat(),
  }))
}

function resolveRequest(
  ctx: RunContext,
  id: string,
  input: Record<string, unknown>,
): ComparisonRequest {
  validateFixture(input)
  const targets = comparisonTargets(ctx.mission, input.candidate)
  const baseline = new URL(targets.baseline.url)
  const plan = sourcePlan(ctx, input)
  const planSteps = plan.steps
  validateCompareSteps(planSteps, baseline)
  const assertionSource = input.source ?? plan.source
  if (assertionSource !== undefined) checkText(assertionSource, 'source')
  const source = typeof assertionSource === 'string' ? assertionSource : undefined
  const repeats = input.repeats ?? 2
  check(
    typeof repeats === 'number' && Number.isInteger(repeats) && repeats >= 2 && repeats <= 5,
    'Use de duas a cinco repetições por versão e viewport',
  )
  const grant: unknown = ctx.mission.comparison
  const fixture = chooseFixture(input.fixture, planSteps, grant)
  const checks = validateChecks(input.checks, planSteps, repeats)
  const viewports = comparisonViewports(input.viewports, planSteps)
  const versionCheck = validateVersionCheck(
    isRecord(grant) ? grant.versionCheck : undefined,
    baseline,
  )
  return {
    schema: 1,
    id,
    ...targets,
    fixture,
    source,
    replay: plan.replay,
    steps: planSteps,
    viewports,
    checks,
    repeats,
    versionCheck,
  }
}

/** Prepare both sides before writing any session artifacts or starting an execution. */
export async function prepareComparison(
  ctx: RunContext,
  id: string,
  input: Record<string, unknown>,
) {
  const budget = remaining(ctx)
  check(!budget.stop, 'Sessão fechada ou orçamento esgotado')
  const request = resolveRequest(ctx, id, input)
  const readers = await databaseReaders(ctx, request, request.steps)
  const tasks = replayTasks(request, new URL(request.baseline.url))
  const executions = tasks.flatMap((view) => view.runs)
  check(
    executions.length <= budget.runs &&
      executions.reduce((count, run) => count + run.steps.length, 0) <= budget.steps,
    'Orçamento insuficiente para comparar e repetir as duas versões',
  )

  return { request, tasks, readers }
}

export type PreparedComparison = Awaited<ReturnType<typeof prepareComparison>>
