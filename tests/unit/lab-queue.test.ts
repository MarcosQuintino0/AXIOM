import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { setTimeout as pause } from 'node:timers/promises'

import { loadConfig } from '../../scripts/fila/config.js'
import { localHost } from '../../scripts/fila/local.js'
import { acquire, giveBack, type Queue } from '../../scripts/fila/queue.js'
import type { Ask, Container, Host, Snapshot } from '../../scripts/fila/rules.js'
import { serverHost } from '../../scripts/fila/server.js'
import { use } from '../../scripts/fila/use.js'

const lab = (project: string, extra: Partial<Container> = {}): Container => ({
  name: project + '-app-1',
  image: 'alpine',
  project,
  memory: 32,
  cpus: 0.1,
  ...extra,
})

/** A server in memory, with its own lock, containers and clock. */
function fakeServer() {
  const world = {
    now: 1000,
    free: 6000,
    down: false,
    stopFails: false,
    containers: [] as Container[],
    beats: {} as Record<string, number>,
    state: { active: [], waiting: [] } as Snapshot['state'],
  }
  let turn: Promise<unknown> = Promise.resolve()
  const host: Host = {
    label: 'servidor',
    ignore: ['monitoramento'],
    transact(apply) {
      const next = turn.then(async () => {
        if (world.down) throw new Error('Servidor sem resposta')
        await pause(1)
        const { change, result } = apply(structuredClone(world))
        if (!change) return result
        if (change.stop?.length && world.stopFails) throw new Error('docker stop falhou')
        const stopped = new Set(change.stop)
        world.containers = world.containers.filter((item) => !stopped.has(item.project))
        for (const id of change.drop ?? []) delete world.beats[id]
        Object.assign(world.beats, change.beats)
        world.state = change.state
        return result
      })
      turn = next.catch(() => null)
      return next
    },
  }
  return { world, host }
}

/** The real queue of this computer over a simulated Docker. */
function fakePc(t: TestContext, { free = 6000, open = true } = {}) {
  const folder = mkdtempSync(join(tmpdir(), 'qa-fila-'))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  const world = { open, containers: [] as Container[], calls: [] as string[] }
  const docker = async (...args: string[]) => {
    const [verb = '', ...rest] = args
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
  const host = localHost({ folder, ignore: [], docker, free: () => free, watch: () => undefined })
  return { world, host }
}

function queueOf(server: Host | null, pc: Queue['pc']): Queue {
  return { server, pc, log: () => undefined, pause: () => pause(5) }
}

let order = 0
function wanted(project: string, extra: Partial<Ask> = {}): Ask {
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
const now = { waitMs: 0 }

test('four simultaneous requests fill three server slots and the fourth uses this computer', async (t) => {
  const server = fakeServer()
  const pc = fakePc(t)
  const queue = queueOf(server.host, pc.host)
  const slots = await Promise.all(
    ['um', 'dois', 'tres', 'quatro'].map((name) => acquire(queue, wanted(name), now)),
  )
  assert.deepEqual(slots.map((slot) => slot.host.label).sort(), [
    'pc',
    'servidor',
    'servidor',
    'servidor',
  ])
  assert.equal(server.world.state.active.length, 3)
})

test('concurrent processes never put two laboratories on this computer', async (t) => {
  const pc = fakePc(t)
  const results = await Promise.allSettled(
    ['um', 'dois', 'tres', 'quatro'].map((name) =>
      acquire(queueOf(null, pc.host), wanted(name), now),
    ),
  )
  assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1)
})

test('a waiting measurement runs alone and is not overtaken by lighter requests', async (t) => {
  const server = fakeServer()
  const pc = fakePc(t, { free: 100 })
  const queue = queueOf(server.host, pc.host)
  const first = await acquire(queue, wanted('leve-1'), now)
  const measurement = acquire(queue, wanted('medicao', { kind: 'medicao' }), { waitMs: 5000 })
  await pause(20)
  await assert.rejects(acquire(queue, wanted('leve-2'), now), /há pedidos na frente/)
  await giveBack(queue, first.host, first.lease.id)
  assert.equal((await measurement).host.label, 'servidor')
  await assert.rejects(acquire(queue, wanted('leve-3'), now), /sem vaga/)
})

test('an expired slot returns and only the containers of its project stop', async (t) => {
  const server = fakeServer()
  const queue = queueOf(server.host, fakePc(t).host)
  await acquire(queue, wanted('travada', { kind: 'navegador' }), now)
  server.world.containers = [lab('travada'), lab('vizinha')]
  server.world.now += 91
  const next = await acquire(queue, wanted('nova', { kind: 'navegador' }), now)
  assert.equal(next.host.label, 'servidor')
  assert.deepEqual(
    server.world.containers.map((item) => item.project),
    ['vizinha'],
  )
})

test('laboratories started outside the queue occupy the server, house services do not', async (t) => {
  const server = fakeServer()
  const queue = queueOf(server.host, fakePc(t, { free: 100 }).host)
  server.world.containers = [
    lab('monitoramento', { memory: 0 }),
    lab('alheio-navegadores', { image: 'playwright' }),
    lab('alheio-api'),
  ]
  await assert.rejects(acquire(queue, wanted('minha'), now), /sem vaga \(3 de 3/)
  server.world.containers.pop()
  assert.equal((await acquire(queue, wanted('minha'), now)).host.label, 'servidor')
})

test('with the server down the computer is used, except for timing measurements', async (t) => {
  const server = fakeServer()
  server.world.down = true
  const queue = queueOf(server.host, fakePc(t).host)
  await assert.rejects(
    acquire(queue, wanted('tempo', { kind: 'medicao' }), now),
    /Servidor sem resposta/,
  )
  assert.equal((await acquire(queue, wanted('api'), now)).host.label, 'pc')
})

test('without enough free memory the request stays in line', async (t) => {
  const pc = fakePc(t, { free: 2700 })
  await assert.rejects(
    acquire(queueOf(null, pc.host), wanted('grande'), now),
    /não sobrariam 2,5 GB livres/,
  )
})

test('Docker is closed again only when the queue opened it', async (t) => {
  for (const open of [false, true]) {
    const pc = fakePc(t, { open })
    const queue = queueOf(null, pc.host)
    const slot = await acquire(queue, wanted('lab-' + open), now)
    pc.world.containers = [lab('lab-' + open)]
    await giveBack(queue, slot.host, slot.lease.id)
    assert.equal(pc.world.containers.length, 0)
    assert.equal(pc.world.open, open)
    assert.equal(pc.world.calls.includes('desktop stop'), !open)
  }
})

test('a failed stop is reported and keeps the slot for another attempt', async (t) => {
  const server = fakeServer()
  const queue = queueOf(server.host, fakePc(t).host)
  const slot = await acquire(queue, wanted('presa'), now)
  server.world.stopFails = true
  await assert.rejects(giveBack(queue, slot.host, slot.lease.id), /docker stop falhou/)
  assert.equal(server.world.state.active.length, 1)
  server.world.stopFails = false
  assert.equal(await giveBack(queue, slot.host, slot.lease.id), true)
  assert.equal(server.world.state.active.length, 0)
})

test('the slot is given back when the command fails', async (t) => {
  const server = fakeServer()
  const code = await use(queueOf(server.host, fakePc(t).host), wanted('falha'), {
    command: [process.execPath, '-e', 'process.exit(process.env.LAB_ONDE === "servidor" ? 7 : 1)'],
    waitMs: 0,
    remote: { ssh: 'meu-servidor', docker: 'sudo docker' },
  })
  assert.equal(code, 7)
  assert.equal(server.world.state.active.length, 0)
})

test('a laboratory without resource limits stops the command and returns the slot', async (t) => {
  const server = fakeServer()
  const request = wanted('solto')
  const running = use(queueOf(server.host, fakePc(t).host), request, {
    command: [process.execPath, '-e', 'setTimeout(() => {}, 30000)'],
    waitMs: 0,
    remote: null,
    beatMs: 20,
  })
  await pause(50)
  server.world.containers = [lab('solto', { memory: 0 })]
  assert.equal(await running, 1)
  assert.equal(server.world.containers.length, 0)
})

test('the server host sends its script once and applies the decision it sends back', async () => {
  const sent: string[] = []
  let installed = false
  const answer = `
    process.stdout.write('now 500\\nfree 4000\\ncontainer /a-1|img|a|33554432|100000000\\nready\\n')
    let reply = ''
    process.stdin.on('data', (chunk) => (reply += chunk))
    process.stdin.on('end', () => {
      process.stderr.write(reply)
      console.log('done')
    })`
  const host = serverHost(
    { ssh: 'meu-servidor', docker: 'docker', folder: 'fila', ignore: [] },
    (command) => {
      sent.push(command)
      const script = command.startsWith('mkdir')
        ? 'process.stdin.resume()'
        : installed
          ? answer
          : 'process.exit(42)'
      installed ||= command.startsWith('mkdir')
      return spawn(process.execPath, ['-e', script])
    },
  )
  const seen = await host.transact((snapshot) => ({
    change: { state: snapshot.state, stop: ['a'] },
    result: snapshot,
  }))
  assert.equal(seen.free, 4000)
  assert.deepEqual(seen.containers, [
    { name: 'a-1', image: 'img', project: 'a', memory: 32, cpus: 0.1 },
  ])
  assert.equal(sent.filter((command) => command.startsWith('mkdir')).length, 1)
})

test('without a configuration file only this computer is used', () => {
  assert.deepEqual(loadConfig(join(tmpdir(), 'ausente', 'laboratorio.json')), {
    server: null,
    pcIgnore: [],
  })
})
