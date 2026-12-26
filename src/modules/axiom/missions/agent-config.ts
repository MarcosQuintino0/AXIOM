import { createClaudeAgent } from '../claude-agent.js'
import type { MissionAgents } from './agent-model.js'

const standard = { light: 2, moderate: 4, high: 7, maximum: 10 }
const MIN_USD = 0.1
const MAX_USD = 20

function limitsOf(value: string | undefined): MissionAgents['limitUsd'] {
  if (value === undefined || value.trim() === '') return standard
  const limit = Number(value)
  if (!Number.isFinite(limit) || limit < MIN_USD || limit > MAX_USD)
    throw new Error(`AXIOM_MISSION_MAX_USD precisa ser um número de ${MIN_USD} a ${MAX_USD}.`)
  return { light: limit, moderate: limit, high: limit, maximum: limit }
}

/**
 * Real agents of the missions. They exist only when the operator turned on both switches on this
 * computer: `AXIOM_AGENTS=1` for clients and `AXIOM_REAL_MISSIONS=1` for their cost here.
 */
export function agentsFrom(env: NodeJS.ProcessEnv): MissionAgents | undefined {
  if (env.AXIOM_AGENTS !== '1' || env.AXIOM_REAL_MISSIONS !== '1') return undefined
  return { ask: createClaudeAgent(), limitUsd: limitsOf(env.AXIOM_MISSION_MAX_USD) }
}
