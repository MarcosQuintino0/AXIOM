/*
 * One conversation with the Claude Code of this computer, working inside the room. The request is
 * untrusted and the agent has a terminal, so the limits are in the arguments and not in the text.
 */
import { appendFileSync } from 'node:fs'
import { join } from 'node:path'

import { isRecord } from '../../../contracts/record.js'
import { childEnvironment, type Launcher, launchProcess } from '../advisor.js'
import { limits } from './guide.js'

export interface Conversation {
  room: string
  /** Name of the folder of each repository inside `codigo`. */
  repositories: readonly string[]
  /** Folder for the whole session, outside of the room. */
  log: string
  model: string
  effort: string
  first: string
  /** Asked after each answer. A text continues the conversation and undefined ends it. */
  next: () => string | undefined
  signal: AbortSignal
}
export interface Spent {
  turns: number
  ms: number
  /** Estimate of the client. Undefined means unknown and never zero. */
  costUsd: number | undefined
  model: string
  /** Actions that the client refused. */
  denied: string[]
  /** Why the conversation ended badly, or empty. */
  problem: string
}

const readingGit =
  'log show status diff grep blame ls-files ls-tree cat-file rev-parse rev-list merge-base describe shortlog'

/**
 * What the agent may do besides reading the room, which the client allows by itself. Nobody
 * answers, so anything else is refused. Git only reads the copies, never the original.
 */
const allowed = (repositories: readonly string[]) => [
  'Bash(node axiom.mjs *)',
  ...repositories.flatMap((name) =>
    ['codigo', 'anterior', 'entregue'].flatMap((folder) =>
      readingGit
        .split(' ')
        .flatMap((it) => ['', ' *'].map((rest) => `Bash(git -C ${folder}/${name} ${it}${rest})`)),
    ),
  ),
  'Edit(./trabalho/**)',
]
/** Options that write, run a program or leave the folder. */
const refused = [
  ...['--output', '--ext', '--textc', '--no-ind', '--open-files-in-pager', '--contents', '-O'].map(
    (option) => `Bash(git *${option}*)`,
  ),
  ...['codigo', 'anterior', 'entregue', 'chamados', 'acervo', 'guardados'].map(
    (folder) => `Edit(./${folder}/**)`,
  ),
  'Edit(./axiom.mjs)',
]

const argumentsOf = ({ model, effort, repositories }: Conversation) => [
  '-p',
  '--input-format',
  'stream-json',
  '--output-format',
  'stream-json',
  '--verbose',
  '--restricted',
  '--safe-mode',
  '--strict-mcp-config',
  '--disable-slash-commands',
  '--no-session-persistence',
  '--permission-mode',
  'dontAsk',
  '--model',
  model,
  '--effort',
  effort,
  '--system-prompt',
  limits,
  '--tools',
  'Bash,Read,Grep,Glob,Write,Edit',
  '--allowedTools',
  ...allowed(repositories),
  '--disallowedTools',
  ...refused,
]

const hour = String(60 * 60_000)
const environmentOf = (source: NodeJS.ProcessEnv) => ({
  ...childEnvironment(source, process.platform),
  CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1',
  // The rules below count from the room, so a `cd` must not last until the next command.
  CLAUDE_BASH_MAINTAIN_PROJECT_WORKING_DIR: '1',
  // The commands of the room take as long as the product needs.
  BASH_DEFAULT_TIMEOUT_MS: hour,
  BASH_MAX_TIMEOUT_MS: hour,
})

const message = (text: string) =>
  JSON.stringify({ type: 'user', message: { role: 'user', content: text } }) + '\n'
const text = (value: unknown) => (typeof value === 'string' ? value : '')
const amount = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined

function parse(line: string): Record<string, unknown> | undefined {
  try {
    const value: unknown = JSON.parse(line)
    return isRecord(value) ? value : undefined
  } catch {
    return undefined
  }
}

function denials(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.filter(isRecord).map((item) => {
    const input = isRecord(item.tool_input) ? item.tool_input : {}
    return `${text(item.tool_name)}: ${text(input.command) || text(input.file_path)}`.slice(0, 200)
  })
}

/** Add what one answer of the client says about the spending. */
function account(spent: Spent, event: Record<string, unknown>) {
  spent.turns += amount(event.num_turns) ?? 0
  // The client informs the total of the session, and not only of the last answer.
  spent.costUsd = amount(event.total_cost_usd) ?? spent.costUsd
  spent.model = isRecord(event.modelUsage) ? Object.keys(event.modelUsage).join(', ') : spent.model
  spent.denied.push(...denials(event.permission_denials))
  const bad = event.subtype !== 'success' || event.is_error === true
  spent.problem = bad
    ? text(event.result).slice(0, 400) || text(event.subtype) || 'sem resposta'
    : ''
  return !bad
}

const nothing = (): Spent => ({
  turns: 0,
  ms: 0,
  costUsd: undefined,
  model: '',
  denied: [],
  problem: 'O Claude Code não respondeu.',
})

/** Whole lines of a stream that arrives in pieces. */
function byLine(receive: (line: string) => void) {
  let rest = ''
  return (data: string) => {
    const lines = (rest + data).split('\n')
    rest = lines.pop() ?? ''
    lines.filter((line) => line.trim()).forEach(receive)
  }
}

/** Talk until the work is accepted or the client ends. A failure is a result, never an exception. */
export function converse(
  conversation: Conversation,
  environment: NodeJS.ProcessEnv = process.env,
  launcher: Launcher = launchProcess,
): Promise<Spent> {
  const { room, log, first, next, signal } = conversation
  const spent = nothing()
  const started = Date.now()
  const args = argumentsOf(conversation)
  const child = launcher({ command: 'claude', args, cwd: room, env: environmentOf(environment) })
  const receive = (line: string) => {
    appendFileSync(join(log, 'sessao.jsonl'), line + '\n')
    const event = parse(line)
    if (event?.type !== 'result') return
    const following = account(spent, event) ? next() : undefined
    if (following === undefined) child.stdin.end()
    else child.stdin.write(message(following))
  }
  return new Promise((done) => {
    const stop = () => child.kill('SIGKILL')
    signal.addEventListener('abort', stop, { once: true })
    let complaint = ''
    const end = () => {
      signal.removeEventListener('abort', stop)
      if (spent.problem && complaint.trim()) spent.problem += ` ${complaint.trim()}`
      done({ ...spent, ms: Date.now() - started })
    }
    child.stdout.setEncoding('utf8').on('data', byLine(receive))
    child.stderr.on('data', (data: Buffer) => {
      complaint = (complaint + data.toString('utf8')).slice(-600)
    })
    child.on('error', (error) => {
      complaint = error.message
      end()
    })
    child.on('close', end)
    child.stdin.on('error', () => undefined)
    child.stdin.write(message(first))
  })
}
