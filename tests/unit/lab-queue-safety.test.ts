import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { setTimeout as pause } from 'node:timers/promises'
import test from 'node:test'

import { acquire, giveBack, heartbeat } from '../../scripts/fila/queue.js'
import { serverHost } from '../../scripts/fila/server.js'
import { fakePc, fakeServer, lab, now, queueOf, wanted } from '../support/lab-queue.js'

const names = (containers: { name: string }[]) => containers.map((item) => item.name)

test('a project of the same name started outside the queue survives the release', async (t) => {
  const server = fakeServer()
  const queue = queueOf(server.host, fakePc(t).host)
  const slot = await acquire(queue, wanted('loja'), now)
  assert.equal(slot.lease.project, 'fila-loja')
  server.world.containers = [lab('loja', { name: 'de-outra-sessao' }), lab('fila-loja')]
  await giveBack(queue, slot.host, slot.lease.id)
  assert.deepEqual(names(server.world.containers), ['de-outra-sessao'])
})

test('house services and the reserved prefix cannot be requested', async (t) => {
  const queue = queueOf(fakeServer().host, fakePc(t).host)
  await assert.rejects(acquire(queue, wanted('monitoramento'), now), /serviço da casa/)
  await assert.rejects(acquire(queue, wanted('fila-loja'), now), /prefixo/)
})

test('a request waiting for its own project does not hold the others back', async (t) => {
  const server = fakeServer()
  const queue = queueOf(server.host, fakePc(t, { free: 100 }).host)
  await acquire(queue, wanted('loja'), now)
  const waiting = assert.rejects(acquire(queue, wanted('loja'), { waitMs: 200 }), /em uma vaga/)
  await pause(30)
  assert.equal((await acquire(queue, wanted('outro'), now)).host.label, 'servidor')
  await waiting
})

test('a failed transaction does not leave the connection holding the server lock', async () => {
  const script = `process.stdout.write('now 1\\nstate {quebrado\\nready\\n'); setInterval(() => {}, 1000)`
  const child = spawn(process.execPath, ['-e', script])
  const host = serverHost(
    { ssh: 'meu-servidor', docker: 'docker', folder: 'fila', ignore: [] },
    () => child,
  )
  const closed = once(child, 'close')
  await assert.rejects(host.transact(() => ({ result: null })))
  const outcome = await Promise.race([closed.then(() => 'closed'), pause(2000, 'alive')])
  child.kill()
  assert.equal(outcome, 'closed')
})

test('server memory already promised is not offered again before the containers start', async (t) => {
  const server = fakeServer()
  server.world.free = 2200
  const queue = queueOf(server.host, fakePc(t, { free: 100 }).host)
  await acquire(queue, wanted('um', { memory: 1500 }), now)
  await assert.rejects(acquire(queue, wanted('dois', { memory: 1500 }), now), /pouca memória/)
})

test('a container that starts after its slot expired is stopped', async (t) => {
  const server = fakeServer()
  const queue = queueOf(server.host, fakePc(t).host)
  const slot = await acquire(queue, wanted('tarde'), now)
  server.world.now += 91
  assert.equal(await heartbeat(slot.host, slot.lease.id), 'a vaga venceu')
  server.world.containers = [lab('fila-tarde'), lab('alheio')]
  await giveBack(queue, slot.host, slot.lease.id)
  assert.deepEqual(names(server.world.containers), ['alheio-app-1'])
})

test('a slot nobody renews is only offered on the server', async (t) => {
  const pc = fakePc(t)
  const request = wanted('manual', { held: true })
  await assert.rejects(acquire(queueOf(null, pc.host), request, now), /nunca vai caber.*usar/)
})

test('Docker is not opened for a request that is not next in line', async (t) => {
  const pc = fakePc(t, { open: false })
  const queue = queueOf(null, pc.host)
  await pc.host.transact((snapshot) => {
    const ahead = { ...wanted('abandonado', { since: 0 }), seen: snapshot.now }
    return { change: { state: { ...snapshot.state, waiting: [ahead] } }, result: null }
  })
  await assert.rejects(acquire(queue, wanted('depois'), { waitMs: 50 }))
  assert.deepEqual(pc.world.calls, [])
})

test('a request that can never fit fails at once with the reason', async (t) => {
  const queue = queueOf(null, fakePc(t).host)
  const request = wanted('enorme', { memory: 3500 })
  await assert.rejects(acquire(queue, request, { waitMs: 60_000 }), /nunca vai caber.*3 GB/)
})

test('Docker reopened by someone else is left open', async (t) => {
  const pc = fakePc(t, { open: false })
  const queue = queueOf(null, pc.host)
  const slot = await acquire(queue, wanted('curto'), now)
  pc.world.session += 1
  await giveBack(queue, slot.host, slot.lease.id)
  assert.equal(pc.world.open, true)
})
