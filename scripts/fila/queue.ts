import { requireThat } from '../../src/core/shared/assertions.js'
import type { Local } from './local.js'
import {
  type Ask,
  ask,
  type Decision,
  type Host,
  ignored,
  type Lease,
  LIMITS,
  lost,
  owned,
  PREFIX,
  release,
  renew,
  type Snapshot,
} from './rules.js'

export interface Queue {
  server: Host | null
  pc: Local
  log: (message: string) => void
  pause: (ms: number, signal?: AbortSignal) => Promise<unknown>
}
export interface Slot {
  host: Host
  lease: Lease
}

/** Read the machine of `host`, telling the person when its queue was tampered with. */
export function transact<Result>(
  queue: Queue,
  host: Host,
  apply: (snapshot: Snapshot) => Decision<Result>,
) {
  return host.transact((snapshot) => {
    if (lost(snapshot))
      queue.log(
        `${host.label}: há sinal de vida sem vaga (o estado da fila foi apagado?). ` +
          'Não vou parar sobras agora.',
      )
    return apply(snapshot)
  })
}

async function fromServer(queue: Queue, wanted: Ask) {
  const server = queue.server
  if (!server) return { slot: null, reason: '' }
  try {
    const answer = await transact(queue, server, (snapshot) => ask(snapshot, wanted, server))
    return { slot: answer.lease && { host: server, lease: answer.lease }, reason: answer.reason }
  } catch (error) {
    return { slot: null, reason: error instanceof Error ? error.message : String(error) }
  }
}

// Why this computer can never take the request, or an empty string.
function neverOnPc(queue: Queue, wanted: Ask) {
  // Only `usar` watches the limits of what it starts, so `pedir` stays off this computer.
  if (wanted.held) return 'no computador só o usar pega vaga'
  if (wanted.kind === 'medicao' && queue.server) return 'uma medição nunca muda de máquina'
  if (wanted.memory > LIMITS.pcMemory) return 'no computador o teto é 3 GB'
  if (wanted.memory > queue.pc.room) return 'o computador não tem memória para isso'
  return ''
}

// Check what was asked and give it the name the queue is allowed to stop.
function admit(queue: Queue, wanted: Ask): Ask {
  const { project, memory } = wanted
  requireThat(!owned(project), `O prefixo ${PREFIX} é da fila: informe o projeto sem ele`)
  const house = [...(queue.server?.ignore ?? []), ...queue.pc.ignore]
  requireThat(!ignored(house, project), project + ' é um serviço da casa')
  const tooBig = memory > LIMITS.serverMemory
  const why = neverOnPc(queue, wanted)
  const server = queue.server && tooBig ? 'o servidor aceita no máximo 4 GB e ' : ''
  requireThat((queue.server && !tooBig) || !why, 'Este pedido nunca vai caber: ' + server + why)
  return { ...wanted, project: PREFIX + project }
}

async function fromPc(queue: Queue, wanted: Ask) {
  if (neverOnPc(queue, wanted)) return { slot: null, reason: '' }
  const pc = queue.pc
  try {
    await pc.prepare(wanted)
    const answer = await transact(queue, pc, (snapshot) => ask(snapshot, wanted, pc))
    // Do not keep a Docker we opened and could not use.
    if (!answer.lease) await tidy(queue)
    return { slot: answer.lease && { host: pc, lease: answer.lease }, reason: answer.reason }
  } catch (error) {
    return { slot: null, reason: error instanceof Error ? error.message : String(error) }
  }
}

// Closing Docker is housekeeping: failing at it must not lose or misreport a slot.
async function tidy(queue: Queue) {
  try {
    await queue.pc.tidy()
  } catch {
    queue.log('Não consegui fechar o Docker Desktop; feche quando quiser.')
  }
}

/** Leave both lines; a slot already taken is untouched. */
async function leave(queue: Queue, id: string, hosts: (Host | null)[]) {
  for (const host of hosts) {
    if (!host) continue
    try {
      await host.transact((snapshot) => {
        const waiting = snapshot.state.waiting.filter((waiter) => waiter.id !== id)
        return { change: { state: { ...snapshot.state, waiting } }, result: null }
      })
    } catch {
      queue.log('Não saí da fila agora; o pedido vence sozinho em um minuto.')
    }
  }
}

async function attempt(queue: Queue, wanted: Ask) {
  const server = await fromServer(queue, wanted)
  if (server.slot) {
    await leave(queue, wanted.id, [queue.pc])
    await tidy(queue)
    return { slot: server.slot, reason: '' }
  }
  const pc = await fromPc(queue, wanted)
  if (pc.slot) await leave(queue, wanted.id, [queue.server])
  const reasons = [server.reason && 'servidor: ' + server.reason, pc.reason && 'PC: ' + pc.reason]
  return { slot: pc.slot, reason: reasons.filter(Boolean).join('; ') }
}

/** Wait in line until the server, or this computer, has room. */
export async function acquire(
  queue: Queue,
  request: Ask,
  { waitMs, signal }: { waitMs: number; signal?: AbortSignal },
): Promise<Slot> {
  const wanted = admit(queue, request)
  const limit = Date.now() + waitMs
  let told = ''
  try {
    for (;;) {
      signal?.throwIfAborted()
      const { slot, reason } = await attempt(queue, wanted)
      if (slot) return slot
      if (reason !== told) queue.log('Na fila. ' + reason)
      told = reason
      if (Date.now() >= limit) throw new Error('Não houve vaga no tempo de espera. ' + reason)
      await queue.pause(5000, signal)
    }
  } catch (error) {
    await leave(queue, wanted.id, [queue.server, queue.pc])
    await tidy(queue)
    throw error
  }
}

/** Stop the containers of the slot, confirm it and report the free memory. */
export async function giveBack(queue: Queue, host: Host, id: string) {
  const lease = await transact(queue, host, (snapshot) => release(snapshot, id))
  if (!lease) return false
  const after = await host.transact((snapshot) => ({
    result: {
      left: snapshot.containers.filter((item) => item.project === lease.project),
      free: snapshot.free,
    },
  }))
  if (after.left.length)
    throw new Error('Continuam ligados: ' + after.left.map((item) => item.name).join(', '))
  if (host.label === 'pc') await tidy(queue)
  queue.log(
    `Vaga devolvida (${host.label}). Contêineres de ${lease.project} parados. ` +
      `Memória livre: ${after.free} MB.`,
  )
  return true
}

/** Sign of life of a slot. Returns why the work must stop, or an empty string. */
export async function heartbeat(host: Host, id: string) {
  const { problem } = await host.transact((snapshot) => renew(snapshot, id))
  return problem
}
