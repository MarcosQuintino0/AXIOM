/** Programs that AXIOM starts for an investigation. Each one ends together with what it opened. */
import { type ChildProcess, spawn, spawnSync } from 'node:child_process'
import { createWriteStream } from 'node:fs'
import { createServer } from 'node:net'

interface Start {
  command: readonly string[]
  cwd: string
  env: Record<string, string>
  /** File that receives everything that the program writes. */
  log: string
}
export interface Running {
  child: ChildProcess
  /** Last lines of the program, to explain a failure. */
  tail: () => string
  /** Resolves with the exit code, or null when it did not open or was ended. */
  ended: Promise<number | null>
  onOutput: (listener: () => void) => void
  stop: () => Promise<void>
}

/** End a program and everything that it opened. */
function endTree(child: ChildProcess) {
  const { pid } = child
  if (pid === undefined || child.exitCode !== null) return
  if (process.platform === 'win32')
    spawnSync('taskkill', ['/pid', String(pid), '/t', '/f'], { stdio: 'ignore', windowsHide: true })
  else
    try {
      process.kill(-pid, 'SIGKILL')
    } catch {
      child.kill('SIGKILL')
    }
}

/** Windows only opens `mvn.cmd` and `npm.cmd` through its interpreter, with each part in quotes. */
export function openable(command: readonly string[], platform = process.platform) {
  const [file = '', ...args] = command
  if (platform !== 'win32' || !/\.(?:cmd|bat)$/i.test(file)) return { file, args, verbatim: false }
  const line = command.map((part) => `"${part.replaceAll('"', '""')}"`).join(' ')
  return { file: 'cmd.exe', args: ['/d', '/s', '/c', `"${line}"`], verbatim: true }
}

/** Start one program. The command comes from the recipe, which a person wrote. */
export function start({ command, cwd, env, log }: Start): Running {
  const { file, args, verbatim } = openable(command)
  const child = spawn(file, args, {
    cwd,
    env,
    detached: process.platform !== 'win32',
    windowsHide: true,
    windowsVerbatimArguments: verbatim,
    stdio: 'pipe',
  })
  const output = createWriteStream(log, { flags: 'a' })
  const listeners: (() => void)[] = []
  let text = ''
  const keep = (data: string) => {
    text = (text + data).slice(-4000)
    output.write(data)
    for (const listener of listeners) listener()
  }
  child.stdout.setEncoding('utf8').on('data', keep)
  child.stderr.setEncoding('utf8').on('data', keep)
  const ended = new Promise<number | null>((done) => {
    child.on('error', (error) => {
      keep(`\n[não abriu: ${error.message}]`)
      done(null)
    })
    // A program left in the background keeps the output open. It must not hold who started it.
    let release: NodeJS.Timeout | undefined
    child.on('exit', () => {
      release = setTimeout(() => {
        child.stdout.destroy()
        child.stderr.destroy()
      }, 1000)
    })
    child.on('close', (code) => {
      clearTimeout(release)
      output.end()
      done(code)
    })
  })
  const stop = async () => {
    endTree(child)
    await ended
  }
  return { child, tail: () => text.trim(), ended, onOutput: (it) => listeners.push(it), stop }
}

/** A port that nobody uses at this moment. */
export const freePort = () =>
  new Promise<number>((done, fail) => {
    const server = createServer()
    server.on('error', fail)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      const port = typeof address === 'object' && address ? address.port : 0
      server.close(() => done(port))
    })
  })
