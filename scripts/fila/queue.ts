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
  neverOnServer,
  Offline,
  owned,
  PREFIX,
  release,
  renew,
  SERVER_LIMITS,
  type Snapshot,
} from './rules.js'

export interface Queue {
  /** In order of preference. */
  servers: Host[]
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
        `${host.name}: há sinal de vida sem vaga (o estado da fila foi apagado?). ` +
          'Não vou parar sobras agora.',
      )
    return apply(snapshot)
  })
}

/** What a machine answered. `off` means that the request left no trace there. */
interface Answer {
  slot: Slot | null
  reason: string
  off: boolean
}

async function fromServer(queue: Queue, server: Host, wanted: Ask): Promise<Answer> {
  try {
    const answer = await transact(queue, server, (snapshot) => ask(snapshot, wanted, server))
    const slot = answer.lease && { host: server, lease: answer.lease }
    return { slot, reason: answer.reason, off: false }
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    return { slot: null, reason, off: error instanceof Offline }
  }
}

// Why this computer can never take the request, or an empty string.
function neverOnPc(queue: Queue, wanted: Ask, only?: string) {
  if (only) return 'o pedido escolheu o servidor'
  // Only `usar` watches the limits of what it starts, so `pedir` stays off this computer.
  if (wanted.held) return 'no computador só o usar pega vaga'
  if (wanted.kind === 'medicao' && queue.servers.length)
    return 'uma medição nunca vai para o computador'
  if (wanted.memory > LIMITS.pcMemory) return 'no computador o teto é 3 GB'
  if (wanted.memory > queue.pc.room) return 'o computador não tem memória para isso'
  return ''
}

const unfit = (server: Host, wanted: Ask) => neverOnServer(wanted, server.limits ?? SERVER_LIMITS)

/** Servers that could take the request one day, in order of preference. */
function candidates(queue: Queue, wanted: Ask, only?: string) {
  return queue.servers.filter((server) => (!only || server.name === only) && !unfit(server, wanted))
}

// Check what was asked and give it the name the queue is allowed to stop.
function admit(queue: Queue, wanted: Ask, only?: string): Ask {
  const { project } = wanted
  requireThat(!owned(project), `O prefixo ${PREFIX} é da fila: informe o projeto sem ele`)
  const house = [...queue.servers, queue.pc].flatMap((host) => host.ignore)
  requireThat(!ignored(house, project), project + ' é um serviço da casa')
  const names = queue.servers.map((server) => server.name)
  requireThat(
    !only || names.includes(only),
    `Não há servidor "${only}" na configuração. Há: ${names.join(', ') || 'nenhum'}`,
  )
  const why = neverOnPc(queue, wanted, only)
  const servers = queue.servers
    .filter((server) => !only || server.name === only)
    .map((server) => `${server.name} ${unfit(server, wanted)}`)
  requireThat(
    candidates(queue, wanted, only).length || !why,
    'Este pedido nunca vai caber: ' + [...servers, why].join(' e '),
  )
  return { ...wanted, project: PREFIX + project }
}

async function fromPc(queue: Queue, wanted: Ask): Promise<Answer> {
  const pc = queue.pc
  try {
    await pc.prepare(wanted)
    const answer = await transact(queue, pc, (snapshot) => ask(snapshot, wanted, pc))
    // Do not keep a Docker we opened and could not use.
    if (!answer.lease) await tidy(queue)
    const slot = answer.lease && { host: pc, lease: answer.lease }
    return { slot, reason: answer.reason, off: false }
  } catch (error) {
    return { slot: null, reason: error instanceof Error ? error.message : String(error), off: true }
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

// An answer lost on the way may hide a slot already granted, so the request is released, not only
// taken out of the line.
async function leaveOne(queue: Queue, id: string, host: Host) {
  try {
    await host.transact((snapshot) => release(snapshot, id))
  } catch {
    // The same ID may be a slot in use on another machine, so no command is suggested here.
    queue.log(
      `${host.name}: não confirmei a saída da fila. O que sobrou de ${id} lá vence sozinho.`,
    )
  }
}

/** Leave the lines this request is standing in, all at once. */
async function leave(queue: Queue, id: string, lines: Set<Host>) {
  const hosts = [...lines]
  lines.clear()
  await Promise.all(hosts.map((host) => leaveOne(queue, id, host)))
}

interface Choice {
  /** Name of the only server accepted. */
  only: string | undefined
  /** Machines where the request is, or may be, already in line. */
  lines: Set<Host>
}

/** Machines that could take the request one day, from the preferred server to this computer. */
function machines(queue: Queue, wanted: Ask, only?: string): Host[] {
  const servers = candidates(queue, wanted, only)
  return neverOnPc(queue, wanted, only) ? servers : [...servers, queue.pc]
}

// Well below `LIMITS.beat`: the slot needs its first sign of life before it expires.
const leaveMs = 20_000

// One machine granted the slot: the request leaves the other lines.
async function settle(queue: Queue, slot: Slot, lines: Set<Host>, reasons: string[]) {
  lines.delete(slot.host)
  if (reasons.length) queue.log(`Usando ${slot.host.name}. ${reasons.join('; ')}`)
  const left = new AbortController()
  // A machine that hangs keeps being left in the background, without holding this slot.
  await Promise.race([
    leave(queue, slot.lease.id, lines).finally(() => left.abort()),
    queue.pause(leaveMs, left.signal).catch(() => undefined),
  ])
  if (slot.host !== queue.pc) await tidy(queue)
  return { slot, reason: '' }
}

// Ask each machine in turn.
async function attempt(queue: Queue, wanted: Ask, { only, lines }: Choice) {
  const reasons: string[] = []
  for (const host of machines(queue, wanted, only)) {
    const local = host === queue.pc
    const answer = local ? await fromPc(queue, wanted) : await fromServer(queue, host, wanted)
    if (answer.slot) return settle(queue, answer.slot, lines, reasons)
    if (!answer.off) lines.add(host)
    reasons.push(`${local ? 'PC' : host.name}: ${answer.reason}`)
    // Times of two machines do not compare: a measurement stays with the first server that
    // answered it, even if a later contact fails.
    if (wanted.kind === 'medicao' && lines.delete(host)) {
      await leave(queue, wanted.id, lines)
      lines.add(host)
      break
    }
  }
  return { slot: null, reason: reasons.join('; ') }
}

export interface AcquireOptions {
  waitMs: number
  signal?: AbortSignal
  /** Accept only the server with this name, and never this computer. */
  only?: string | undefined
}

/** Wait in line until a server, or this computer, has room. */
export async function acquire(
  queue: Queue,
  request: Ask,
  { waitMs, signal, only }: AcquireOptions,
): Promise<Slot> {
  const wanted = admit(queue, request, only)
  const limit = Date.now() + waitMs
  const lines = new Set<Host>()
  let told = ''
  try {
    for (;;) {
      signal?.throwIfAborted()
      const { slot, reason } = await attempt(queue, wanted, { only, lines })
      if (slot) return slot
      if (reason !== told) queue.log('Na fila. ' + reason)
      told = reason
      if (Date.now() >= limit) throw new Error('Não houve vaga no tempo de espera. ' + reason)
      await queue.pause(5000, signal)
    }
  } catch (error) {
    await leave(queue, wanted.id, lines)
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
    `Vaga devolvida (${host.name}). Contêineres de ${lease.project} parados. ` +
      `Memória livre: ${after.free} MB.`,
  )
  return true
}

/** Sign of life of a slot. Returns why the work must stop, or an empty string. */
export async function heartbeat(host: Host, id: string) {
  const { problem } = await host.transact((snapshot) => renew(snapshot, id))
  return problem
}

/** Give back a slot known only by its ID, wherever it is. A lost answer may have left it twice. */
export async function giveBackAnywhere(queue: Queue, id: string) {
  requireThat(/^[a-f0-9]{8}$/.test(id), 'Informe o ID mostrado por pedir ou estado')
  const failures: unknown[] = []
  const search = async (host: Host) => {
    try {
      return await giveBack(queue, host, id)
    } catch (error) {
      failures.push(error)
      queue.log(`${host.name}: ${error instanceof Error ? error.message : String(error)}`)
      return false
    }
  }
  const answers = await Promise.all([queue.pc, ...queue.servers].map(search))
  const found = answers.some(Boolean)
  // Once found, only a server that is off may stay unchecked: anything else is a failed return.
  const serious = failures.filter((error) => !found || !(error instanceof Offline))
  if (serious.length) throw serious[0]
  if (!found) queue.log('Não há vaga com esse ID: já foi devolvida ou venceu.')
}
