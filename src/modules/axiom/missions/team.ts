import {
  type AgentClient,
  type Effort,
  Refusal,
  type Role,
  type RoleKind,
  type Team,
} from './model.js'

interface Profile {
  executors: number
  coordinator: boolean
  reviewer: boolean
  minutes: number
}
const profiles: Readonly<Record<Effort, Profile>> = {
  light: { executors: 1, coordinator: false, reviewer: false, minutes: 20 },
  moderate: { executors: 1, coordinator: false, reviewer: true, minutes: 35 },
  high: { executors: 2, coordinator: true, reviewer: true, minutes: 50 },
  maximum: { executors: 3, coordinator: true, reviewer: true, minutes: 80 },
}
const isEffort = (value: string): value is Effort => Object.hasOwn(profiles, value)

/** Read an effort typed by a form. Anything unknown is refused. */
export function readEffort(value: string): Effort {
  if (!isEffort(value)) throw new Refusal('Escolha um esforço da lista.')
  return value
}
/** Read a client typed by a form. An absent choice is the simulated agent. */
export function readClient(value: string): AgentClient {
  if (value === '' || value === 'simulated') return 'simulated'
  if (value === 'claude' || value === 'codex') return value
  throw new Refusal('Escolha um agente da lista.')
}

/** Build the team of an effort. A kind that is not informed uses the simulated agent. */
export function teamOf(effort: Effort, clients: Partial<Record<RoleKind, AgentClient>> = {}): Team {
  const { executors, coordinator, reviewer, minutes } = profiles[effort]
  const role = (kind: RoleKind, number = 1): Role => ({
    kind,
    number,
    client: clients[kind] ?? 'simulated',
  })
  return {
    effort,
    limitMinutes: minutes,
    roles: [
      ...(coordinator ? [role('coordinator')] : []),
      ...Array.from({ length: executors }, (_, index) => role('executor', index + 1)),
      ...(reviewer ? [role('reviewer')] : []),
    ],
  }
}

/** Team of a real investigation: every agent is Claude. */
export const agentTeam = (effort: Effort): Team => ({
  ...teamOf(effort, { coordinator: 'claude', executor: 'claude', reviewer: 'claude' }),
  mode: 'agents',
})

/** Whether any agent of the team is a real client, which sends data and may cost money. */
export const usesRealClient = (team: Team) => team.roles.some((role) => role.client !== 'simulated')
