import { type ChildProcess, execFileSync, spawn } from 'node:child_process'

import { acquire, giveBack, heartbeat, type Queue, type Slot } from './queue.js'
import { type Ask, LIMITS } from './rules.js'

export interface UseOptions {
  command: string[]
  waitMs: number
  remote: { ssh: string; docker: string } | null
  beatMs?: number
}
const signals = ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK'] as const
const graceMs = 10_000

/** What a laboratory needs to know about its slot. */
export function variables({ host, lease }: Slot, remote: UseOptions['remote']) {
  const server = host.label === 'servidor' ? remote : null
  return {
    LAB_ONDE: host.label,
    LAB_SSH: server?.ssh ?? '',
    LAB_DOCKER: server?.docker ?? 'docker',
    LAB_VAGA: lease.id,
    LAB_PROJETO: lease.project,
    LAB_MEMORIA: String(lease.memory),
    LAB_CPUS: String(lease.cpus),
    COMPOSE_PROJECT_NAME: lease.project,
  }
}

function killTree(child: ChildProcess) {
  if (process.platform === 'win32' && child.pid) {
    try {
      execFileSync('taskkill', ['/T', '/F', '/PID', String(child.pid)], { stdio: 'ignore' })
    } catch {
      child.kill()
    }
  } else child.kill('SIGKILL')
}

function watchSlot(queue: Queue, slot: Slot, beatMs: number, stopWork: (problem: string) => void) {
  let seen = Date.now()
  let busy = false
  async function beat() {
    busy = true
    try {
      const problem = await heartbeat(slot.host, slot.lease.id)
      seen = Date.now()
      if (problem) stopWork(problem)
    } catch {
      if (Date.now() - seen > LIMITS.beat * 1000) stopWork('sem contato com a fila')
      else queue.log('Não consegui renovar a vaga; vou tentar de novo.')
    } finally {
      busy = false
    }
  }
  return setInterval(() => {
    if (!busy) void beat()
  }, beatMs)
}

async function execute(queue: Queue, slot: Slot, options: UseOptions, signal: AbortSignal) {
  const [program = '', ...args] = options.command
  if (signal.aborted) return 130
  const child = spawn(program, args, {
    stdio: 'inherit',
    env: { ...process.env, ...variables(slot, options.remote) },
  })
  let failed = false
  let grace: NodeJS.Timeout | undefined
  const interrupted = () => (grace = setTimeout(() => killTree(child), graceMs))
  signal.addEventListener('abort', interrupted)
  const timer = watchSlot(queue, slot, options.beatMs ?? 15_000, (problem) => {
    queue.log('Parando o comando: ' + problem)
    failed = true
    killTree(child)
  })
  try {
    const code = await new Promise<number>((resolve) => {
      child.on('error', (error) => {
        queue.log('Não consegui rodar o comando: ' + error.message)
        resolve(127)
      })
      child.on('exit', (status) => resolve(status ?? 1))
    })
    if (signal.aborted) return 130
    return failed ? 1 : code
  } finally {
    clearInterval(timer)
    clearTimeout(grace)
    signal.removeEventListener('abort', interrupted)
  }
}

/** Ask for a slot, run the command keeping it alive and always give it back. */
export async function use(queue: Queue, wanted: Ask, options: UseOptions) {
  const abort = new AbortController()
  const interrupt = () => abort.abort(new Error('Interrompido'))
  for (const name of signals) process.on(name, interrupt)
  try {
    const slot = await acquire(queue, wanted, { waitMs: options.waitMs, signal: abort.signal })
    queue.log(`Vaga ${slot.lease.id} no ${slot.host.label}.`)
    let code = 1
    try {
      code = await execute(queue, slot, options, abort.signal)
    } finally {
      try {
        await giveBack(queue, slot.host, slot.lease.id)
      } catch (error) {
        queue.log(
          `Não consegui devolver: ${error instanceof Error ? error.message : String(error)}. ` +
            `O vigia para os contêineres quando a vaga vencer (até ${LIMITS.beat} s). ` +
            `Para tentar agora: npm run lab -- devolver ${slot.lease.id}`,
        )
        code ||= 1
      }
    }
    return code
  } finally {
    for (const name of signals) process.off(name, interrupt)
  }
}
