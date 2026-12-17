import { requireThat } from './shared/assertions.js'
import type { Mission, MissionBudget } from './types.js'

const LOCAL_PROTOCOLS = new Set(['http:', 'https:'])
const LOOPBACK_HOSTNAMES = new Set(['127.0.0.1', 'localhost', '[::1]'])
const MISSION_MODES = new Set<Mission['mode']>(['ticket', 'explore'])
const DEFAULT_EXECUTION_LIMITS = { maxRuns: 12, maxSteps: 150, maxMinutes: 20 }

type ExecutionBudget = MissionBudget &
  Required<Pick<MissionBudget, 'maxRuns' | 'maxSteps' | 'maxMinutes'>>

function validateMission(mission: Mission): void {
  requireThat(typeof mission.url === 'string', 'Mission URL is required for execution')
  const url = new URL(mission.url)
  requireThat(
    LOCAL_PROTOCOLS.has(url.protocol) &&
      LOOPBACK_HOSTNAMES.has(url.hostname) &&
      !url.username &&
      !url.password,
    'Somente aplicação local autorizada',
  )
  requireThat(
    MISSION_MODES.has(mission.mode) && typeof mission.prompt === 'string' && mission.prompt.trim(),
    'Modo ou missão inválidos',
  )
  requireThat(
    mission.environment === 'lab' && mission.authorized === true,
    'Defina environment=lab e authorized=true em uma missão local autorizada',
  )
}

function checkTokens(additionalLimits: MissionBudget) {
  const { maxTokens, reserveTokens = 0 } = additionalLimits
  if (maxTokens !== undefined)
    requireThat(Number.isSafeInteger(maxTokens) && maxTokens > 0, 'Limite de tokens inválido')
  requireThat(
    Number.isSafeInteger(reserveTokens) &&
      reserveTokens >= 0 &&
      (reserveTokens === 0 || (maxTokens !== undefined && reserveTokens < maxTokens)),
    'Reserva de tokens inválida',
  )
}

function resolveExecutionBudget(budget: MissionBudget | undefined): ExecutionBudget {
  const {
    maxRuns = DEFAULT_EXECUTION_LIMITS.maxRuns,
    maxSteps = DEFAULT_EXECUTION_LIMITS.maxSteps,
    maxMinutes = DEFAULT_EXECUTION_LIMITS.maxMinutes,
    ...additionalLimits
  } = budget ?? {}

  for (const limit of [maxRuns, maxSteps, maxMinutes]) {
    requireThat(Number.isSafeInteger(limit) && limit > 0, 'Orçamento inválido')
  }
  checkTokens(additionalLimits)
  return { maxRuns, maxSteps, maxMinutes, ...additionalLimits }
}

/**
 * Resolve the execution limits for an explicitly authorized local laboratory mission.
 * The URL must use HTTP or HTTPS on a loopback host and must omit credentials.
 */
export function policy(mission: Mission): ExecutionBudget {
  validateMission(mission)
  return resolveExecutionBudget(mission.budget)
}
