import assert from 'node:assert/strict'
import test from 'node:test'

import { parseMission } from '../../src/contracts/security.js'
import { maskSecrets } from '../../src/modules/security/mask.js'
import {
  assertInScope,
  assertMission,
  assertToolAllowed,
  missionProblems,
  ScopeError,
} from '../../src/modules/security/scope.js'
import { baseMission, NOW } from '../support/security-fixtures.js'

function refused(overrides: Parameters<typeof baseMission>[0]) {
  return missionProblems(baseMission(overrides), NOW).join(' | ')
}

test('accepts a loopback mission inside its authorization window', () => {
  assert.deepEqual(missionProblems(baseMission(), NOW), [])
  assert.doesNotThrow(() => assertMission(baseMission(), NOW))
})

test('refuses expired, not yet valid and inverted periods', () => {
  assert.match(refused({ periodo: { inicio: '2019-01-01', fim: '2019-02-01' } }), /vencida/)
  assert.match(
    refused({ periodo: { inicio: '2021-01-01', fim: '2021-02-01' } }),
    /ainda não começou/,
  )
  assert.match(refused({ periodo: { inicio: '2020-02-01', fim: '2020-01-01' } }), /posterior/)
  assert.match(refused({ periodo: { inicio: 'ontem', fim: 'amanhã' } }), /inválida/)
  assert.match(refused({ periodo: { inicio: '2020-01-01', fim: '2021-01-01' } }), /excede/)
})

test('refuses hosts outside loopback without a written authorization record', () => {
  assert.match(refused({ urls: ['http://192.0.2.10:8080'] }), /autorizacao_escrita/)
  assert.deepEqual(
    missionProblems(
      baseMission({
        urls: ['http://qa.teste.local:8080'],
        autorizacao_escrita: 'contrato 42 de 2026-01-10',
      }),
      NOW,
    ),
    [],
  )
})

test('refuses active intensity outside loopback unless explicitly allowed', () => {
  const remote = {
    urls: ['http://qa.teste.local'],
    autorizacao_escrita: 'contrato 42 de 2026-01-10',
  }
  assert.match(refused({ ...remote, intensidade: 'ativo' }), /permite_ativo/)
  assert.equal(refused({ ...remote, intensidade: 'ativo', permite_ativo: true }), '')
})

test('refuses production-looking targets, wildcards, ranges and CIDR blocks', () => {
  for (const url of [
    'https://app.production.example.com',
    'https://prod.example.com',
    'http://live.example.com',
    'http://*.example.com',
    'http://10.0.0.0/24',
    'http://10.0.0.1-20',
    'http://example.com,other.com',
    'ftp://127.0.0.1',
    'not a url',
  ])
    assert.notEqual(
      missionProblems(baseMission({ urls: [url], autorizacao_escrita: 'x' }), NOW).length,
      0,
      url,
    )
  assert.match(refused({ alvo: { nome: 'Loja producao', versao: '1' } }), /produção/)
  assert.equal(refused({ alvo: { nome: 'Loja producao lab', versao: '1' } }), '')
})

test('requires container urls to match the public urls one to one', () => {
  assert.match(refused({ urls_container: ['http://a', 'http://b'] }), /urls_container/)
})

test('the guard accepts listed addresses and refuses everything else', () => {
  const mission = baseMission({ exclusoes: ['/admin', '127.0.0.1:8089'] })
  assert.doesNotThrow(() => assertInScope('http://127.0.0.1:8088/api/items', mission))
  assert.doesNotThrow(() => assertInScope('127.0.0.1:8088', mission))
  for (const target of [
    'http://127.0.0.1:9999/',
    'http://localhost:8088/',
    'http://example.com/',
    'http://127.0.0.1:8088/admin/users',
    'http://127.0.0.1:8089/',
    '',
  ])
    assert.throws(() => assertInScope(target, mission), ScopeError, target)
})

test('a base path in the mission limits the scope to that path', () => {
  const mission = baseMission({ urls: ['http://127.0.0.1:8088/app'] })
  assert.doesNotThrow(() => assertInScope('http://127.0.0.1:8088/app/x', mission))
  assert.throws(() => assertInScope('http://127.0.0.1:8088/application', mission), ScopeError)
  assert.throws(() => assertInScope('http://127.0.0.1:8088/', mission), ScopeError)
})

test('tools are refused when the mission intensity is lower than they need', () => {
  assert.throws(() => assertToolAllowed('zap-api', baseMission()), /exige intensidade ativo/)
  assert.throws(
    () => assertToolAllowed('nuclei', baseMission({ intensidade: 'passivo' })),
    ScopeError,
  )
  assert.throws(() => assertToolAllowed('metasploit', baseMission()), /desconhecida/)
  assert.doesNotThrow(() =>
    assertToolAllowed('zap-baseline', baseMission({ intensidade: 'passivo' })),
  )
})

test('mission parsing lists every structural problem at once', () => {
  assert.throws(
    () => parseMission({ alvo: { nome: 'x' } }),
    (error: Error) => {
      assert.match(error.message, /alvo\.versao/)
      assert.match(error.message, /autorizado_por/)
      assert.match(error.message, /urls/)
      return true
    },
  )
  assert.throws(() => parseMission('texto'), /objeto/)
  assert.throws(() => parseMission({ ...baseMission(), intensidade: 'extrema' }), /intensidade/)
})

test('secrets are masked to their first characters', () => {
  const text =
    'password = "hunter2-very-secret" and AKIAABCDEFGHIJKLMNOP and ghp_abcdefghijklmnopqrstuvwxyz0123'
  const masked = maskSecrets(text)
  assert.ok(!masked.includes('very-secret') && !masked.includes('ABCDEFGHIJKLMNOP'))
  assert.ok(!masked.includes('ghp_abcdefghijklmnopqrstuvwxyz0123'))
  assert.match(masked, /…\*\*\*\*/)
})
