import { createClaudeAgent } from '../claude-agent.js'
import type { MissionAgents } from './agent-model.js'

/**
 * Real agents of the missions. They exist only when the operator turned on both switches on this
 * computer: `AXIOM_AGENTS=1` for clients and `AXIOM_REAL_MISSIONS=1` for their cost here. No
 * effort has a cost limit.
 */
export function agentsFrom(env: NodeJS.ProcessEnv): MissionAgents | undefined {
  if (env.AXIOM_AGENTS !== '1' || env.AXIOM_REAL_MISSIONS !== '1') return undefined
  return { ask: createClaudeAgent() }
}
