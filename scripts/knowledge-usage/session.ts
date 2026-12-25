import { arrayOf, isRecord, requireThat } from '../../src/core/shared/assertions.js'
import type { ContextOutcome } from './context.js'
import { hasExactly, parseJson, readLines } from './lines.js'
import { type Mission, openMission, type UsageSummary } from './mission.js'

const maxCommands = 1000

type Command =
  | { action: 'start'; eligible: boolean }
  | { action: 'context'; args: string[] }
  | { action: 'finish' | 'abort' }

export type SessionReply =
  | { type: 'started'; mission: string }
  | { type: 'rejected' }
  | ({ type: 'context' } & ContextOutcome)
  | UsageSummary

function isText(value: unknown): value is string {
  return typeof value === 'string'
}

function parseCommand(line: string): Command | undefined {
  const row = parseJson(line)
  if (!isRecord(row)) return undefined
  const { action, eligible, args } = row
  if (action === 'start' && hasExactly(row, ['action', 'eligible']))
    return typeof eligible === 'boolean' ? { action, eligible } : undefined
  if (action === 'context' && hasExactly(row, ['action', 'args']))
    return arrayOf(args, isText) ? { action, args } : undefined
  if ((action === 'finish' || action === 'abort') && hasExactly(row, ['action'])) return { action }
  return undefined
}

function begin(command: Command | undefined) {
  return command?.action === 'start' ? openMission(command.eligible) : undefined
}

function respond(mission: Mission, command: Command | undefined): SessionReply {
  if (!command || command.action === 'start') {
    mission.reject()
    return { type: 'rejected' }
  }
  if (command.action === 'context') return { type: 'context', ...mission.query(command.args) }
  return mission.close(command.action === 'finish' ? 'finished' : 'aborted')
}

/**
 * Serve one mission from JSON lines, replying to each command as it arrives.
 * End of input before finish is incomplete. An input error or exceeded bound is failed.
 * Anything but a valid start as the first command ends the session without a summary, so a lost
 * command can never be reported as a mission without queries.
 */
export async function* runSession(
  input: AsyncIterable<string>,
): AsyncGenerator<SessionReply, void> {
  let mission: Mission | undefined
  let commands = 0
  try {
    for await (const line of readLines(input)) {
      requireThat(++commands <= maxCommands, 'Too many commands')
      const command = parseCommand(line)
      const opening = !mission
      mission ??= begin(command)
      if (!mission) {
        yield { type: 'rejected' }
        return
      }
      const reply: SessionReply = opening
        ? { type: 'started', mission: mission.mission }
        : respond(mission, command)
      yield reply
      if (reply.type === 'summary') return
    }
  } catch {
    if (mission) yield mission.close('failed')
    return
  }
  if (mission) yield mission.close('incomplete')
}
