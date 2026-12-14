import { appendFileSync } from 'node:fs'

import { checkOutput } from '../persistence/artifacts.js'
import { save } from '../persistence/json.js'
import type { CommandEvent, RunState } from '../types.js'

/** Record the same outcome in the loaded state and the append-only log while holding the lock. */
export function recordCommandAttempt(
  stateFile: string,
  attemptsFile: string,
  event: CommandEvent,
  state: RunState | undefined,
): void {
  checkOutput(attemptsFile)
  if (state) {
    state.events.push(event)
    save(stateFile, state)
  }
  appendFileSync(attemptsFile, JSON.stringify(event) + '\n')
}
