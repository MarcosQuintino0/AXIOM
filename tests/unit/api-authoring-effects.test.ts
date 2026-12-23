import assert from 'node:assert/strict'
import { test } from 'node:test'

import type { Captura } from '../../src/modules/automation/api/authoring/suite/conferencia.js'
import {
  type Efeito,
  provarEfeito,
  provarRecusa,
  registrarProvaPendente,
} from '../../src/modules/automation/api/authoring/suite/efeitos.js'
import {
  type Assertion,
  captureLabel,
  observed,
} from '../../src/modules/automation/api/capture/runner/api-capture-model.js'

/** Minimal stand-in for the official capture: same identity and scalar rules. */
function recorder(log: string[] = []) {
  const bound = new Map<string, unknown>()
  const readings: Assertion[] = []
  const captura: Captura = {
    bindEntity: (alias, id) => void bound.set(alias, id),
    equal(reading) {
      const { subject, entity, criterion } = reading
      assert.ok([criterion, subject.target, subject.field].every(captureLabel))
      readings.push(reading)
      log.push(`equal ${subject.target} ${subject.field}`)
      if (entity) {
        assert.notEqual(entity.field, subject.field)
        assert.ok(bound.has(entity.alias), 'unbound alias')
        if (entity.actual !== bound.get(entity.alias)) throw new Error('different entity')
      }
      if (observed(reading.actual) !== reading.expected) throw new Error('synthetic mismatch')
    },
    async phase(phase, action) {
      log.push('start ' + phase)
      const result = await action()
      log.push('end ' + phase)
      return result
    },
  }
  return { captura, readings, log }
}

interface Faults {
  lose?: boolean
  neighbor?: boolean
  swap?: boolean
}

const secret = 'valor-privado-' + 'do-corpo'

function service(faults: Faults = {}, state = 'aberto') {
  const orders = new Map([
    ['p1', { id: 'p1', estado: state, nota: secret }],
    ['p2', { id: 'p2', estado: 'aberto', nota: secret }],
  ])
  const calls: string[] = []
  const get = (id: string) => () => {
    calls.push('GET ' + id)
    const order = orders.get(id)
    const body = order && { ...order, ...(faults.swap && calls.length > 2 && { id: 'p9' }) }
    return Promise.resolve(
      body ? { status: 200, corpo: body } : { status: 404, corpo: { nota: secret } },
    )
  }
  const change = (apply: (order: { estado: string }) => void, status = 200) => {
    return () => {
      calls.push('WRITE')
      const order = orders.get('p1')
      if (!faults.lose && order) apply(order)
      const other = orders.get('p2')
      if (faults.neighbor && other) other.estado = 'cancelado'
      return Promise.resolve({ status })
    }
  }
  const cancel = change((order) => (order.estado = 'cancelado'))
  const remove = () => {
    if (!faults.lose) orders.delete('p1')
    return Promise.resolve({ status: 204 })
  }
  return { orders, calls, get, cancel, change, remove }
}

const entity = { apelido: 'pedido', campo: 'id' }

function cancellation(api: ReturnType<typeof service>) {
  return {
    criterio: 'pedido.cancelar',
    alvo: 'pedido',
    entidade: entity,
    ler: api.get('p1'),
    executar: api.cancel,
    antes: { status: 200, campos: { estado: 'aberto' } },
    depois: { status: 200, campos: { estado: 'cancelado' } },
    vizinhos: [
      {
        alvo: 'vizinho',
        ler: api.get('p2'),
        campos: { estado: 'aberto' },
        entidade: { apelido: 'outro', campo: 'id' },
      },
    ],
  }
}

function prepared(log?: string[]) {
  const run = recorder(log)
  run.captura.bindEntity('pedido', 'p1')
  run.captura.bindEntity('outro', 'p2')
  return run
}

async function failure(promise: Promise<unknown>) {
  try {
    await promise
  } catch (error) {
    return String(error)
  }
  return assert.fail('expected a failure')
}

test('proves an effect with a fresh read, comparing only outside phases', async () => {
  const api = service()
  const run = prepared()
  assert.deepEqual(await provarEfeito(run.captura, cancellation(api)), { status: 200 })
  assert.deepEqual(api.calls, ['GET p1', 'GET p2', 'WRITE', 'GET p1', 'GET p2'])
  let open = 0
  for (const line of run.log) {
    if (line.startsWith('start')) open++
    else if (line.startsWith('end')) open--
    else assert.equal(open, 0, line)
  }
  assert.deepEqual(
    run.log.filter((line) => line.startsWith('start')),
    ['preparation', 'preparation', 'transport', 'readback', 'readback'].map((p) => 'start ' + p),
  )
  assert.deepEqual(
    [...new Set(run.readings.map(({ subject }) => `${subject.stage} ${subject.target}`))],
    ['pedido.antes', 'vizinho.antes', 'pedido.depois', 'vizinho.depois'].map(
      (target) => 'persistence ' + target,
    ),
  )
  assert.equal(JSON.stringify(run).includes(secret), false)
})

test('fails on success without persistence, a changed neighbor or a swapped identity', async () => {
  const cases: [Faults, RegExp, string][] = [
    [{ lose: true }, /synthetic mismatch/, 'pedido.depois'],
    [{ neighbor: true }, /synthetic mismatch/, 'vizinho.depois'],
    [{ swap: true }, /different entity/, 'pedido.depois'],
  ]
  for (const [faults, error, target] of cases) {
    const run = prepared()
    const message = await failure(provarEfeito(run.captura, cancellation(service(faults))))
    assert.match(message, error)
    assert.equal(run.readings.at(-1)?.subject.target, target)
    assert.equal(JSON.stringify([message, run.readings]).includes(secret), false)
  }
})

test('does not execute when the precondition of the record or of a neighbor differs', async () => {
  for (const [id, state] of [
    ['p1', 'cancelado'],
    ['p2', 'cancelado'],
  ] as const) {
    const api = service()
    const order = api.orders.get(id)
    assert.ok(order)
    order.estado = state
    await failure(provarEfeito(prepared().captura, cancellation(api)))
    assert.equal(api.calls.includes('WRITE'), false)
  }
})

test('accepts deletion by status alone once the previous read proved the identity', async () => {
  const deletion = (api: ReturnType<typeof service>) => ({
    ...cancellation(api),
    executar: api.remove,
    depois: { status: 404 },
  })
  const run = prepared()
  await provarEfeito(run.captura, deletion(service()))
  assert.equal(
    run.readings.some(({ subject }) => subject.field === 'statusHttp'),
    true,
  )
  assert.match(
    await failure(provarEfeito(prepared().captura, deletion(service({ lose: true })))),
    /synthetic mismatch/,
  )
})

test('rejects authoring mistakes before reading or executing anything', async () => {
  const api = service()
  const base = cancellation(api)
  const { entidade: _entidade, ...anonymous } = base
  const [neighbor] = base.vizinhos
  assert.ok(neighbor)
  const invalid: [Efeito<{ status: number }>, RegExp][] = [
    [{ ...base, depois: base.antes }, /indistinguíveis/],
    [{ ...base, depois: { status: 200, campos: { nota: 'x' } } }, /indistinguíveis/],
    [{ ...base, depois: { status: 201 } }, /ao menos um campo/],
    [anonymous, /entidade/],
    [{ ...base, antes: { status: 404 }, depois: { status: 410 } }, /identidade/],
    [{ ...base, depois: { status: 201, campos: { id: 'p1' } } }, /ID da entidade/],
    [{ ...base, vizinhos: [{ ...neighbor, alvo: 'pedido' }] }, /alvo distinto/],
    [{ ...base, vizinhos: [{ ...neighbor, campos: {} }] }, /ao menos um campo/],
  ]
  for (const [effect, message] of invalid)
    assert.match(await failure(provarEfeito(prepared().captura, effect)), message)
  assert.deepEqual(api.calls, [])
})

test('rejects a read that hands back the earlier object instead of a new GET', async () => {
  const reading = { status: 200, corpo: { id: 'p1', estado: 'aberto' } }
  const api = service()
  const refusal = {
    criterio: 'pedido.recusar',
    alvo: 'pedido',
    entidade: entity,
    ler: () => Promise.resolve(reading),
    executar: api.change(() => undefined, 409),
    estado: { status: 200, campos: { estado: 'aberto' } },
    conferirResposta: (response: { status: number }) => assert.equal(response.status, 409),
  }
  assert.match(await failure(provarRecusa(prepared().captura, refusal)), /GET novo/)
  await provarRecusa(prepared().captura, { ...refusal, ler: api.get('p1') })
})

test('rejects a neighbor read that reuses the earlier response or body', async () => {
  const corpo = { id: 'p2', estado: 'aberto' }
  const preloaded = { status: 200, corpo }
  const readers = [() => Promise.resolve(preloaded), () => Promise.resolve({ status: 200, corpo })]
  for (const ler of readers) {
    const base = cancellation(service())
    const vizinhos = base.vizinhos.map((neighbor) => ({ ...neighbor, ler }))
    const run = prepared()
    assert.match(await failure(provarEfeito(run.captura, { ...base, vizinhos })), /GET novo/)
    assert.equal(
      run.readings.some(({ subject }) => subject.target === 'vizinho.depois'),
      false,
    )
  }
})

test('rejects a suffixed target or neighbor label before any read or operation', async () => {
  const long = 'a'.repeat(494)
  assert.deepEqual([captureLabel(long + '.antes'), captureLabel(long + '.depois')], [true, false])
  const api = service()
  const base = cancellation(api)
  const run = prepared()
  const invalid = [
    { ...base, alvo: long },
    { ...base, vizinhos: base.vizinhos.map((neighbor) => ({ ...neighbor, alvo: long })) },
  ]
  for (const effect of invalid)
    assert.match(await failure(provarEfeito(run.captura, effect)), /Erro de autoria.*rótulo/)
  assert.deepEqual([api.calls, run.log, run.readings], [[], [], []])
})

test('proves a refusal keeps the state, and catches a refusal that writes', async () => {
  const refusal = (api: ReturnType<typeof service>, seen: number[]) => ({
    criterio: 'pedido.recusar',
    alvo: 'pedido',
    entidade: entity,
    ler: api.get('p1'),
    executar: api.change((order) => (order.estado = 'cancelado'), 409),
    estado: { status: 200, campos: { estado: 'aberto' } },
    conferirResposta: (response: { status: number }) => void seen.push(response.status),
  })
  const seen: number[] = []
  const result = await provarRecusa(prepared().captura, refusal(service({ lose: true }), seen))
  assert.deepEqual([result, seen], [{ status: 409 }, [409]])
  assert.match(
    await failure(provarRecusa(prepared().captura, refusal(service(), []))),
    /synthetic mismatch/,
  )
  const api = service()
  for (const estado of [{ status: 200 }, { status: 404 }])
    assert.match(
      await failure(provarRecusa(prepared().captura, { ...refusal(api, []), estado })),
      /exige campos/,
    )
  assert.deepEqual(api.calls, [])
})

const checkedRefusal = (api: ReturnType<typeof service>, status = 409) => ({
  criterio: 'pedido.recusar',
  alvo: 'pedido',
  entidade: entity,
  ler: api.get('p1'),
  executar: api.change(() => undefined, status),
  estado: { status: 200, campos: { estado: 'aberto' } },
  conferirResposta: (response: { status: number }) => assert.equal(response.status, 409),
})

test('requires a response check function before any read, phase or operation', async () => {
  const api = service()
  const run = prepared()
  const { conferirResposta: _check, ...unchecked } = checkedRefusal(api)
  const invalid: unknown[] = [
    unchecked,
    ...[undefined, null, 409].map((conferirResposta) => ({ ...unchecked, conferirResposta })),
  ]
  for (const refusal of invalid)
    assert.match(
      await failure(
        provarRecusa(
          run.captura,
          refusal as Parameters<typeof provarRecusa<{ status: number }>>[1],
        ),
      ),
      /Erro de autoria \(alvo "pedido"\): .*conferirResposta/,
    )
  assert.deepEqual([api.calls, run.log, run.readings], [[], [], []])
})

test('fails a refusal that answered success without writing, or whose async check rejects', async () => {
  const silent = service()
  assert.match(
    await failure(provarRecusa(prepared().captura, checkedRefusal(silent, 200))),
    /200 !== 409/,
  )
  assert.deepEqual(silent.calls, ['GET p1', 'WRITE', 'GET p1'])
  const rejecting = {
    ...checkedRefusal(service()),
    conferirResposta: () => Promise.reject(new Error('synthetic refusal mismatch')),
  }
  assert.match(
    await failure(provarRecusa(prepared().captura, rejecting)),
    /synthetic refusal mismatch/,
  )
})

test('records a pending proof as an annotation and no successful reading', () => {
  const info = { annotations: [] as { type: string; description?: string }[] }
  const pending = { criterio: 'email.enviar', efeito: 'e-mail enviado', motivo: 'sem GET' }
  assert.deepEqual(registrarProvaPendente(info, pending), { situacao: 'pendente' })
  assert.deepEqual(info.annotations, [
    { type: 'prova-pendente', description: 'email.enviar: e-mail enviado. Motivo: sem GET' },
  ])
  assert.throws(() => registrarProvaPendente(info, { ...pending, motivo: ' ' }), /motivo/)
  assert.equal(info.annotations.length, 1)
})
