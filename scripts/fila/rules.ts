/** Pure rules of the laboratory queue: who gets a slot, who waits and what must stop. */
import { isRecord } from '../../src/contracts/record.js'

/** Reserved for the queue: it only ever stops Compose projects with this prefix. */
export const PREFIX = 'fila-'
/** Whether the queue may stop this Compose project. */
export const owned = (project: string) => project.startsWith(PREFIX)

export type Kind = 'leve' | 'navegador' | 'medicao'
type Machine = 'servidor' | 'pc'

export const SLOTS: Record<Kind, number> = { leve: 1, navegador: 2, medicao: 3 }
export const LIMITS = {
  slots: 3,
  serverMemory: 4096,
  serverReserve: 512,
  pcReserve: 2560,
  pcMemory: 3072,
  /** Extra room required to open Docker on this computer. */
  dockerCost: 1024,
  /** Assumed for a container started outside the queue without a memory limit. */
  unknownMemory: 512,
  /** Seconds a slot survives without a sign of life, and a waiter without asking again. */
  beat: 90,
  waiter: 60,
}

export interface Ask {
  id: string
  kind: Kind
  project: string
  memory: number
  cpus: number
  since: number
  minutes: number
  /** Taken by `pedir`: nobody renews it, so it lasts until the deadline. */
  held: boolean
}
export type Lease = Ask & { deadline: number }
type Waiter = Ask & { seen: number }
interface State {
  active: Lease[]
  waiting: Waiter[]
  /** Docker Desktop session the queue itself opened, and so may close. */
  openedDocker?: string
}
export interface Container {
  name: string
  image: string
  project: string
  memory: number
  cpus: number
}
export interface Snapshot {
  now: number
  free: number
  containers: Container[]
  beats: Record<string, number>
  state: State
  /** Docker is not answering on this machine, so nothing can start there. */
  closed?: boolean
}
export interface Change {
  state: State
  stop?: string[]
  beats?: Record<string, number>
  drop?: string[]
  watch?: Lease[]
}
export interface Decision<Result> {
  change?: Change
  result: Result
}
/** Check a state read back from disk or from the server. */
export function isState(value: unknown): value is State {
  return isRecord(value) && Array.isArray(value.active) && Array.isArray(value.waiting)
}

/** One machine. `transact` reads and writes under an exclusive lock on that machine. */
export interface Host {
  label: Machine
  ignore: string[]
  transact<Result>(apply: (snapshot: Snapshot) => Decision<Result>): Promise<Result>
}

const inspectFields = [
  '{{.Name}}',
  '{{.Config.Image}}',
  '{{index .Config.Labels "com.docker.compose.project"}}',
  '{{.HostConfig.Memory}}',
  '{{.HostConfig.NanoCpus}}',
]
export const INSPECT_FORMAT = inspectFields.join('|')

/** Read one line produced by `docker inspect` with `INSPECT_FORMAT`. */
export function parseContainer(line: string): Container {
  const [name = '', image = '', project = '', memory = '0', cpus = '0'] = line.split('|')
  return {
    name: name.replace(/^\//, ''),
    image,
    project: project === '<no value>' ? '' : project,
    memory: Math.ceil(Number(memory) / 1024 / 1024),
    cpus: Number(cpus) / 1e9,
  }
}

/** Match a container or project name against the configured services of the house. */
export function ignored(patterns: string[], ...names: string[]) {
  return patterns.some((pattern) =>
    names.some((name) =>
      pattern.endsWith('*') ? name.startsWith(pattern.slice(0, -1)) : name === pattern,
    ),
  )
}

/** Laboratories started by someone who does not use the queue, grouped by project. */
export function outsiders(snapshot: Snapshot, patterns: string[]) {
  const leased = new Set(snapshot.state.active.map((lease) => lease.project))
  const groups = new Map<string, { slots: number; memory: number }>()
  for (const item of snapshot.containers) {
    if (leased.has(item.project) || ignored(patterns, item.name, item.project)) continue
    const key = item.project || item.name
    const group = groups.get(key) ?? { slots: 1, memory: 0 }
    if (/playwright|chrom|browser|naveg/i.test(item.image + ' ' + key)) group.slots = 2
    group.memory += item.memory || LIMITS.unknownMemory
    groups.set(key, group)
  }
  return groups
}

// Projects of the queue that are running without a slot: the queue's own orphans.
function orphans(containers: Container[], slots: Lease[]) {
  const inUse = new Set(slots.map((lease) => lease.project))
  return [...new Set(containers.map((item) => item.project))].filter(
    (project) => owned(project) && !inUse.has(project),
  )
}

/** A live sign of life with no slot in the state: somebody erased the queue by hand. */
export function lost({ now, beats, state }: Snapshot) {
  return Object.entries(beats).some(
    ([id, expires]) => expires > now && !state.active.some((lease) => lease.id === id),
  )
}

/** Drop dead slots and waiters, and stop what is left running without a slot. */
export function sweep(snapshot: Snapshot): Required<Omit<Change, 'beats' | 'watch'>> {
  const { now, beats, state } = snapshot
  const alive = state.active.filter((lease) => (beats[lease.id] ?? 0) > now && lease.deadline > now)
  return {
    state: {
      ...state,
      active: alive,
      waiting: state.waiting.filter((waiter) => now - waiter.seen <= LIMITS.waiter),
    },
    drop: state.active.filter((lease) => !alive.includes(lease)).map((lease) => lease.id),
    // Without the whole state, what looks like a leftover may be somebody's laboratory.
    stop: lost(snapshot) ? [] : orphans(snapshot.containers, alive),
  }
}

// Only a lack of room holds the line; a busy project is the problem of that request alone.
interface Refusal {
  reason: string
  holds: boolean
}

function serverRefusal(snapshot: Snapshot, ask: Ask, patterns: string[]) {
  const others = [...outsiders(snapshot, patterns).values()]
  const leases = snapshot.state.active
  const slots =
    others.reduce((total, group) => total + group.slots, 0) +
    leases.reduce((total, lease) => total + SLOTS[lease.kind], 0)
  const promised = leases.reduce((total, lease) => total + lease.memory, 0)
  const memory = others.reduce((total, group) => total + group.memory, promised)
  if (slots + SLOTS[ask.kind] > LIMITS.slots) return `sem vaga (${slots} de 3 ocupadas)`
  if (memory + ask.memory > LIMITS.serverMemory) return 'a soma de memória passaria de 4 GB'
  // Deliberately pessimistic: a slot keeps all it declared, even what it already uses.
  if (snapshot.free - promised - ask.memory < LIMITS.serverReserve) return 'pouca memória livre'
  return null
}

function pcRefusal(snapshot: Snapshot, ask: Ask, patterns: string[]) {
  if (snapshot.closed) return 'o Docker está fechado'
  if (snapshot.state.active.length || outsiders(snapshot, patterns).size)
    return 'já há um laboratório ligado'
  if (ask.memory > LIMITS.pcMemory) return 'o laboratório passa de 3 GB'
  if (snapshot.free - ask.memory < LIMITS.pcReserve)
    return `não sobrariam 2,5 GB livres (há ${snapshot.free} MB)`
  return null
}

function refusal(
  snapshot: Snapshot,
  ask: Ask,
  host: Pick<Host, 'label' | 'ignore'>,
): Refusal | null {
  if (snapshot.state.active.some((lease) => lease.project === ask.project))
    return { reason: 'o projeto já está em uma vaga', holds: false }
  const rule = host.label === 'servidor' ? serverRefusal : pcRefusal
  const reason = rule(snapshot, ask, host.ignore)
  return reason ? { reason, holds: true } : null
}

/** Next expiry written on the machine that holds the slot. */
function nextBeat(lease: Lease, now: number) {
  return lease.held ? lease.deadline : Math.min(now + LIMITS.beat, lease.deadline)
}

/** Grant the slot when it is this request's turn and it fits; otherwise keep it in line. */
export function ask(
  snapshot: Snapshot,
  wanted: Ask,
  host: Pick<Host, 'label' | 'ignore'>,
): Decision<{ lease: Lease | null; reason: string }> {
  const clean = sweep(snapshot)
  // Projects about to be stopped, in this same transaction, no longer occupy anything.
  const containers = snapshot.containers.filter((item) => !clean.stop.includes(item.project))
  const view = { ...snapshot, containers, state: clean.state }
  const line = [
    ...clean.state.waiting.filter((waiter) => waiter.id !== wanted.id),
    { ...wanted, seen: snapshot.now },
  ].sort((left, right) => left.since - right.since || left.id.localeCompare(right.id))
  const ahead = line.slice(
    0,
    line.findIndex((waiter) => waiter.id === wanted.id),
  )
  // The server is first come, first served for room, so a measurement never starves.
  // On the PC an earlier request that does not fit there does not hold the others back.
  const blocked = ahead.some((waiter) => {
    const refused = refusal(view, waiter, host)
    return host.label === 'servidor' ? (refused?.holds ?? true) : !refused
  })
  const reason = blocked ? 'há pedidos na frente' : refusal(view, wanted, host)?.reason
  if (reason)
    return {
      change: { ...clean, state: { ...clean.state, waiting: line } },
      result: { lease: null, reason },
    }
  const lease: Lease = { ...wanted, deadline: snapshot.now + wanted.minutes * 60 }
  return {
    change: {
      ...clean,
      state: {
        ...clean.state,
        active: [...clean.state.active, lease],
        waiting: line.filter((waiter) => waiter.id !== wanted.id),
      },
      beats: { [lease.id]: nextBeat(lease, snapshot.now) },
      watch: [lease],
    },
    result: { lease, reason: '' },
  }
}

function limitProblem(lease: Lease, containers: Container[]) {
  const own = containers.filter((item) => item.project === lease.project)
  if (own.some((item) => !item.memory || !item.cpus))
    return 'há contêiner sem limite de memória ou de processador'
  if (own.reduce((total, item) => total + item.memory, 0) > lease.memory)
    return `os contêineres somam mais que ${lease.memory} MB`
  if (own.reduce((total, item) => total + item.cpus, 0) > lease.cpus + 0.001)
    return `os contêineres somam mais que ${lease.cpus} de processador`
  return ''
}

/** Sign of life. Also reports a slot that was lost or a laboratory above its limits. */
export function renew(snapshot: Snapshot, id: string) {
  const clean = sweep(snapshot)
  const lease = clean.state.active.find((item) => item.id === id)
  return {
    change: { ...clean, beats: lease ? { [id]: nextBeat(lease, snapshot.now) } : {} },
    result: {
      problem: lease ? limitProblem(lease, snapshot.containers) : 'a vaga venceu',
    },
  }
}

/** Give the slot back, stopping only the containers of its own project. */
export function release(snapshot: Snapshot, id: string) {
  const clean = sweep(snapshot)
  const lease = clean.state.active.find((item) => item.id === id)
  const active = clean.state.active.filter((item) => item.id !== id)
  const waiting = clean.state.waiting.filter((item) => item.id !== id)
  return {
    change: {
      state: { ...clean.state, active, waiting },
      // The project of the slot is stopped even if no container of it was seen.
      stop: [
        ...new Set([
          ...(lost(snapshot) ? [] : orphans(snapshot.containers, active)),
          lease?.project ?? '',
        ]),
      ].filter(owned),
      drop: lease ? [...clean.drop, id] : clean.drop,
    },
    result: snapshot.state.active.find((item) => item.id === id) ?? null,
  }
}
