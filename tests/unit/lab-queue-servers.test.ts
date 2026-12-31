import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { setTimeout as pause } from 'node:timers/promises'

import { loadConfig } from '../../scripts/fila/config.js'
import { acquire, giveBack, giveBackAnywhere, heartbeat } from '../../scripts/fila/queue.js'
import { Offline, parseContainer, SERVER_LIMITS, type Snapshot } from '../../scripts/fila/rules.js'
import { serverHost } from '../../scripts/fila/server.js'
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

const kept = (server: ReturnType<typeof fakeServer>) => [
  server.world.state.active.length,
  server.world.state.waiting.length,
]

test('a measurement stays with the server that is on, whatever fails there', async (t) => {
  const { strong, weak, queue } = twoServers(t)
  const timing = () => wanted('tempo', { kind: 'medicao' })
  // The lock is busy: the server is on, so the times must still come from it.
  strong.world.fault = 'busy'
  const measurement = acquire(queue, timing(), { waitMs: 5000 })
  await pause(120)
  assert.equal(weak.world.calls, 0)
  strong.world.fault = ''
  const { host, lease } = await measurement
  assert.equal(host.name, 'forte')
  // It answered once and then went off: the request does not move either.
  const next = acquire(queue, timing(), { waitMs: 5000 })
  await pause(30)
  strong.world.down = true
  await pause(120)
  assert.deepEqual(kept(weak), [0, 0])
  strong.world.down = false
  await giveBack(queue, host, lease.id)
  assert.equal((await next).host.name, 'forte')
})

test('a measurement that finds its server back leaves the line of the other', async (t) => {
  const { strong, weak, queue } = twoServers(t)
  const only = { ...now, only: 'fraco' }
  await acquire(queue, wanted('cheio', { memory: 4000 }), only)
  const busy = await acquire(queue, wanted('forte', { memory: 16_300 }), now)
  strong.world.down = true
  const measurement = acquire(queue, wanted('tempo', { kind: 'medicao' }), { waitMs: 5000 })
  await pause(20)
  assert.deepEqual(kept(weak), [1, 1])
  strong.world.down = false
  await pause(120)
  assert.deepEqual(
    [kept(weak), kept(strong)],
    [
      [1, 0],
      [1, 1],
    ],
  )
  await giveBack(queue, busy.host, busy.lease.id)
  assert.equal((await measurement).host.name, 'forte')
})

test('a slot whose answer was lost is released when another server takes the request', async (t) => {
  const { strong, weak, queue } = twoServers(t)
  const messages: string[] = []
  queue.log = (message) => messages.push(message)
  strong.world.fault = 'lost'
  const { host } = await acquire(queue, wanted('api'), now)
  assert.equal(host.name, 'fraco')
  assert.deepEqual(
    [kept(strong), kept(weak)],
    [
      [0, 0],
      [1, 0],
    ],
  )
  assert.match(messages.join(' '), /Usando fraco\. forte: Resposta perdida/)
})

test('a slot whose answer was lost is recognised on the next contact with the same server', async (t) => {
  const { strong, queue } = twoServers(t)
  strong.world.fault = 'lost'
  const request = wanted('tempo', { kind: 'medicao' })
  const waiting = acquire(queue, request, { waitMs: 5000 })
  await pause(20)
  strong.world.now += 60
  strong.world.fault = ''
  const { host, lease } = await waiting
  assert.deepEqual([host.name, lease.id, kept(strong)], ['forte', request.id, [1, 0]])
  // The time asked for counts from the moment the session learns about the slot.
  assert.equal(lease.deadline, strong.world.now + request.minutes * 60)
})

test('giving back by ID clears every server that kept the slot', async (t) => {
  const { strong, weak, queue } = twoServers(t)
  const request = wanted('api')
  for (const only of ['forte', 'fraco']) await acquire(queue, request, { ...now, only })
  await giveBackAnywhere(queue, request.id)
  assert.deepEqual(
    [kept(strong), kept(weak)],
    [
      [0, 0],
      [0, 0],
    ],
  )
  // A server that is off does not hide what was given back in the other.
  await acquire(queue, request, { ...now, only: 'fraco' })
  strong.world.down = true
  await giveBackAnywhere(queue, request.id)
  assert.deepEqual(kept(weak), [0, 0])
  await assert.rejects(giveBackAnywhere(queue, request.id), /Servidor sem resposta/)
  // Found in one, but the other may still hold it: the return did not finish.
  strong.world.down = false
  await acquire(queue, request, { ...now, only: 'fraco' })
  strong.world.fault = 'busy'
  await assert.rejects(giveBackAnywhere(queue, request.id), /Trava ocupada/)
  await assert.rejects(giveBackAnywhere(queue, '../x'), /Informe o ID/)
})

test('a server that hangs does not hold the slot already granted by another', async (t) => {
  const { strong, queue } = twoServers(t)
  await acquire(queue, wanted('cheio', { memory: 16_300 }), now)
  const { transact } = strong.host
  strong.host.transact = async (apply) => {
    const answer = await transact(apply)
    strong.world.fault = 'hung'
    return answer
  }
  const started = performance.now()
  assert.equal((await acquire(queue, wanted('leve'), now)).host.name, 'fraco')
  // Twenty seconds of the real queue, against ninety of the first sign of life.
  assert.ok(performance.now() - started < 1200)
})

test('both servers full send the request to this computer and leave no line behind', async (t) => {
  const { strong, weak } = twoServers(t)
  const queue = queueOf([strong.host, weak.host], fakePc(t).host)
  await acquire(queue, wanted('cheio', { memory: 16_300 }), now)
  await acquire(queue, wanted('fraco', { memory: 4000 }), now)
  assert.equal((await acquire(queue, wanted('leve'), now)).host.label, 'pc')
  assert.deepEqual(
    [kept(strong), kept(weak)],
    [
      [1, 0],
      [1, 0],
    ],
  )
})

test('only a failed connection counts as a server that is off', async () => {
  const config = {
    name: 'x',
    ssh: 'x',
    docker: 'docker',
    folder: 'fila',
    ignore: [],
    limits: SERVER_LIMITS,
  }
  const failing = (code: number, before = '') =>
    serverHost(config, () =>
      spawn(process.execPath, ['-e', `${before};process.exitCode = ${code}`]),
    )
  const ask = ({ state }: Snapshot) => ({ change: { state }, result: null })
  await assert.rejects(failing(255).transact(ask), Offline)
  const on = (error: unknown) => error instanceof Error && !(error instanceof Offline)
  await assert.rejects(failing(1).transact(ask), on)
  // Dropped after the decision was sent: the slot may already be recorded there.
  await assert.rejects(
    failing(255, "console.log('ready');process.stdin.resume()").transact(ask),
    on,
  )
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
  await assert.rejects(
    acquire(queue, wanted('nucleos', { cpus: 13 }), { ...now, only: 'forte' }),
    /nunca vai caber: forte aceita no máximo 12 de processador/,
  )
  const small = queueOf(fakeServer({ slots: 1 }).host, fakePc(t, { free: 100 }).host)
  await assert.rejects(
    acquire(small, wanted('tela', { kind: 'navegador' }), { ...now, only: 'servidor' }),
    /nunca vai caber: servidor tem só 1 vaga/,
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

test('fractions of a processor add up to the limit without a rounding refusal', async (t) => {
  const queue = queueOf(fakeServer({ cpus: 0.3 }).host, fakePc(t, { free: 100 }).host)
  await acquire(queue, wanted('um', { cpus: 0.1 }), now)
  assert.equal((await acquire(queue, wanted('dois', { cpus: 0.2 }), now)).host.label, 'servidor')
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
  strong.world.containers = [pinned('a', '0-5'), pinned('b', '')]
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

test('the first format ignores what it never knew, but cannot take the name of this computer', (t) => {
  assert.equal(configOf(t, { servidor: { ssh: 'um', nota: 'antiga' } })().servers.length, 1)
  assert.throws(configOf(t, { servidor: { ssh: 'um', nome: 'pc' } }), /"pc" é este computador/)
})

test('the command refuses an empty server name and to run on a server with its own folder', (t) => {
  const home = mkdtempSync(join(tmpdir(), 'qa-fila-casa-'))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  // No PATH: the command must refuse before it could ever reach a real Docker.
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([name]) => name.toUpperCase() !== 'PATH'),
  )
  const refused = (...args: string[]) =>
    spawnSync(process.execPath, ['--import', 'tsx', 'scripts/fila/cli.ts', ...args], {
      env: { ...env, HOME: home, USERPROFILE: home, QA_LAB_HOME: home },
      encoding: 'utf8',
    }).stderr
  const unnamed = refused('pedir', '--projeto', 'a', '--memoria', '300', '--servidor', '')
  assert.match(unnamed, /Informe o nome do servidor/)
  const servidores = [{ ssh: 'um' }, { ssh: 'dois', pasta: 'outra/fila' }]
  writeFileSync(join(home, 'laboratorio.json'), JSON.stringify({ servidores }))
  mkdirSync(join(home, 'outra', 'fila'), { recursive: true })
  writeFileSync(join(home, 'outra', 'fila', 'lock'), '')
  assert.match(refused('estado'), /Esta máquina é o servidor da fila/)
})

test('without any server a measurement runs on this computer', async (t) => {
  const { host } = await acquire(
    queueOf(null, fakePc(t).host),
    wanted('tempo', { kind: 'medicao' }),
    now,
  )
  assert.equal(host.label, 'pc')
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
  refused(
    [
      { nome: 'a', ssh: 'um' },
      { nome: 'a', ssh: 'dois' },
    ],
    /dois servidores com o mesmo nome/,
  )
  refused([{ nome: 'pc', ssh: 'um' }], /"pc" é este computador/)
  refused([{ ssh: 'um', cpus: 4 }], /campo desconhecido em um servidor: cpus/)
  refused([{ ssh: 'um; rm -rf x' }], /valor inválido em "ssh"/)
})
