import { join } from 'node:path'

import { policy } from '../core/policy.js'
import { withRun } from '../core/session/transaction.js'
import { requireThat } from '../core/shared/assertions.js'
import type { RunContext } from '../core/types.js'
import { snapshot, watch } from '../modules/dashboard.js'
import { dispatch } from '../modules/dispatch.js'
import type { IntelligenceCommand } from '../modules/intelligence.js'
import { close, verified } from '../modules/investigation.js'
import { recall, remember } from '../modules/library.js'
import { account, schedule } from '../modules/planning.js'
import { release } from '../modules/release.js'
import { exportKnowledge, handoff, review } from '../modules/review.js'
import { evidenceSummary, pulse, team } from '../modules/team.js'
import { witnesses } from '../modules/witnesses.js'
import { analyzeImpact, collectContext, readSource } from './context.js'
import { briefing, missionDetails, orientation } from './documentation.js'
import { preflightCommand, replayCommand, runCommand } from './execution.js'
import { readBody } from './input.js'
import { planCommand } from './planning.js'

type WorkspaceCommand = (
  context: RunContext,
  argument: string | undefined,
  detail: string | undefined,
  budget: ReturnType<typeof policy>,
) => unknown

const workspaceCommands: Readonly<Record<string, WorkspaceCommand>> = {
  orient: ({ mission }, _argument, _detail, budget) => orientation(mission, budget),
  mission: ({ mission }, _argument, _detail, budget) => missionDetails(mission, budget),
  brief: ({ mission }, _argument, _detail, budget) => briefing(mission, budget),
  status: ({ state }) => state,
  read: readSource,
  context: collectContext,
  impact: analyzeImpact,
  pulse,
  digest: (context, id) => (id ? evidenceSummary(context, id) : witnesses(context)),
  team: async (context, file) => {
    const { runExperiment } = await import('../tools/browser.js')
    return team(context, readBody<Parameters<typeof team>[1]>(file), runExperiment)
  },
  explore: async (context, file) => {
    const { explore } = await import('../modules/exploration.js')
    return explore(context, readBody(file))
  },
  compare: async (context, file) => {
    const { compare } = await import('../modules/compare.js')
    return compare(context, file ? readBody(file) : {})
  },
  graph: intelligenceCommand('graph'),
  predict: intelligenceCommand('predict'),
  diagnose: intelligenceCommand('diagnose'),
  learn: improvementCommand('learn'),
  evaluate: improvementCommand('evaluate'),
  cost: async (context) => {
    const { cost } = await import('../modules/metrics.js')
    return cost(context)
  },
  dashboard: snapshot,
  watch: async ({ root }) => (await watch(root)).url,
  remember: (context, file) => remember(context, readBody(file)),
  recall,
  usage: (context, file) => account(context, readBody(file)),
  release: (context, file) => release(context, file ? readBody(file) : {}),
  suite: async (context, file) => {
    const { suite } = await import('../modules/suite.js')
    return suite(context, file ? readBody(file) : {})
  },
  bug: lifecycleCommand('bug'),
  retest: lifecycleCommand('retest'),
  automate: lifecycleCommand('automate'),
  plan: planCommand,
  next: schedule,
  map: async (context, file) => {
    const { coverageMap } = await import('../modules/coverage.js')
    return coverageMap(context, readBody(file))
  },
  critic: async (context) => {
    const { critic } = await import('../modules/coverage.js')
    return critic(context)
  },
  dispatch: async (context, file) => {
    const { runExperiment } = await import('../tools/browser.js')
    return dispatch(context, readBody(file), runExperiment)
  },
  handoff: (context, id) => handoff(context, id ?? ''),
  review: (context, file) => review(context, readBody(file)),
  knowledge: (context, file) => exportKnowledge(context, readBody(file)),
  preflight: preflightCommand,
  run: runCommand,
  replay: replayCommand,
  evidence: readEvidence,
  close: closeCommand,
}

function intelligenceCommand(command: IntelligenceCommand): WorkspaceCommand {
  return async (context, file) => {
    const { intelligence } = await import('../modules/intelligence.js')
    return intelligence(context, command, file ? readBody(file) : {})
  }
}

function improvementCommand(command: 'learn' | 'evaluate'): WorkspaceCommand {
  return async (context, file) => {
    const { improve } = await import('../modules/improve.js')
    return improve(context, command, readBody(file))
  }
}

function lifecycleCommand(command: 'bug' | 'retest' | 'automate'): WorkspaceCommand {
  return async (context, id, file) => {
    const { lifecycle } = await import('../modules/lifecycle.js')
    return lifecycle(context, command, id ?? '', file ? readBody(file) : {})
  }
}

function readEvidence({ dir, state }: RunContext, id?: string, detail?: string) {
  const run = state.runs.find((record) => record.id === id)
  requireThat(run, 'ID desconhecido')
  if (detail === 'plan') return verified(dir, run, 'plan')

  const result = verified(dir, run, 'result')
  if (detail && /^\d+$/.test(detail))
    return result.observations?.find((observation) => observation.step === Number(detail)) ?? null
  return result
}

function closeCommand(context: RunContext, file?: string) {
  const { dir, state } = context
  const report = close(context, readBody(file))
  const findings: readonly { id: string }[] = report.findings
  return {
    id: state.id,
    report: join(dir, 'report.html'),
    guides: findings.map(({ id }) => join(dir, id + '.html')),
    findings: findings.length,
    executions: report.executions,
  }
}

/** Validate the mission and dispatch inside the session lock, including rejected commands. */
export async function runWorkspaceCommand(
  root: string,
  command: string,
  argument?: string,
  detail?: string,
): Promise<unknown> {
  let closed: RunContext | undefined
  const result = await withRun(root, command, (context) => {
    if (command === 'close' && process.env.QA_PRODUCT_REGISTRY && context.mission.blind === false)
      closed = context
    const budget = policy(context.mission)
    const handler = Object.hasOwn(workspaceCommands, command)
      ? workspaceCommands[command]
      : undefined
    requireThat(handler, 'Comando desconhecido. Use help.')
    return handler(context, argument, detail, budget)
  })
  if (!closed || typeof result !== 'object' || !result) return result
  const { afterClose } = await import('./product/index.js')
  return { ...result, ...afterClose(closed) }
}
