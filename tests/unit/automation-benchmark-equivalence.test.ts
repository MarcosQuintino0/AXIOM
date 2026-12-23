import assert from 'node:assert/strict'
import { test } from 'node:test'

import { convertApiCapture } from '../../src/modules/automation/api/capture/index.js'
import type { Reading } from '../../src/modules/automation/api/capture/runner/api-capture-model.js'
import {
  compareRuns,
  finalAttempts,
  phaseNames,
  sameBinding,
  sameExpected,
} from '../../src/modules/automation/maintenance/benchmark/equivalence.js'
import type { EvidenceRun } from '../../src/modules/automation/maintenance/model.js'
import {
  allPhases,
  capture,
  CASE,
  type CaseRun,
  match,
  mismatch,
} from '../support/maintenance-fixtures.js'

function run(cases: CaseRun[]): EvidenceRun {
  const { plan, report } = capture(cases)
  const { batch, attempts } = convertApiCapture({ ...plan, report })
  return {
    id: 'run',
    batch,
    foreignAttempts: 0,
    freshness: 'not-declared',
    attempts: attempts.map(({ checkpoints, ...rest }) => ({ ...rest, readings: checkpoints })),
  }
}

const one = (...readings: Reading[]) => run([{ readings }])

const entity = (id: string | number, alias = 'reserva', field = 'id') => ({
  alias,
  field,
  actual: id,
  expected: id,
})

/** A comparison whose expected value is the identity of an entity. */
const identity = (
  id: string | number,
  field = 'reservaId',
  expected: string | number = id,
): Reading =>
  match({
    subject: { stage: 'api', target: 'reserva', field },
    expected,
    entity: entity(id),
  })

const differs = (code: string) => [code + ': ' + CASE]

/** A comparison without a bound entity: the key is absent, not set to `undefined`. */
function unbound(extra: Parameters<typeof match>[0] = {}): Reading {
  const reading = match(extra)
  assert.ok(reading.outcome !== 'entity-mismatch')
  delete reading.entity
  return reading
}

/** An unbound comparison of one field of the synthetic reservation. */
const expecting = (field: string, expected: string | number) =>
  unbound({ subject: { stage: 'api', target: 'reserva', field }, expected })

test('identical readings are equivalent even when entity IDs differ between runs', () => {
  const left = one(match(), identity('r-1'))
  const right = one(match({ entity: entity('r-2') }), identity('r-2'))
  assert.deepEqual(compareRuns(left, right), [])
})

test('a different number of comparisons is not equivalent', () => {
  assert.deepEqual(compareRuns(one(match(), match()), one(match())), differs('comparisons-differ'))
})

test('order, criterion, subject and outcome are all part of the comparison', () => {
  const state = match()
  const other = match({ criterion: 'RES-02' })
  const field = match({ subject: { stage: 'api', target: 'reserva', field: 'status' } })
  const codes = differs('comparisons-differ')
  assert.deepEqual(compareRuns(one(state, other), one(other, state)), codes)
  assert.deepEqual(compareRuns(one(state), one(other)), codes)
  assert.deepEqual(compareRuns(one(state), one(field)), codes)
  assert.deepEqual(compareRuns(one(state), one(mismatch())), codes)
})

test('a different literal expected value or type is reported', () => {
  const codes = differs('expected-differs')
  assert.deepEqual(compareRuns(one(match()), one(match({ expected: 'ativa' }))), codes)
  assert.deepEqual(compareRuns(one(match({ expected: 10 })), one(match({ expected: '10' }))), codes)
  assert.deepEqual(compareRuns(one(identity(10)), one(identity('11'))), codes)
})

test('a dynamic expected value must be the ID of the same alias on both sides', () => {
  const codes = differs('expected-differs')
  assert.deepEqual(compareRuns(one(identity('r-1')), one(identity('r-2', 'reservaId', 'x'))), codes)
  const renamed = match({
    subject: { stage: 'api', target: 'reserva', field: 'reservaId' },
    expected: 'r-2',
    entity: entity('r-2', 'outra'),
  })
  assert.deepEqual(compareRuns(one(identity('r-1')), one(renamed)), [
    'expected-differs: ' + CASE,
    'identity-differs: ' + CASE,
  ])
})

test('an alias bound anywhere in the attempt excuses the dynamic value', () => {
  const later = (id: string) => [
    unbound({ subject: { stage: 'api', target: 'pedido', field: 'ownerId' }, expected: id }),
    match({ entity: entity(id, 'cliente') }),
  ]
  assert.deepEqual(compareRuns(one(...later('c-1')), one(...later('c-2'))), [])
})

test('a numeric ID only excuses the entity field or a field ending in id', () => {
  assert.deepEqual(compareRuns(one(identity(7)), one(identity(8))), [])
  assert.deepEqual(compareRuns(one(identity(7, 'clienteID')), one(identity(8, 'clienteID'))), [])
  const bound = (id: number) => match({ entity: entity(id, 'reserva', 'numero') })
  const numbered = (id: number) => one(bound(id), expecting('numero', id))
  assert.deepEqual(compareRuns(numbered(7), numbered(8)), [])
  assert.deepEqual(
    compareRuns(one(identity(2, 'quantidade')), one(identity(3, 'quantidade'))),
    differs('expected-differs'),
  )
})

test('a text ID only excuses the entity field or a field ending in id', () => {
  const codes = differs('expected-differs')
  // The entity is bound by another field, because a capture cannot bind the compared field itself.
  const keyed = (field: string, id: string) =>
    one(match({ entity: entity(id, 'reserva', 'chave') }), expecting(field, id))
  const compared = (field: string) => compareRuns(keyed(field, 'a'), keyed(field, 'b'))
  for (const field of [
    'chave',
    'id',
    'ID',
    'Id',
    'reservaId',
    'clienteID',
    'v2Id',
    'cliente_id',
    'reserva-ID',
  ])
    assert.deepEqual(compared(field), [], field)
  for (const field of ['status', 'quantidade', 'codigo', 'paid', 'valid', 'void', 'PAID'])
    assert.deepEqual(compared(field), codes, field)
})

/** Evidence assembled after the conversion, which rejects two IDs for one alias in a capture. */
function assembled(...readings: Reading[]) {
  const evidence = one(match())
  const [attempt] = evidence.attempts
  assert.ok(attempt)
  attempt.readings = readings
  return evidence
}

test('an alias bound to different identities or fields excuses nothing', () => {
  const codes = differs('expected-differs')
  const twice = (first: string, last: string, field = 'id') =>
    assembled(
      match({ entity: entity(first) }),
      match({ entity: entity(last, 'reserva', field) }),
      expecting('reservaId', last),
    )
  assert.deepEqual(compareRuns(twice('a', 'a'), twice('b', 'b')), [])
  assert.deepEqual(compareRuns(twice('x', 'a'), twice('y', 'b')), codes, 'two IDs')
  assert.deepEqual(
    compareRuns(twice('a', 'a', 'chave'), twice('b', 'b', 'chave')),
    codes,
    'same ID bound through two fields',
  )
})

test('repeated readings of one subject are compared in order', () => {
  const literal = [expecting('status', 'paga'), expecting('status', 'cancelada')]
  assert.deepEqual(
    compareRuns(one(...literal), one(...[...literal].reverse())),
    differs('expected-differs'),
  )
  const bind = (first: string, second: string) => [
    match({ entity: entity(first, 'origem') }),
    match({ entity: entity(second, 'destino') }),
  ]
  const moved = (ids: string[]) => ids.map((id) => expecting('reservaId', id))
  assert.deepEqual(
    compareRuns(
      one(...bind('a', 'b'), ...moved(['a', 'b'])),
      one(...bind('c', 'd'), ...moved(['d', 'c'])),
    ),
    differs('expected-differs'),
  )
  const owned = (alias: string, id: string) =>
    match({
      subject: { stage: 'api', target: 'reserva', field: 'reservaId' },
      expected: id,
      entity: entity(id, alias),
    })
  assert.deepEqual(
    compareRuns(
      one(owned('origem', 'a'), owned('destino', 'b')),
      one(owned('destino', 'd'), owned('origem', 'c')),
    ),
    ['expected-differs: ' + CASE, 'identity-differs: ' + CASE],
  )
})

test('the entity alias, field, presence and confirmation must agree', () => {
  const codes = differs('identity-differs')
  const base = one(match())
  assert.deepEqual(compareRuns(base, one(match({ entity: entity('r-1', 'outra') }))), codes)
  assert.deepEqual(
    compareRuns(base, one(match({ entity: entity('r-1', 'reserva', 'codigo') }))),
    codes,
  )
  assert.deepEqual(compareRuns(base, one(unbound())), codes)
  const unconfirmed = one(match())
  const reading = unconfirmed.attempts[0]?.readings[0]
  assert.ok(reading?.entity)
  reading.entity.actual = 'r-9'
  assert.deepEqual(compareRuns(base, unconfirmed), codes)
  assert.deepEqual(compareRuns(unconfirmed, base), codes)
})

test('cases and repeats must be the same', () => {
  const both = run([{ readings: [match()] }, { caseId: 'RES-02', readings: [match()] }])
  assert.deepEqual(compareRuns(both, one(match())), ['cases-differ: RES-02'])
  assert.deepEqual(compareRuns(one(match()), both), ['cases-differ: RES-02'])
  const repeated = one(match())
  const [first] = repeated.attempts
  assert.ok(first)
  repeated.attempts = [{ ...first, attempt: { ...first.attempt, repeat: 1 } }]
  assert.deepEqual(compareRuns(one(match()), repeated), differs('cases-differ'))
})

test('only the attempt with the highest retry is compared', () => {
  const retried = one(match())
  const [first] = retried.attempts
  assert.ok(first)
  const second = { ...first, attempt: { ...first.attempt, retry: 1 } }
  retried.attempts = [second, { ...first, readings: [mismatch()] }]
  assert.deepEqual(compareRuns(one(match()), retried), [])
  assert.equal(finalAttempts(retried).size, 1)
  assert.equal([...finalAttempts(retried).values()][0]?.attempt.retry, 1)
})

test('missing readings or attempts never count as equivalent evidence', () => {
  const empty = one(match())
  empty.attempts.forEach((item) => (item.readings = []))
  const codes = differs('comparisons-missing')
  assert.deepEqual(compareRuns(empty, one(match())), codes)
  assert.deepEqual(compareRuns(one(match()), empty), codes)
  const none = { ...one(match()), attempts: [] }
  assert.deepEqual(compareRuns(none, none), ['comparisons-missing'])
})

test('helpers compare bindings and literal expectations', () => {
  const attempt = one(match()).attempts[0]
  assert.ok(attempt)
  const reading = match()
  assert.equal(sameExpected({ reading, attempt }, { reading, attempt }), true)
  assert.equal(sameBinding(reading, unbound()), false)
  assert.equal(sameBinding(unbound(), unbound()), true)
})

test('an equal literal is rejected when only one side relates it to the entity', () => {
  const codes = differs('expected-differs')
  const related = one(identity('r-1'))
  const confused = one(identity('r-2', 'reservaId', 'r-1'))
  assert.deepEqual(compareRuns(related, confused), codes)
  assert.deepEqual(compareRuns(confused, related), codes)
  assert.deepEqual(compareRuns(related, one(identity('r-1'))), [])
  assert.deepEqual(compareRuns(confused, one(identity('r-3', 'reservaId', 'r-1'))), [])
})

test('plain equal literals on fields that hold no identity are accepted', () => {
  const coincidence = (id: string) => one(match({ entity: entity(id) }), expecting('codigo', 'r-1'))
  assert.deepEqual(compareRuns(coincidence('r-1'), coincidence('r-2')), [])
})

test('an alias that coincides on one side only is rejected', () => {
  const pair = (first: string, second: string) =>
    one(
      match({ entity: entity(first, 'origem') }),
      match({ entity: entity(second, 'destino') }),
      expecting('reservaId', 'r-1'),
    )
  const codes = differs('expected-differs')
  assert.deepEqual(compareRuns(pair('r-1', 'r-1'), pair('r-1', 'r-2')), codes)
  assert.deepEqual(compareRuns(pair('r-1', 'r-2'), pair('r-1', 'r-1')), codes)
  assert.deepEqual(compareRuns(pair('r-1', 'r-2'), pair('r-2', 'r-1')), codes)
  assert.deepEqual(compareRuns(pair('r-1', 'r-1'), pair('r-1', 'r-1')), [])
})

test('an ambiguous alias holding the value is rejected even with equal literals', () => {
  const codes = differs('expected-differs')
  const twice = (second: Reading, field: string) =>
    assembled(match(), second, expecting(field, 'r-1'))
  const ids = twice(match({ entity: entity('r-2') }), 'reservaId')
  assert.deepEqual(compareRuns(ids, ids), codes)
  const fields = twice(match({ entity: entity('r-1', 'reserva', 'chave') }), 'itens.0.id')
  assert.deepEqual(compareRuns(fields, fields), codes)
  const plain = twice(match({ entity: entity('r-2') }), 'codigo')
  assert.deepEqual(compareRuns(plain, plain), [])
})

/** A comparison of a nested field, bound to its own entity. */
const nested = (field: string, id: string, { alias = 'reserva', key = 'id', expected = id } = {}) =>
  match({
    subject: { stage: 'api', target: 'reserva', field },
    expected,
    entity: entity(id, alias, key),
  })

test('an identity path proves the ID of its own entity, with or without label', () => {
  for (const field of ['itens.0.id', 'itens.1.id (10)']) {
    assert.deepEqual(compareRuns(one(nested(field, 'r-1')), one(nested(field, 'r-2'))), [], field)
  }
  const both = (id: string) => one(nested('itens.1.id (10)', id), nested('itens.0.id', id))
  assert.deepEqual(compareRuns(both('r-1'), both('r-2')), [])
})

test('an identity path proves nothing without its own matching id binding', () => {
  const codes = differs('expected-differs')
  const unowned = (id: string) => one(match({ entity: entity(id) }), expecting('itens.0.id', id))
  assert.deepEqual(compareRuns(unowned('r-1'), unowned('r-2')), codes)
  assert.deepEqual(compareRuns(unowned('r-1'), unowned('r-1')), [])
  const foreign = (id: string) =>
    one(
      match({ entity: entity(id) }),
      nested('itens.0.id', 'c-1', { alias: 'cliente', expected: id }),
    )
  assert.deepEqual(compareRuns(foreign('r-1'), foreign('r-2')), codes)
  const keyed = (id: string) => one(nested('itens.0.id', id, { key: 'chave' }))
  assert.deepEqual(compareRuns(keyed('r-1'), keyed('r-2')), codes)
  const other = (expected: string) => one(nested('itens.0.id', 'r-1', { expected }))
  assert.deepEqual(compareRuns(other('z-1'), other('z-2')), codes)
})

test('paths that only look like identities prove nothing', () => {
  for (const field of ['itens.0.paid', 'itens.0.id (a) x', 'itens.0.codigo', 'itens.0.id ()']) {
    assert.deepEqual(
      compareRuns(one(nested(field, 'r-1')), one(nested(field, 'r-2'))),
      differs('expected-differs'),
      field,
    )
  }
})

test('a varying UUID without an observable binding is never accepted', () => {
  const first = '11111111-1111-4111-8111-111111111111'
  const second = '22222222-2222-4222-8222-222222222222'
  for (const field of ['id', 'reservaId', 'itens.0.id', 'descricao']) {
    assert.deepEqual(
      compareRuns(one(expecting(field, first)), one(expecting(field, second))),
      differs('expected-differs'),
      field,
    )
  }
})

/** The default evidence with the phases of its attempt replaced. */
function phased(phases: typeof allPhases) {
  const evidence = one(match())
  const [attempt] = evidence.attempts
  assert.ok(attempt)
  attempt.phases = phases
  return evidence
}

test('a removed, repeated or changed phase is reported', () => {
  const codes = differs('phases-differ')
  const readback = (status: 'passed' | 'failed'): (typeof allPhases)[number] => ({
    phase: 'readback',
    status,
  })
  const without = allPhases.filter(({ phase }) => phase !== 'readback')
  const changed = [...without, readback('failed')]
  const twice = phased([...allPhases, readback('passed')])
  assert.deepEqual(compareRuns(phased(allPhases), phased(without)), codes)
  assert.deepEqual(compareRuns(twice, phased(allPhases)), codes)
  assert.deepEqual(compareRuns(phased(allPhases), twice), codes)
  assert.deepEqual(compareRuns(phased(allPhases), phased(changed)), codes)
})

test('phases are compared as a sorted list, alongside the other codes', () => {
  const reversed = phased([...allPhases].reverse())
  assert.deepEqual(compareRuns(phased(allPhases), reversed), [])
  const [attempt] = reversed.attempts
  assert.ok(attempt)
  assert.deepEqual(phaseNames(attempt), [
    'cleanup passed',
    'preparation passed',
    'readback passed',
    'transport passed',
  ])
  attempt.phases = []
  attempt.readings = [match({ expected: 'ativa' })]
  assert.deepEqual(compareRuns(one(match()), reversed), [
    'expected-differs: ' + CASE,
    'phases-differ: ' + CASE,
  ])
})
