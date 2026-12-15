import assert from 'node:assert/strict'
import test from 'node:test'

import { policy } from '../../src/core/policy.js'
import type { Mission } from '../../src/core/types.js'

const authorizedMission: Mission = {
  url: 'http://localhost:3000/lab',
  mode: 'ticket',
  prompt: 'Verify the checkout workflow',
  environment: 'lab',
  authorized: true,
}

test('supplies the same execution defaults for authorized loopback missions', () => {
  for (const url of ['http://localhost:3000/lab', 'https://127.0.0.1/', 'https://[::1]:3000/']) {
    assert.deepEqual(policy({ ...authorizedMission, url }), {
      maxRuns: 12,
      maxSteps: 150,
      maxMinutes: 20,
    })
  }
})

test('preserves supplied limits and budget extensions while filling missing execution limits', () => {
  const budget = { maxRuns: 2, maxMinutes: 4, maxTokens: 3000, maxAgents: 1, maxReports: 10 }
  const mission: Mission = { ...authorizedMission, mode: 'explore', budget }

  assert.deepEqual(policy(mission), { ...budget, maxSteps: 150 })
  assert.equal(Object.hasOwn(budget, 'maxSteps'), false)
})

test('rejects disallowed protocol, host and credentials with the same policy error', () => {
  for (const url of [
    'ftp://localhost/path',
    'http://example.test/',
    'https://user@127.0.0.1/',
    'https://:password@[::1]/',
  ]) {
    assert.throws(() => policy({ ...authorizedMission, url }), /Somente aplicação local autorizada/)
  }
})

test('requires explicit laboratory authorization and a nonblank mission', () => {
  assert.throws(() => policy({ ...authorizedMission, prompt: ' \n\t' }), /Modo ou missão inválidos/)
  assert.throws(
    () => policy({ ...authorizedMission, authorized: false }),
    /Defina environment=lab e authorized=true/,
  )
  assert.throws(
    () => policy({ ...authorizedMission, environment: 'staging' }),
    /Defina environment=lab e authorized=true/,
  )
})

test('rejects execution limits outside the positive safe integers', () => {
  for (const limit of [0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1, Infinity, NaN]) {
    for (const name of ['maxRuns', 'maxSteps', 'maxMinutes']) {
      assert.throws(
        () => policy({ ...authorizedMission, budget: { [name]: limit } }),
        /Orçamento inválido/,
      )
    }
  }
})

test('requires a positive safe token ceiling before allocating a reserve', () => {
  for (const maxTokens of [0, -1, 1.25, Number.MAX_SAFE_INTEGER + 1, Infinity, NaN]) {
    assert.throws(() => policy({ ...authorizedMission, budget: { maxTokens } }), {
      message: 'Limite de tokens inválido',
    })
  }
  for (const budget of [
    { reserveTokens: 1 },
    { maxTokens: 3, reserveTokens: 3 },
    { maxTokens: 3, reserveTokens: 4 },
    { maxTokens: 3, reserveTokens: -1 },
    { maxTokens: 3, reserveTokens: 0.5 },
  ]) {
    assert.throws(() => policy({ ...authorizedMission, budget }), {
      message: 'Reserva de tokens inválida',
    })
  }
})

test('permits an explicit zero reserve and keeps at least one spendable token', () => {
  for (const budget of [
    { reserveTokens: 0 },
    { maxTokens: 1 },
    { maxTokens: 1, reserveTokens: 0 },
    { maxTokens: 2, reserveTokens: 1 },
    { maxTokens: Number.MAX_SAFE_INTEGER, reserveTokens: Number.MAX_SAFE_INTEGER - 1 },
  ]) {
    assert.deepEqual(policy({ ...authorizedMission, budget }), {
      maxRuns: 12,
      maxSteps: 150,
      maxMinutes: 20,
      ...budget,
    })
  }
})
