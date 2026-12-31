import { type ChildProcessWithoutNullStreams, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createInterface } from 'node:readline'

import { requireThat } from '../../src/core/shared/assertions.js'
import type { ServerConfig } from './config.js'
import {
  type Change,
  type Decision,
  type Host,
  INSPECT_FORMAT,
  isState,
  Offline,
  parseContainer,
  type Snapshot,
} from './rules.js'

export type Remote = (command: string) => ChildProcessWithoutNullStreams
const missingScript = 42
const timeoutMs = 90_000

// `ssh` uses 255 for its own failures. Without a decision, the queue there was never touched.
const noConnection = 255
function failure(message: string, code: number | null, decided = false) {
  return code === noConnection && !decided ? new Offline(message) : new Error(message)
}

function sshTo(target: string): Remote {
  const options = ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=8']
  return (command) => spawn('ssh', [...options, target, command], { windowsHide: true })
}

function read(snapshot: Snapshot, line: string) {
  const space = line.indexOf(' ')
  const [verb, rest] = [line.slice(0, space), line.slice(space + 1)]
  if (verb === 'now') snapshot.now = Number(rest)
  if (verb === 'free') snapshot.free = Number(rest)
  if (verb === 'container') snapshot.containers.push(parseContainer(rest))
  if (verb === 'beat') {
    const [id = '', expires] = rest.split(' ')
    snapshot.beats[id] = Number(expires)
  }
  if (verb === 'state') {
    const state: unknown = JSON.parse(rest)
    requireThat(isState(state), 'A fila do servidor está ilegível')
    snapshot.state = state
  }
}

function reply(change: Change) {
  return [
    ...(change.stop ?? []).map((project) => 'stop ' + project),
    ...(change.drop ?? []).map((id) => 'drop ' + id),
    ...Object.entries(change.beats ?? {}).map(([id, expires]) => `beat ${id} ${expires}`),
    ...(change.watch ?? []).map((lease) => `watch ${lease.id} ${lease.project}`),
    'state ' + JSON.stringify(change.state),
    'commit',
    '',
  ].join('\n')
}

function finished(child: ChildProcessWithoutNullStreams) {
  let errors = ''
  child.stderr.on('data', (chunk: Buffer) => (errors += chunk.toString()))
  return new Promise<{ code: number | null; errors: string }>((resolve) => {
    child.on('error', (error) => resolve({ code: null, errors: error.message }))
    child.on('close', (code) => resolve({ code, errors }))
  })
}

async function session<Result>(
  child: ChildProcessWithoutNullStreams,
  apply: (snapshot: Snapshot) => Decision<Result>,
) {
  const end = finished(child)
  const timer = setTimeout(() => child.kill(), timeoutMs)
  // A closed connection surfaces through the exit code, not through this pipe.
  child.stdin.on('error', () => child.kill())
  const snapshot: Snapshot = {
    now: 0,
    free: 0,
    containers: [],
    beats: {},
    state: { active: [], waiting: [] },
  }
  let decision: Decision<Result> | undefined
  let applied = false
  try {
    for await (const line of createInterface({ input: child.stdout })) {
      if (line === 'done') applied = true
      else if (line !== 'ready') read(snapshot, line)
      else {
        decision = apply(snapshot)
        child.stdin.end(decision.change ? reply(decision.change) : '')
      }
    }
    const { code, errors } = await end
    return { code, errors, decision, applied }
  } finally {
    clearTimeout(timer)
    // A connection left open would keep holding the lock on the server.
    if (child.exitCode === null) child.kill()
  }
}

/** The queue kept on the home server, locked there with `flock`. */
export function serverHost(config: ServerConfig, remote = sshTo(config.ssh)): Host {
  const source = readFileSync(new URL('./server.sh', import.meta.url), 'utf8').replace(/\r/g, '')
  const hash = createHash('sha256').update(source).digest('hex').slice(0, 8)
  const script = `${config.folder}/fila-${hash}.sh`
  const run =
    `test -f ${script} || exit ${missingScript}; exec flock -o -w 60 ${config.folder}/lock ` +
    `sh ${script} tx '${config.docker}' '${INSPECT_FORMAT}'`

  async function send() {
    const temporary = `${script}.$$`
    // A connection that drops halfway must not install half a script.
    const child = remote(
      `mkdir -p ${config.folder} && timeout 30 cat >${temporary} && ` +
        `[ "$(sha256sum <${temporary} | cut -c1-8)" = ${hash} ] && mv ${temporary} ${script}`,
    )
    const end = finished(child)
    const timer = setTimeout(() => child.kill(), timeoutMs)
    child.stdin.end(source)
    const { code, errors } = await end
    clearTimeout(timer)
    if (code !== 0) throw failure('Não foi possível enviar a fila ao servidor. ' + errors, code)
  }

  return {
    label: 'servidor',
    name: config.name,
    ignore: config.ignore,
    limits: config.limits,
    remote: { ssh: config.ssh, docker: config.docker },
    async transact(apply) {
      let outcome = await session(remote(run), apply)
      if (outcome.code === missingScript) {
        await send()
        outcome = await session(remote(run), apply)
      }
      const { code, errors, decision, applied } = outcome
      if (code !== 0 || !decision || (decision.change && !applied))
        throw failure(`Servidor sem resposta (código ${code}). ${errors.trim()}`, code, !!decision)
      requireThat(decision, 'Servidor sem resposta')
      return decision.result
    },
  }
}
