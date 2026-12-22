import { join } from 'node:path'

import { policy } from '../core/policy.js'
import { withRun } from '../core/session/transaction.js'
import { requireThat } from '../core/shared/assertions.js'
import type { RunContext } from '../core/types.js'
import type { IntelligenceCommand } from '../modules/intelligence.js'
import { analyzeImpact, collectContext, readSource } from './context.js'
import { briefing, missionDetails, orientation } from './documentation.js'
import { readBody } from './input.js'
import { usage } from './usage.js'

type WorkspaceCommand = (
  context: RunContext,
  argument: string | undefined,
  detail: string | undefined,
  budget: ReturnType<typeof policy>,
) => unknown

function streamOnly(): never {
  throw new Error('This command requires the CLI with --stdin')
}

const workspaceCommands: Readonly<Record<string, WorkspaceCommand>> = {
  orient: ({ mission }, _argument, _detail, budget) => orientation(mission, budget),
  mission: ({ mission }, _argument, _detail, budget) => missionDetails(mission, budget),
  brief: ({ mission }, _argument, _detail, budget) => briefing(mission, budget),
  status: ({ state }) => state,
  'tool-usage': usage,
  assist: streamOnly,
  read: readSource,
  sources: streamOnly,
  experiments: streamOnly,
  context: collectContext,
  impact: analyzeImpact,
  pulse: async (context) => {
    const { pulse } = await import('../modules/team.js')
    return pulse(context)
  },
  digest: async (context, id) => {
    if (id) {
      const { evidenceSummary } = await import('../modules/team.js')
      return evidenceSummary(context, id)
    }
    const { witnesses } = await import('../modules/witnesses.js')
    return witnesses(context)
  },
  team: async (context, file) => {
    const { runExperiment } = await import('../tools/browser.js')
    const { team } = await import('../modules/team.js')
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
  dashboard: async (context) => {
    const { snapshot } = await import('../modules/dashboard.js')
    return snapshot(context)
  },
  watch: async ({ root }) => {
    const { watch } = await import('../modules/dashboard.js')
    return (await watch(root)).url
  },
  remember: async (context, file) => {
    const { remember } = await import('../modules/library.js')
    return remember(context, readBody(file))
  },
  recall: async (context, query) => {
    const { recall } = await import('../modules/library.js')
    return recall(context, query)
  },
  usage: async (context, file) => {
    const { account } = await import('../modules/planning.js')
    return account(context, readBody(file))
  },
  release: async (context, file) => {
    const { release } = await import('../modules/release.js')
    return release(context, file ? readBody(file) : {})
  },
  suite: async (context, file) => {
    const { suite } = await import('../modules/suite.js')
    return suite(context, file ? readBody(file) : {})
  },
  bug: lifecycleCommand('bug'),
  retest: lifecycleCommand('retest'),
  automate: lifecycleCommand('automate'),
  plan: async (context, file) => {
    const { planCommand } = await import('./planning.js')
    return planCommand(context, file)
  },
  next: async (context) => {
    const { schedule } = await import('../modules/planning.js')
    return schedule(context)
  },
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
    const { dispatch } = await import('../modules/dispatch.js')
    return dispatch(context, readBody(file), runExperiment)
  },
  handoff: async (context, id) => {
    const { handoff } = await import('../modules/review.js')
    return handoff(context, id ?? '')
  },
  review: async (context, file) => {
    const { review } = await import('../modules/review.js')
    return review(context, readBody(file))
  },
  knowledge: async (context, file) => {
    const { exportKnowledge } = await import('../modules/review.js')
    return exportKnowledge(context, readBody(file))
  },
  preflight: async (context, file) => {
    const { preflightCommand } = await import('./execution.js')
    return preflightCommand(context, file)
  },
  run: async (context, file) => {
    const { runCommand } = await import('./execution.js')
    return runCommand(context, file)
  },
  replay: async (context, id) => {
    const { replayCommand } = await import('./execution.js')
    return replayCommand(context, id)
  },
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

async function readEvidence({ dir, state }: RunContext, id?: string, detail?: string) {
  const run = state.runs.find((record) => record.id === id)
  requireThat(run, 'ID desconhecido')
  const { verified } = await import('../modules/investigation.js')
  if (detail === 'plan') return verified(dir, run, 'plan')

  const result = verified(dir, run, 'result')
  if (detail === 'delta' || detail?.startsWith('delta:')) {
    const { evidenceDelta } = await import('../core/evidence-delta.js')
    return evidenceDelta(run.id, result.observations, detail)
  }
  if (detail && /^\d+$/.test(detail))
    return result.observations?.find((observation) => observation.step === Number(detail)) ?? null
  return result
}

async function closeCommand(context: RunContext, file?: string) {
  const { dir, state } = context
  const { close } = await import('../modules/investigation.js')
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
  detail?: string | Record<string, unknown>,
): Promise<unknown> {
  return dispatchWorkspace(root, [command, argument, detail])
}

/** Check the stream identity under the same lock used to dispatch the command. */
export async function dispatchWorkspace(
  root: string,
  [command, argument, detail]: readonly [
    string,
    string | undefined,
    (string | Record<string, unknown> | undefined)?,
  ],
  checkSession?: (context: RunContext) => void,
): Promise<unknown> {
  if (command === 'sources' || command === 'experiments' || command === 'assist')
    return streamOnly()
  let closed: RunContext | undefined
  const result = await withRun(root, command, (context) => {
    checkSession?.(context)
    if (command === 'close' && process.env.QA_PRODUCT_REGISTRY && context.mission.blind === false)
      closed = context
    const budget = policy(context.mission)
    if (typeof detail === 'object') {
      requireThat(command === 'context' && argument === '--batch', 'Invalid batch request')
      return collectContext(context, argument, detail)
    }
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
