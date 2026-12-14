import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

import { checkOutput } from '../persistence/artifacts.js'
import { save } from '../persistence/json.js'
import { requireThat } from '../shared/assertions.js'
import { now } from '../shared/clock.js'
import { digest } from '../shared/hash.js'
import type { RunContext, RunState } from '../types.js'
import { recordCommandAttempt } from './history.js'
import { withSessionLock } from './lock.js'
import { loadMission } from './mission.js'
import { loadRunState } from './state.js'

interface SessionFiles {
  dir: string
  stateFile: string
  attemptsFile: string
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
  { dir, stateFile, attemptsFile }: SessionFiles,
  root: string,
  command: string,
  action: (ctx: RunContext) => T | Promise<T>,
): Promise<T> {
  const begin = Date.now()
  let state: RunState | undefined
  let status: 'error' | 'ok' = 'error'
  try {
    const mission = loadMission(join(root, 'mission.json'))
    const hash = digest(JSON.stringify(mission))
    const loadedState = loadRunState(stateFile, hash)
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
    const event = { at: now(), command, elapsedMs: Date.now() - begin, status }
    recordCommandAttempt(stateFile, attemptsFile, event, state)
  }
}

/** Run a command under the session lock and finalize its history before releasing ownership. */
export async function withRun<T>(
  root: string,
  command: string,
  action: (ctx: RunContext) => T | Promise<T>,
): Promise<T> {
  const files = prepareSession(root)
  return withSessionLock(files.dir, command === 'read', () =>
    executeCommand(files, root, command, action),
  )
}
