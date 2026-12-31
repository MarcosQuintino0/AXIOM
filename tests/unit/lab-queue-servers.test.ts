import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { setTimeout as pause } from 'node:timers/promises'

import { loadConfig } from '../../scripts/fila/config.js'
import { acquire, giveBack, heartbeat } from '../../scripts/fila/queue.js'
import { parseContainer, SERVER_LIMITS } from '../../scripts/fila/rules.js'
import { use } from '../../scripts/fila/use.js'
import { fakePc, fakeServer, lab, now, queueOf, wanted } from '../support/lab-queue.js'

function twoServers(t: TestContext) {
  const strong = fakeServer({ name: 'forte', slots: 6, memory: 16_384, reserve: 4096, cpus: 12 })
  strong.world.free = 24_000
  const weak = fakeServer({ name: 'fraco' })
  const pc = fakePc(t, { free: 100 })
  return { strong, weak, queue: queueOf([strong.host, weak.host], pc.host) }
}

function configOf(t: TestContext, data: unknown) {
  const folder = mkdtempSync(join(tmpdir(), 'qa-fila-config-'))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  const file = join(folder, 'laboratorio.json')
  writeFileSync(file, JSON.stringify(data))
  return () => loadConfig(file)
}

test('the first server of the list is preferred and gets what only fits there', async (t) => {
  const { strong, weak, queue } = twoServers(t)
  const slot = await acquire(queue, wanted('grande', { memory: 12_000, cpus: 10 }), now)
  assert.equal(slot.host.name, 'forte')
  assert.equal(strong.world.state.active.length, 1)
  assert.equal(weak.world.calls, 0)
})

test('with the preferred server off the next one is used', async (t) => {
  const { strong, weak, queue } = twoServers(t)
  strong.world.down = true
  assert.equal((await acquire(queue, wanted('api'), now)).host.name, 'fraco')
  const timing = wanted('tempo', { kind: 'medicao' })
  await giveBack(queue, weak.host, weak.world.state.active[0]?.id ?? '')
  assert.equal((await acquire(queue, timing, now)).host.name, 'fraco')
})

test('a request too big for the server that is on waits for the one that is off', async (t) => {
  const { strong, queue } = twoServers(t)
  strong.world.down = true
  const big = wanted('grande', { memory: 12_000 })
  const waiting = acquire(queue, big, { waitMs: 5000 })
  await pause(30)
  strong.world.down = false
  assert.equal((await waiting).host.name, 'forte')
})

test('a full server passes light work on, but a measurement waits for it', async (t) => {
  const { strong, weak, queue } = twoServers(t)
  const first = await acquire(queue, wanted('cheio', { memory: 16_300 }), now)
  assert.equal((await acquire(queue, wanted('leve'), now)).host.name, 'fraco')
  const measurement = acquire(queue, wanted('tempo', { kind: 'medicao' }), { waitMs: 5000 })
  await pause(30)
  assert.equal(weak.world.state.active.length, 1)
  assert.equal(weak.world.state.waiting.length, 0)
  await giveBack(queue, first.host, first.lease.id)
  assert.equal((await measurement).host.name, 'forte')
  assert.equal(strong.world.state.active.length, 1)
})

test('a slot found elsewhere leaves the line of the server that was full', async (t) => {
  const { strong, queue } = twoServers(t)
  await acquire(queue, wanted('cheio', { memory: 16_300 }), now)
  await acquire(queue, wanted('leve'), now)
  assert.deepEqual(strong.world.state.waiting, [])
})

test('a request that names its server never changes machine', async (t) => {
  const { strong, weak, queue } = twoServers(t)
  const slot = await acquire(queue, wanted('aqui'), { ...now, only: 'fraco' })
  assert.equal(slot.host.name, 'fraco')
  assert.equal(strong.world.calls, 0)
  weak.world.down = true
  await assert.rejects(
    acquire(queue, wanted('depois'), { ...now, only: 'fraco' }),
    /fraco: Servidor sem resposta$/,
  )
  await assert.rejects(
    acquire(queue, wanted('onde'), { ...now, only: 'outro' }),
    /Não há servidor "outro".*forte, fraco/,
  )
  await assert.rejects(
    acquire(queue, wanted('grande', { memory: 5000 }), { ...now, only: 'fraco' }),
    /nunca vai caber: fraco aceita no máximo 4 GB/,
  )
})

test('each server keeps its own limits of slots, memory and processors', async (t) => {
  const { strong, queue } = twoServers(t)
  const only = { ...now, only: 'forte' }
  for (const name of ['um', 'dois', 'tres']) await acquire(queue, wanted(name, { cpus: 3 }), only)
  await assert.rejects(acquire(queue, wanted('cpu', { cpus: 4 }), only), /processador passaria/)
  await assert.rejects(acquire(queue, wanted('ram', { memory: 16_000 }), only), /passaria de 16 GB/)
  for (const name of ['quatro', 'cinco', 'seis']) await acquire(queue, wanted(name), only)
  await assert.rejects(acquire(queue, wanted('sete'), only), /sem vaga \(6 de 6/)
  strong.world.state.active = []
  strong.world.free = 6000
  await assert.rejects(acquire(queue, wanted('folga', { memory: 3000 }), only), /pouca memória/)
})

test('a measurement takes every slot of a larger server', async (t) => {
  const { queue } = twoServers(t)
  const only = { ...now, only: 'forte' }
  await acquire(queue, wanted('tempo', { kind: 'medicao' }), only)
  await assert.rejects(acquire(queue, wanted('leve'), only), /sem vaga \(6 de 6/)
})

test('containers pinned to the same processors count only those', async (t) => {
  assert.equal(parseContainer('/a|img|fila-a|1048576|1000000000|0-5,8').cpuset, '0-5,8')
  const { strong, queue } = twoServers(t)
  const { host, lease } = await acquire(queue, wanted('presas', { cpus: 8 }), now)
  const pinned = (name: string, cpuset: string) => lab('fila-presas', { name, cpus: 6, cpuset })
  strong.world.containers = [pinned('a', '0-5,8-9'), pinned('b', '0-5,8-9')]
  assert.equal(await heartbeat(host, lease.id), '')
  // Different sets may add up, so each limit counts in full.
  strong.world.containers = [pinned('a', '0-5'), pinned('b', '0-3')]
  assert.match(await heartbeat(host, lease.id), /mais que 8 de processador/)
  strong.world.containers = [pinned('a', '0-9'), pinned('b', '0-9')]
  assert.match(await heartbeat(host, lease.id), /mais que 8 de processador/)
  // Pinning alone is not a limit the queue can add up.
  strong.world.containers = [{ ...pinned('a', '0-5'), cpus: 0 }]
  assert.match(await heartbeat(host, lease.id), /sem limite/)
})

test('the command learns the address of the server that took it', async (t) => {
  const { strong, queue } = twoServers(t)
  const check = `const e = process.env
    process.exit(e.LAB_SERVIDOR + e.LAB_SSH + e.LAB_ONDE === process.argv[1] ? 0 : 1)`
  const run = (expected: string) =>
    use(queue, wanted('onde'), { command: [process.execPath, '-e', check, expected], waitMs: 0 })
  assert.equal(await run('forteforte-sshservidor'), 0)
  strong.world.down = true
  assert.equal(await run('fracofraco-sshservidor'), 0)
})

test('the first format still describes one server with the usual limits', (t) => {
  const read = configOf(t, {
    servidor: { ssh: 'meu-servidor', docker: 'sudo docker', ignorar: ['monitoramento'] },
    pc: { ignorar: ['banco*'] },
  })
  assert.deepEqual(read(), {
    servers: [
      {
        name: 'servidor',
        ssh: 'meu-servidor',
        docker: 'sudo docker',
        folder: 'laboratorio/fila',
        ignore: ['monitoramento'],
        limits: SERVER_LIMITS,
      },
    ],
    pcIgnore: ['banco*'],
  })
})

test('a list of servers keeps its order and wins over the first format', (t) => {
  const read = configOf(t, {
    servidor: { ssh: 'antigo' },
    servidores: [
      { nome: 'forte', ssh: 'novo', vagas: 6, memoria: 16384, reserva: 4096, processadores: 12 },
      { ssh: 'antigo' },
    ],
  })
  const { servers } = read()
  assert.deepEqual(
    servers.map((server) => [server.name, server.ssh, server.limits]),
    [
      ['forte', 'novo', { slots: 6, memory: 16384, reserve: 4096, cpus: 12 }],
      ['servidor-2', 'antigo', SERVER_LIMITS],
    ],
  )
})

test('a wrong list of servers is refused with the field at fault', (t) => {
  const refused = (servidores: unknown, message: RegExp) =>
    assert.throws(configOf(t, { servidores }), message)
  refused({ ssh: 'um' }, /"servidores" deve ser uma lista/)
  refused(['um'], /cada servidor deve ser um objeto/)
  refused([{ ssh: 'um', memoria: '16 GB' }], /"memoria" deve ser um número/)
  refused([{ ssh: 'um', vagas: 1.5 }], /"vagas" deve ser um número inteiro/)
  refused([{ ssh: 'um' }, { ssh: 'um' }], /dois servidores com o mesmo "ssh"/)
  refused([{ nome: 'pc', ssh: 'um' }], /"pc" é este computador/)
  refused([{ ssh: 'um; rm -rf x' }], /valor inválido em "ssh"/)
})
