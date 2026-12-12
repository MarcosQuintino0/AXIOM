import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { now, read, save, requireThat as check } from '../core/store.mjs'
import { policy } from '../core/policy.mjs'
import { experiment, verified } from './investigation.mjs'
import { remaining } from './planning.mjs'
import { runExperiment } from '../tools/browser.mjs'
import { classify, selectWork, summarize } from './exploration-search.mjs'
import { compileCase, explorationSpec, parametersFor } from './exploration-spec.mjs'

function finish(ctx, spec, attempts, entry) {
  const run = ctx.state.runs.find(({ id }) => id === entry.nextRun)
  if (!run) {
    Object.assign(entry, { outcome: 'interrupted', error: 'Execução não chegou a registrar um plano' })
    return
  }
  const plan = verified(ctx.dir, run, 'plan')
  const replay = attempts[entry.replayOf - 1]
  const matches = replay ? run.replayOf === replay.run :
    plan.exploration?.campaign === spec.id && plan.exploration?.decision === entry.number
  if (!matches) {
    Object.assign(entry, { outcome: 'interrupted', error: 'A decisão foi interrompida antes de registrar o plano' })
    return
  }
  entry.run = run.id
  if (!run.resultHash) {
    Object.assign(entry, { outcome: 'interrupted', error: 'Execução sem resultado selado' })
    return
  }
  Object.assign(entry, classify(spec.byId.get(entry.scenario), plan, verified(ctx.dir, run, 'result'), run))
}

function alternative({ scenario, phase, reason, blocked, priority, steps, evidence, novelty }) {
  return {
    scenario, phase, reason, priority, steps, evidence, novelty,
    deferred: blocked ? 'Orçamento insuficiente para esta execução' : 'Prioridade inferior ou desempate pela ordem declarada',
  }
}

export async function explore(ctx, input) {
  const limit = policy(ctx.mission)
  check(!ctx.state.closed, 'Sessão encerrada')
  const spec = explorationSpec(ctx, input, limit.maxRuns)
  const file = join(ctx.dir, 'exploration.json')
  const ledger = existsSync(file) ? read(file) : { schema: 1, campaigns: [] }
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

  let budget, pendingChoices
  for (;;) {
    budget = remaining(ctx)
    const { selected, choices } = selectWork(spec, attempts, budget)
    pendingChoices = choices
    if (!selected) break
    const { scenario: id, phase, variant, reason, evidence, priority, novelty, focus, replayOf } = selected
    const scenario = spec.byId.get(id)
    const entry = {
      number: attempts.length + 1, scenario: id, phase, variant, parameters: parametersFor(scenario, variant.indices),
      reason, evidence, priority, novelty, focus, replayOf, alternatives: choices.filter((choice) => choice !== selected).map(alternative),
      nextRun: `E${ctx.state.runs.length + 1}`, outcome: 'pending', at: now(),
    }
    const plan = replayOf
      ? { replay: attempts[replayOf - 1].run }
      : { ...compileCase(scenario, variant), exploration: { campaign: spec.id, decision: entry.number } }
    attempts.push(entry)
    save(file, ledger)
    try {
      await experiment(ctx, plan, runExperiment)
    } catch (error) {
      if (error.message !== 'Sessão fechada ou orçamento esgotado' || !remaining(ctx).stop) throw error
    }
    finish(ctx, spec, attempts, entry)
    save(file, ledger)
  }

  const { coverage, divergences } = summarize(spec, attempts)
  const stop = budget.stop || pendingChoices.length ? 'budget' :
    attempts.filter(({ phase }) => phase === 'case').length >= spec.maxCases ? 'case-limit' : 'completed'
  Object.assign(campaign, { stop, updated: now(), coverage, divergences, pending: pendingChoices.map(alternative) })
  save(file, ledger)
  ctx.state.exploration = {
    id: spec.id, stop, attempts: attempts.length, divergences: divergences.length,
    reproduced: divergences.filter(({ status }) => status === 'reproduced').length,
  }
  return { id: spec.id, seed: spec.seed, stop, coverage, divergences, decisions: attempts, pending: campaign.pending, budget }
}
