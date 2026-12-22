import { lstat } from 'node:fs/promises'
import type { Writable } from 'node:stream'

import { boundedText, safeRelative, scopedPath } from '../context/safety.js'
import { policy } from '../core/policy.js'
import { withRun } from '../core/session/transaction.js'
import { isRecord, requireThat } from '../core/shared/assertions.js'
import { boundedLines, writeLine } from './context-stream.js'
import { executeInput, replayCommand } from './execution.js'

const maxRequests = 1000
const maxPlanBytes = 1024 * 1024
const rejected = JSON.stringify({ error: 'Experiment request failed' })

function request(line: Uint8Array | null) {
  requireThat(line, 'Request too long')
  const input: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(line))
  requireThat(isRecord(input) && Object.keys(input).length === 1, 'Expected one operation')
  if (typeof input.replay === 'string' && /^E[1-9][0-9]*$/.test(input.replay))
    return { command: 'replay', argument: input.replay } as const
  return { command: 'run', argument: planPath(input.run) } as const
}

/** Restrict both local transports to plans outside the evidence directory. */
export function planPath(value: unknown) {
  const path = safeRelative(value)
  requireThat(
    path && path.endsWith('.json') && !path.toLowerCase().split('/').includes('.qa'),
    'Expected a local JSON plan',
  )
  return path
}

/** Read a bounded, local, non-replay plan that passed planPath. */
export async function readPlan(root: string, relative: string) {
  const file = await scopedPath(root, relative)
  requireThat((await lstat(file)).nlink === 1, 'Expected an unshared file')
  const input: unknown = JSON.parse(await boundedText(file, maxPlanBytes))
  requireThat(isRecord(input) && !Object.hasOwn(input, 'replay'), 'Expected a plan')
  return input
}

function session(root: string) {
  let id: string | undefined
  let missionHash: string | undefined
  return async (line: Uint8Array | null) => {
    const { command, argument } = request(line)
    return withRun(root, command, async (context) => {
      policy(context.mission)
      const { state } = context
      id ??= state.id
      missionHash ??= state.missionHash
      requireThat(state.id === id && state.missionHash === missionHash, 'Session changed')
      return command === 'replay'
        ? replayCommand(context, argument)
        : executeInput(context, await readPlan(root, argument))
    })
  }
}

/**
 * Each request takes the workspace lock again. Preserve assertion failures, but stop on any
 * uncertain outcome. In particular, never retry a run after losing the response.
 */
export async function streamExperiments(
  root: string,
  input: AsyncIterable<Uint8Array>,
  output: Writable,
): Promise<boolean> {
  const execute = session(root)
  let count = 0
  const handled = () => undefined
  output.on('error', handled)
  try {
    for await (const line of boundedLines(input)) {
      const result = ++count <= maxRequests ? await execute(line).catch(() => undefined) : undefined
      if (!result || result.status === 'error') {
        await writeLine(output, rejected)
        return false
      }
      await writeLine(output, JSON.stringify(result))
    }
    return true
  } finally {
    output.off('error', handled)
  }
}
