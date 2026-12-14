import { existsSync } from 'node:fs'
import { join } from 'node:path'

import { read, save } from '../core/persistence/json.js'
import { policy } from '../core/policy.js'
import { requireThat as check } from '../core/shared/assertions.js'
import { now } from '../core/shared/clock.js'
import type { RunContext } from '../core/types.js'
import { runExperiment } from '../tools/browser.js'
import type { ExplorationAttempt, ExplorationChoice } from './exploration-search.js'
import { classify, selectWork, summarize } from './exploration-search.js'
import {
  compileCase,
  type ExplorationSpec,
  explorationSpec,
  parametersFor,
} from './exploration-spec.js'
import { experiment, verified } from './investigation.js'
import { remaining } from './planning.js'

interface CampaignAttempt extends ExplorationAttempt {
  reason: string
  priority: number
  nextRun: string
  at: string
  parameters: Record<string, unknown>
  alternatives: ReturnType<typeof alternative>[]
}

interface Campaign extends Partial<ReturnType<typeof summarize>> {
  id: string
  seed: ExplorationSpec['seed']
  started: string
  attempts: CampaignAttempt[]
  pending?: ReturnType<typeof alternative>[]
}

interface ExplorationLedger {
  schema: number
  campaigns: Campaign[]
}

function finish(
  ctx: RunContext,
  spec: ExplorationSpec,
  attempts: CampaignAttempt[],
  entry: CampaignAttempt,
) {
  const run = ctx.state.runs.find(({ id }) => id === entry.nextRun)
  if (!run) {
    Object.assign(entry, {
      outcome: 'interrupted',
      error: 'Execução não chegou a registrar um plano',
    })
    return
  }
  const plan = verified(ctx.dir, run, 'plan')
  const replay = entry.replayOf === undefined ? undefined : attempts[entry.replayOf - 1]
  const matches = replay
    ? run.replayOf === replay.run
    : plan.exploration?.campaign === spec.id && plan.exploration?.decision === entry.number
  if (!matches) {
    Object.assign(entry, {
      outcome: 'interrupted',
      error: 'A decisão foi interrompida antes de registrar o plano',
    })
    return
  }
  entry.run = run.id
  if (!run.resultHash) {
    Object.assign(entry, { outcome: 'interrupted', error: 'Execução sem resultado selado' })
    return
  }
  const scenario = spec.byId.get(entry.scenario)
  check(scenario, 'Cenário ausente da campanha')
  Object.assign(entry, classify(scenario, plan, verified(ctx.dir, run, 'result'), run))
}

function alternative({
  scenario,
  phase,
  reason,
  blocked,
  priority,
  steps,
  evidence,
  novelty,
}: ExplorationChoice) {
  return {
    scenario,
    phase,
    reason,
    priority,
    steps,
    evidence,
    novelty,
    deferred: blocked
      ? 'Orçamento insuficiente para esta execução'
      : 'Prioridade inferior ou desempate pela ordem declarada',
  }
}

function openCampaign(ctx: RunContext, spec: ExplorationSpec) {
  const file = join(ctx.dir, 'exploration.json')
  const ledger: ExplorationLedger = existsSync(file)
    ? read<ExplorationLedger>(file)
    : { schema: 1, campaigns: [] }
  let campaign = ledger.campaigns.find(({ id }) => id === spec.id)
  if (!campaign) {
    campaign = { id: spec.id, seed: spec.seed, started: now(), attempts: [] }
    ledger.campaigns.push(campaign)
  }
  const { attempts } = campaign
  const pending = attempts.at(-1)
  if (pending?.outcome === 'pending') {
    finish(ctx, spec, attempts, pending)
    save(file, ledger)
  }

  return { ctx, spec, ledger, file, campaign, attempts }
}

type Session = ReturnType<typeof openCampaign>
function prepareAttempt(
  { ctx, spec, attempts }: Session,
  selected: ExplorationChoice,
  choices: ExplorationChoice[],
) {
  const {
    scenario: id,
    phase,
    variant,
    reason,
    evidence,
    priority,
    novelty,
    focus,
    replayOf,
  } = selected
  const scenario = spec.byId.get(id)
  check(scenario, 'Cenário ausente da campanha')
  const entry: CampaignAttempt = {
    number: attempts.length + 1,
    scenario: id,
    phase,
    variant,
    parameters: parametersFor(scenario, variant.indices),
    reason,
    evidence,
    priority,
    novelty,
    focus,
    replayOf,
    alternatives: choices.filter((choice) => choice !== selected).map(alternative),
    nextRun: `E${ctx.state.runs.length + 1}`,
    outcome: 'pending',
    at: now(),
  }
  const replay = replayOf ? attempts[replayOf - 1]?.run : undefined
  check(!replayOf || replay, 'Execução ausente da campanha')
  const plan = replay
    ? { replay }
    : {
        ...compileCase(scenario, variant),
        exploration: { campaign: spec.id, decision: entry.number },
      }

  return { entry, plan }
}

async function runAttempt(
  session: Session,
  selected: ExplorationChoice,
  choices: ExplorationChoice[],
) {
  const { ctx, spec, attempts, file, ledger } = session
  const { entry, plan } = prepareAttempt(session, selected, choices)
  // Persist the pending decision before execution so a resumed campaign can reconcile it.
  attempts.push(entry)
  save(file, ledger)
  try {
    await experiment(ctx, plan, runExperiment)
  } catch (error) {
    if (
      !(error instanceof Error) ||
      error.message !== 'Sessão fechada ou orçamento esgotado' ||
      !remaining(ctx).stop
    )
      throw error
  }
  finish(ctx, spec, attempts, entry)
  save(file, ledger)
}

async function runCampaign(session: Session) {
  const { ctx, spec, attempts } = session
  for (;;) {
    const budget = remaining(ctx)
    const { selected, choices } = selectWork(spec, attempts, budget)
    if (!selected) return { budget, pendingChoices: choices }
    await runAttempt(session, selected, choices)
  }
}

/** Execute or resume a campaign within the mission's limits. */
export async function explore(ctx: RunContext, input: unknown) {
  const limit = policy(ctx.mission)
  check(!ctx.state.closed, 'Sessão encerrada')
  const spec = explorationSpec(ctx, input, limit.maxRuns)

  const session = openCampaign(ctx, spec)
  const { attempts, campaign, file, ledger } = session
  const { budget, pendingChoices } = await runCampaign(session)
  const { coverage, divergences } = summarize(spec, attempts)
  const stop =
    budget.stop || pendingChoices.length
      ? 'budget'
      : attempts.filter(({ phase }) => phase === 'case').length >= spec.maxCases
        ? 'case-limit'
        : 'completed'
  Object.assign(campaign, {
    stop,
    updated: now(),
    coverage,
    divergences,
    pending: pendingChoices.map(alternative),
  })
  save(file, ledger)
  ctx.state.exploration = {
    id: spec.id,
    stop,
    attempts: attempts.length,
    divergences: divergences.length,
    reproduced: divergences.filter(({ status }) => status === 'reproduced').length,
  }
  return {
    id: spec.id,
    seed: spec.seed,
    stop,
    coverage,
    divergences,
    decisions: attempts,
    pending: campaign.pending,
    budget,
  }
}
