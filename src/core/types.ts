import type { RunRecord } from '../modules/planning-types.js'
/** Open records at the legacy CLI / persisted JSON boundary. Validate before use. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- Unversioned extension fields are validated by each command.
export type JsonObject = Record<string, any>
/** Limits shared by planning, execution, and reporting. */
export interface MissionBudget {
  maxRuns?: number
  maxSteps?: number
  maxMinutes?: number
  maxTokens?: number
  maxAgents?: number
}

/** Mission configuration read from the operator-owned JSON file. */
export interface Mission extends JsonObject {
  url: string
  mode: 'ticket' | 'explore'
  prompt: string
  sources?: string[]
  database?: JsonObject
  budget?: MissionBudget
  documents?: string[]
  authorized?: boolean
  environment?: string
}
/** Events are append-only. Older sessions may omit the duration. */
export interface CommandEvent {
  command: string
  status: string
  elapsedMs?: number
  at?: string
}

/** Persisted session state. Planning contributes additional fields by declaration merging. */
export interface RunState extends JsonObject {
  id: string
  missionHash: string
  opened: string
  runs: RunRecord[]
  events: CommandEvent[]
  hypotheses: JsonObject[]
  contextCalls: number
}
/** One locked session. Flush before a potentially interruptible external operation. */
export interface RunContext {
  state: RunState
  dir: string
  mission: Mission
  root: string
  flush: () => void
}
