import { read } from '../persistence/json.js'
import { isRecord, requireThat } from '../shared/assertions.js'
import type { Mission } from '../types.js'

const budgetLimits = ['maxRuns', 'maxSteps', 'maxMinutes', 'maxTokens', 'maxAgents']

function checkBudget(budget: unknown): void {
  if (budget === undefined) return
  requireThat(isRecord(budget), 'Orçamento inválido')
  for (const name of budgetLimits) {
    const limit = budget[name]
    requireThat(
      limit === undefined || (typeof limit === 'number' && Number.isFinite(limit)),
      'Orçamento inválido',
    )
  }
}

function isOptionalStringList(value: unknown): boolean {
  return (
    value === undefined ||
    (Array.isArray(value) && value.every((item: unknown) => typeof item === 'string'))
  )
}

function checkMissionOptions(mission: Record<string, unknown>): void {
  const { sources, documents, database, budget, environment, authorized } = mission
  requireThat(isOptionalStringList(sources), 'Mission sources must be a list of paths')
  requireThat(isOptionalStringList(documents), 'Mission documents must be a list of paths')
  requireThat(database === undefined || isRecord(database), 'Mission database must be an object')
  requireThat(
    (environment === undefined || typeof environment === 'string') &&
      (authorized === undefined || typeof authorized === 'boolean'),
    'Defina environment=lab e authorized=true em uma missão local autorizada',
  )
  checkBudget(budget)
}

function assertMission(value: unknown): asserts value is Mission {
  requireThat(isRecord(value), 'Mission file must contain an object')
  requireThat(
    value.url === undefined || typeof value.url === 'string',
    'Mission URL must be a string',
  )
  requireThat(
    (value.mode === 'ticket' || value.mode === 'explore') &&
      (value.prompt === undefined || typeof value.prompt === 'string'),
    'Modo ou missão inválidos',
  )
  checkMissionOptions(value)
}

/** Load the mission envelope intact. Policy and command-specific restrictions are applied by callers. */
export function loadMission(file: string): Mission {
  const mission = read<unknown>(file)
  assertMission(mission)
  return mission
}
