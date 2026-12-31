import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { setTimeout as pause } from 'node:timers/promises'

import { loadConfig } from '../../scripts/fila/config.js'
import { acquire, giveBack } from '../../scripts/fila/queue.js'
import { SERVER_LIMITS } from '../../scripts/fila/rules.js'
import { serverHost } from '../../scripts/fila/server.js'
import { use } from '../../scripts/fila/use.js'
import { fakePc, fakeServer, lab, now, queueOf, wanted } from '../support/lab-queue.js'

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
  server.world.containers = [lab('fila-travada'), lab('vizinha')]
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
    pc.world.containers = [lab('fila-lab-' + open)]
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
    beatMs: 20,
  })
  await pause(50)
  server.world.containers = [lab('fila-solto', { memory: 0 })]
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
    {
      name: 'servidor',
      ssh: 'meu-servidor',
      docker: 'docker',
      folder: 'fila',
      ignore: [],
      limits: SERVER_LIMITS,
    },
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
    servers: [],
    pcIgnore: [],
  })
})
