import { type ChildProcess, execFileSync, spawn } from 'node:child_process'
import { createWriteStream, mkdirSync, type WriteStream } from 'node:fs'
import { dirname } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { request, responds } from './http.js'

const SECRET_NAME = /PASSWORD|PASSWD|SENHA|SECRET|TOKEN|API_?KEY|CREDENTIAL/i
const JWT = /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{4,}\b/g

/** Values to hide from logs: the named secrets plus any variable whose name looks secret. */
export function secretValues(
  env: Record<string, string | undefined>,
  names: readonly string[] = [],
): string[] {
  const values = Object.entries(env)
    .filter(([name]) => names.includes(name) || SECRET_NAME.test(name))
    .map(([, value]) => value ?? '')
  // Very short values would blank out ordinary text.
  return [...new Set(values.filter((value) => value.length >= 4))]
}

/** Replace secret values and JSON Web Tokens with a marker. */
export function maskSecrets(text: string, secrets: readonly string[]): string {
  const masked = secrets.reduce((result, value) => result.replaceAll(value, '***'), text)
  return masked.replace(JWT, '***')
}

/** Mask whole lines so a secret split between two chunks is still hidden. */
export function maskedLog(
  file: string,
  secrets: readonly string[],
): { write(chunk: Buffer | string): void; end(): Promise<void> } {
  mkdirSync(dirname(file), { recursive: true })
  const stream: WriteStream = createWriteStream(file, { flags: 'w' })
  let pending = ''
  return {
    write(chunk) {
      const lines = (pending + chunk.toString()).split('\n')
      pending = lines.pop() ?? ''
      if (lines.length) stream.write(maskSecrets(lines.join('\n') + '\n', secrets))
    },
    end: () => new Promise((done) => stream.end(maskSecrets(pending, secrets), () => done())),
  }
}

export interface ServerInput {
  folder: string
  command: string[]
  env: NodeJS.ProcessEnv
  healthUrl: string
  /** Own rule for a healthy answer; without it any 2xx is. `check` may throw to stop waiting. */
  health?: { check(status: number): boolean; timedOut(): string }
  logFile: string
  secrets: readonly string[]
  timeoutMs?: number
  /** How long to wait for the health URL to stop answering after the process ends. */
  stopTimeoutMs?: number
}

export interface RunningServer {
  stop(): Promise<void>
}

const running = new Set<ChildProcess>()
let hooked = false

/** Kill only the process tree that this module started. */
function killTree(child: ChildProcess): void {
  if (!child.pid || child.exitCode !== null || child.signalCode !== null) return
  try {
    if (process.platform === 'win32')
      execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
    else process.kill(-child.pid, 'SIGKILL')
  } catch {
    child.kill('SIGKILL') // The tree may already be gone.
  }
}

function hookInterruptions(): void {
  if (hooked) return
  hooked = true
  const stopAll = () => running.forEach(killTree)
  process.on('exit', stopAll)
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGBREAK'] as const)
    process.once(signal, () => {
      stopAll()
      process.exit(130)
    })
}

async function waitHealthy(child: ChildProcess, input: ServerInput): Promise<void> {
  const limit = Date.now() + (input.timeoutMs ?? 180_000)
  const isHealthy = input.health?.check ?? ((status: number) => status >= 200 && status < 300)
  while (Date.now() < limit) {
    if (child.exitCode !== null)
      throw new Error(
        `O backend encerrou ao subir (código ${child.exitCode}). Veja ${input.logFile}`,
      )
    // A refused connection only means the backend is not listening yet.
    const status = await request({ url: input.healthUrl, timeoutMs: 2_000 }).then(
      (response) => response.status,
      () => 0,
    )
    if (isHealthy(status)) return
    await sleep(500)
  }
  const reason = input.health?.timedOut() ?? 'O backend não ficou saudável a tempo.'
  throw new Error(`${reason} Veja ${input.logFile}`)
}

/**
 * A backend that survives its own process was started by a launcher. Only descendants of what was
 * started are killed, so this is reported instead.
 */
async function waitSilent(input: ServerInput): Promise<void> {
  const limit = Date.now() + (input.stopTimeoutMs ?? 15_000)
  while (await responds(input.healthUrl)) {
    if (Date.now() >= limit)
      throw new Error(
        `O backend continua respondendo em ${input.healthUrl} depois de encerrado: o comando era um lançador e o processo do backend continua vivo. Encerre-o e use um comando que rode o backend direto (ex.: java -jar).`,
      )
    await sleep(500)
  }
}

/** Start one version without a shell and resolve when its health URL answers. */
export async function startServer(input: ServerInput): Promise<RunningServer> {
  if (await responds(input.healthUrl))
    throw new Error(
      `Já existe um serviço respondendo em ${input.healthUrl}. Encerre-o antes de medir.`,
    )
  hookInterruptions()
  const [program = '', ...args] = input.command
  const log = maskedLog(input.logFile, input.secrets)
  const child = spawn(program, args, {
    cwd: input.folder,
    env: input.env,
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: process.platform !== 'win32',
    windowsHide: true,
  })
  running.add(child)
  let failure: Error | undefined
  child.on('error', (error) => (failure = error))
  child.stdout?.on('data', (chunk: Buffer) => log.write(chunk))
  child.stderr?.on('data', (chunk: Buffer) => log.write(chunk))
  const closed = new Promise<void>((done) => child.on('close', () => done()))
  const stop = async () => {
    killTree(child)
    await Promise.race([closed, sleep(15_000, undefined, { ref: false })])
    running.delete(child)
    await log.end()
    await waitSilent(input)
  }
  try {
    await waitHealthy(child, input)
  } catch (error) {
    await stop()
    throw failure ? new Error('Não foi possível iniciar ' + program, { cause: failure }) : error
  }
  return { stop }
}
