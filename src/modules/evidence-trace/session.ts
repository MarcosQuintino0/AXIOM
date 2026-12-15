import { lstatSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

import { checkOutput } from '../../core/persistence/artifacts.js'
import { policy } from '../../core/policy.js'
import { loadMission } from '../../core/session/mission.js'
import { loadRunState } from '../../core/session/state.js'
import { requireThat as check } from '../../core/shared/assertions.js'
import { digest } from '../../core/shared/hash.js'
import type { RunContext } from '../../core/types.js'
import { label } from './contract.js'

function sessionSeal(root: string) {
  const dir = join(root, '.qa')
  checkOutput(root, true)
  checkOutput(dir, true)
  check(!lstatSync(join(dir, 'lock'), { throwIfNoEntry: false }), 'Session is busy')
  return [join(root, 'mission.json'), join(dir, 'state.json')]
    .map((file) => {
      checkOutput(file)
      return digest(readFileSync(file))
    })
    .join('.')
}

function openSession(root: string): RunContext {
  const dir = join(root, '.qa')
  const { mission, hash } = loadMission(join(root, 'mission.json'))
  policy(mission)
  const state = loadRunState(join(dir, 'state.json'), hash)
  check(state.missionHash === hash, 'Session does not match the mission')
  check(!!label(state.id), 'Missing session identity')
  return {
    state,
    mission,
    dir,
    root,
    flush() {
      throw new Error('Read-only session')
    },
  }
}

/** Read an existing lab session and fail if its mission or state changes during the read. */
export function readOnlySession<T>(folder: string, read: (ctx: RunContext) => T) {
  const root = resolve(folder)
  const seal = sessionSeal(root)
  const result = read(openSession(root))
  check(sessionSeal(root) === seal, 'Session changed while reading')
  return result
}
