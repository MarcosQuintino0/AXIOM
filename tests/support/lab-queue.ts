/** Simulated server and Docker shared by the tests of the laboratory queue. */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { TestContext } from 'node:test'
import { setTimeout as pause } from 'node:timers/promises'

import { localHost } from '../../scripts/fila/local.js'
import type { Queue } from '../../scripts/fila/queue.js'
import {
  type Ask,
  type Container,
  type Host,
  type Limits,
  Offline,
  SERVER_LIMITS,
  type Snapshot,
} from '../../scripts/fila/rules.js'

export const lab = (project: string, extra: Partial<Container> = {}): Container => ({
  name: project + '-app-1',
  image: 'alpine',
  project,
  memory: 32,
  cpus: 0.1,
  ...extra,
})

/** A server in memory, with its own lock, containers and clock. */
export function fakeServer({
  name = 'servidor',
  ...limits
}: Partial<Limits & { name: string }> = {}) {
  const world = {
    now: 1000,
    free: 6000,
    down: false,
    /** `busy` fails before recording anything; `lost` records and loses the answer. */
    fault: '' as '' | 'busy' | 'lost' | 'hung',
    calls: 0,
    stopFails: false,
    containers: [] as Container[],
    beats: {} as Record<string, number>,
    state: { active: [], waiting: [] } as Snapshot['state'],
  }
  let turn: Promise<unknown> = Promise.resolve()
  const host: Host = {
    label: 'servidor',
    name,
    ignore: ['monitoramento'],
    limits: { ...SERVER_LIMITS, ...limits },
    remote: { ssh: name + '-ssh', docker: 'sudo docker' },
    transact(apply) {
      world.calls += 1
      const next = turn.then(async () => {
        if (world.down) throw new Offline('Servidor sem resposta')
        if (world.fault === 'busy') throw new Error('Trava ocupada')
        if (world.fault === 'hung') await pause(1500)
        await pause(1)
        const { change, result } = apply(structuredClone(world))
        if (!change) return result
        if (change.stop?.length && world.stopFails) throw new Error('docker stop falhou')
        const stopped = new Set(change.stop)
        world.containers = world.containers.filter((item) => !stopped.has(item.project))
        for (const id of change.drop ?? []) delete world.beats[id]
        Object.assign(world.beats, change.beats)
        world.state = change.state
        if (world.fault === 'lost') throw new Error('Resposta perdida')
        return result
      })
      turn = next.catch(() => null)
      return next
    },
  }
  return { world, host }
}

/** The real queue of this computer over a simulated Docker. */
export function fakePc(t: TestContext, { free = 6000, open = true } = {}) {
  const folder = mkdtempSync(join(tmpdir(), 'qa-fila-'))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  const world = { open, session: 1, containers: [] as Container[], calls: [] as string[] }
  const docker = async (...args: string[]) => {
    const [verb = '', ...rest] = args
    if (verb === 'desktop' && rest[0] === 'status')
      return world.open ? 'Status running\nSessionID s' + world.session : 'Status stopped'
    if (verb === 'desktop') {
      world.calls.push('desktop ' + rest[0])
      world.open = rest[0] === 'start'
      return ''
    }
    if (!world.open) throw new Error('Docker fechado')
    const project = rest.join(' ').split('project=')[1]
    if (verb === 'ps')
      return world.containers
        .filter((item) => !project || item.project === project)
        .map((item) => item.name)
        .join('\n')
    if (verb === 'stop') {
      world.calls.push('stop ' + rest.join(' '))
      world.containers = world.containers.filter((item) => !rest.includes(item.name))
      return ''
    }
    return world.containers
      .map((item) =>
        [item.name, item.image, item.project, item.memory * 1048576, item.cpus * 1e9].join('|'),
      )
      .join('\n')
  }
  const host = localHost({
    folder,
    ignore: [],
    docker,
    free: () => free,
    total: () => 16_000,
    watch: () => undefined,
  })
  return { world, host }
}

/** Waits run a hundred times faster than in the real queue. */
export function queueOf(server: Host | Host[] | null, pc: Queue['pc']): Queue {
  return {
    servers: server ? [server].flat() : [],
    pc,
    log: () => undefined,
    pause: (ms, signal) => pause(ms / 100, undefined, signal ? { signal } : {}),
  }
}

let order = 0
export function wanted(project: string, extra: Partial<Ask> = {}): Ask {
  order += 1
  return {
    id: order.toString(16).padStart(8, '0'),
    kind: 'leve',
    project,
    memory: 256,
    cpus: 1,
    since: order,
    minutes: 30,
    held: false,
    ...extra,
  }
}
export const now = { waitMs: 0 }
