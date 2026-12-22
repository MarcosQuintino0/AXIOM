import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

import { checkOutput } from '../persistence/artifacts.js'
import { save } from '../persistence/json.js'
import { isRecord, requireThat } from '../shared/assertions.js'
import { now } from '../shared/clock.js'
import type { CommandEvent, RunContext, RunState } from '../types.js'
import { recordCommandAttempt } from './history.js'
import { withSessionLock } from './lock.js'
import { loadMission } from './mission.js'
import { loadRunState } from './state.js'

interface SessionFiles {
  dir: string
  stateFile: string
  attemptsFile: string
  caller?: Caller
}

type Caller = { usage: ToolUse; verify: (hash: string, id: string) => void }

/** Only the operation and process reuse are logged, never tool arguments. */
export type ToolUse = NonNullable<CommandEvent['usage']>

const tools: readonly ToolUse['tool'][] = ['orient', 'read', 'lookup', 'context', 'run', 'replay']

/** Accept metadata only for the underlying command that actually ran. */
export function isToolUse(command: string, value: unknown): value is ToolUse {
  if (!isRecord(value) || Object.keys(value).length !== 3) return false
  const { tool, channel, reused } = value
  return (
    channel === 'mcp' &&
    typeof reused === 'boolean' &&
    tools.some((name) => name === tool) &&
    (tool === 'lookup' ? 'context' : tool) === command
  )
}

function prepareSession(root: string): SessionFiles {
  const dir = join(root, '.qa')
  const stateFile = join(dir, 'state.json')
  const attemptsFile = join(dir, 'attempts.jsonl')
  checkOutput(dir, true)
  mkdirSync(dir, { recursive: true })
  checkOutput(stateFile)
  checkOutput(attemptsFile)
  return { dir, stateFile, attemptsFile }
}

async function executeCommand<T>(
  { dir, stateFile, attemptsFile, caller }: SessionFiles,
  root: string,
  command: string,
  action: (ctx: RunContext) => T | Promise<T>,
): Promise<T> {
  const begin = Date.now()
  let state: RunState | undefined
  let status: 'error' | 'ok' = 'error'
  try {
    const { mission, hash } = loadMission(join(root, 'mission.json'))
    const loadedState = loadRunState(stateFile, hash)
    if (caller) {
      requireThat(loadedState.missionHash === hash, 'Session changed')
      caller.verify(hash, loadedState.id)
    }
    state = loadedState
    requireThat(
      loadedState.missionHash === hash,
      'Missão mudou. Abra uma pasta nova para preservar a rastreabilidade.',
    )
    const result = await action({
      state: loadedState,
      dir,
      mission,
      root,
      flush: () => save(stateFile, loadedState),
    })
    status = 'ok'
    return result
  } finally {
    const event: CommandEvent = { at: now(), command, elapsedMs: Date.now() - begin, status }
    if (caller) event.usage = caller.usage
    if (!caller || state) recordCommandAttempt(stateFile, attemptsFile, event, state)
  }
}

/** Run a command under the session lock and finalize its history before releasing ownership. */
export async function withRun<T>(
  root: string,
  command: string,
  action: (ctx: RunContext) => T | Promise<T>,
  caller?: Caller,
): Promise<T> {
  requireThat(!caller || isToolUse(command, caller.usage), 'Invalid tool metadata')
  const files = prepareSession(root)
  if (caller) files.caller = { usage: { ...caller.usage }, verify: caller.verify }
  return withSessionLock(files.dir, command === 'read', () =>
    executeCommand(files, root, command, action),
  )
}
