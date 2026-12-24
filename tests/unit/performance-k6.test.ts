import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import {
  containerAddress,
  k6Args,
  parseSummary,
  sharesNetwork,
  testPath,
} from '../../src/tools/performance/k6.js'
import { applicationStatements, parseContainerState } from '../../src/tools/performance/postgres.js'
import { maskSecrets, secretValues } from '../../src/tools/performance/server.js'

const summary = {
  formato: 'k6-resumo-v1',
  cenario: 'medicao',
  respostas: 1200,
  requisicoes_por_segundo: 20,
  erros_percentual: 0,
  conferencias_percentual: 100,
  descartadas: 0,
  mediana_ms: 40,
  p95_ms: 90,
  p99_ms: 200,
  maximo_ms: 300,
}

test('a missing metric is an error, never zero', () => {
  assert.equal(parseSummary(summary).p99_ms, 200)
  assert.equal(parseSummary({ ...summary, conferencias_percentual: null }).p95_ms, 90)
  assert.throws(() => parseSummary({ ...summary, p99_ms: null }), /p99_ms/)
  assert.throws(() => parseSummary({ ...summary, descartadas: undefined }), /descartadas/)
  assert.throws(() => parseSummary({ ...summary, respostas: 0 }), /nenhuma resposta/)
  assert.throws(() => parseSummary({ metrics: {} }), /k6-resumo-v1/)
})

test('secrets travel by name and the test stays inside the project', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'qa-perf-k6-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const input = {
    image: 'grafana/k6:latest',
    scripts: root,
    test: 'testes/a.teste.ts',
    output: join(root, 'out'),
    rps: 20,
    address: 'http://localhost:18080',
    env: { USUARIO: 'alpha' },
    secretNames: ['SENHA_API'],
    secrets: ['segredo-muito-grande'],
    timeoutMs: 1000,
  }
  const args = k6Args(input, 'x')
  const at = args.indexOf('SENHA_API')
  assert.equal(args[at - 1], '-e')
  assert.ok(at < args.indexOf('grafana/k6:latest'))
  assert.ok(!args.join(' ').includes('segredo'))
  assert.ok(args.includes('ENDERECO_API=http://host.docker.internal:18080'))
  assert.ok(args.some((item) => item.endsWith('target=/k6,readonly')))
  assert.ok(!args.includes('--network'))
  const linux = k6Args(input, 'x', true)
  assert.equal(linux[linux.indexOf('--network') + 1], 'host')
  assert.ok(linux.includes('ENDERECO_API=http://localhost:18080'))
  assert.ok(!linux.includes('--add-host'))
  assert.ok(sharesNetwork('Debian GNU/Linux 13', 'linux'))
  assert.ok(!sharesNetwork('Docker Desktop', 'linux'))
  assert.ok(!sharesNetwork('', 'linux') && !sharesNetwork('Docker Desktop', 'win32'))
  assert.throws(() => testPath(root, '../fora.ts'), /dentro da pasta_k6/)
  assert.throws(() => testPath(root, 'dados.json'), /dentro da pasta_k6/)
  assert.equal(containerAddress('http://10.0.0.1:80/x'), 'http://10.0.0.1/x')
})

test('masks secret values and tokens', () => {
  const secrets = secretValues({ SENHA_API: 'abc12345', PATH: '/bin', DB_PASSWORD: 'x' }, [])
  assert.deepEqual(secrets, ['abc12345'])
  const jwt = 'eyJhbGciOiJIUzI1.eyJzdWIiOiIxMjM0.c2lnbmF0dXJl'
  assert.equal(maskSecrets(`a abc12345 ${jwt}`, secrets), 'a *** ***')
})

test('database state and statements ignore the collection itself', () => {
  const state = parseContainerState(
    JSON.stringify([
      {
        State: { Running: true },
        NetworkSettings: { Ports: { '5432/tcp': [{ HostPort: '55432' }] } },
      },
    ]),
  )
  assert.deepEqual(state, { running: true, ports: [55432] })
  const rows = [
    { query: 'select * from a' },
    { query: 'BEGIN' },
    { query: 'SELECT pg_stat_statements_reset()' },
    { query: 'SET application_name = $1' },
  ]
  assert.equal(applicationStatements(JSON.stringify(rows)).length, 1)
})
