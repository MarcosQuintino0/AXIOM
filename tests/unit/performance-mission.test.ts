import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { main } from '../../src/cli.js'
import { addressProblem, databaseAddresses } from '../../src/modules/performance/api/safety.js'
import {
  loadPerformanceMission,
  parsePerformanceMission,
} from '../../src/modules/performance/shared/mission.js'

function workspace(t: test.TestContext, change: Record<string, unknown> = {}) {
  const root = mkdtempSync(join(tmpdir(), 'qa-perf-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  for (const folder of ['produto', 'copia', 'k6']) mkdirSync(join(root, folder))
  const mission = {
    produto: 'Loja Sintética',
    autorizacao: {
      responsavel: 'qa',
      inicio: '2020-01-01T00:00:00Z',
      fim: '2099-01-01T00:00:00Z',
    },
    pasta_k6: 'k6',
    fontes: ['produto'],
    api: { endereco: 'http://127.0.0.1:18080', saude: '/actuator/health' },
    versoes: {
      original: { descricao: 'base', pasta: 'produto', comando: ['java', '-version'] },
      alterada: { descricao: 'cópia', pasta: 'copia', comando: ['java', '-version'] },
    },
    limites: { requisicoes_por_segundo: 20, minutos: 5, erro_maximo_percentual: 1 },
    ...change,
  }
  writeFileSync(join(root, 'missao.json'), JSON.stringify(mission))
  return root
}

const load = (root: string) => loadPerformanceMission('missao.json', root)

test('accepts a local mission and keeps artifacts under .qa', (t) => {
  const root = workspace(t)
  const loaded = load(root)
  assert.equal(loaded.dir, join(root, '.qa', 'performance', 'loja-sintetica'))
  assert.deepEqual(loaded.sources, [join(root, 'produto')])
})

test('lists every schema problem and asks for the k6 folder', () => {
  const { mission, problems } = parsePerformanceMission({
    produto: '',
    extra: 1,
    limites: { requisicoes_por_segundo: 0, minutos: -1, erro_maximo_percentual: 'x' },
  })
  assert.equal(mission, undefined)
  const text = problems.join('\n')
  for (const part of ['produto', 'missao.extra', 'Informe a pasta', 'maior que zero', 'versoes'])
    assert.ok(text.includes(part), part)
})

test('refuses expired authorization and a remote API', (t) => {
  const root = workspace(t, {
    autorizacao: {
      responsavel: 'qa',
      inicio: '2020-01-01T00:00:00Z',
      fim: '2021-01-01T00:00:00Z',
    },
    api: { endereco: 'https://api.example.com', saude: '/health' },
  })
  assert.throws(() => load(root), /venceu[\s\S]*loopback/)
})

test('refuses a k6 folder inside the product without confirmation', (t) => {
  assert.throws(() => load(workspace(t, { pasta_k6: 'produto/perf' })), /dentro do produto/)
  const confirmed = { pasta_k6: 'produto/perf', pasta_k6_dentro_do_produto: true }
  assert.ok(load(workspace(t, confirmed)))
})

test('refuses a changed version inside a source or with a Git remote', (t) => {
  const inside = {
    original: { descricao: 'base', pasta: 'produto', comando: ['java'] },
    alterada: { descricao: 'x', pasta: 'produto', comando: ['java'] },
  }
  assert.throws(() => load(workspace(t, { versoes: inside })), /fora das fontes/)
  const root = workspace(t)
  const git = (...args: string[]) => execFileSync('git', ['-C', join(root, 'copia'), ...args])
  git('init', '-q')
  git('remote', 'add', 'origin', 'https://example.com/x.git')
  assert.throws(() => load(root), /remoto Git/)
})

test('without a database the load is refused and only reading is offered', async (t) => {
  const root = workspace(t)
  const output = await main<string>(root, ['performance', 'conferir', '--missao', 'missao.json'])
  assert.match(output, /^\d+ problema\(s\): carga recusada/)
  assert.match(output, /só a leitura/)
  await assert.rejects(
    main(root, ['performance', 'medir', '--missao', 'missao.json']),
    /Informe --teste/,
  )
  await assert.rejects(main(root, ['performance', 'apagar']), /Uso: qa performance/)
})

test('addresses of Node, Python and others follow the same rules as JDBC', () => {
  const problem = (address: string) => {
    const found = databaseAddresses({ BANCO_URL: address }, [])
    if (!found.length) return 'nenhum'
    return found.flatMap((item) => addressProblem(item, [55432], 'loja') ?? []).join('; ')
  }
  for (const accepted of [
    'postgres://127.0.0.1:55432/loja',
    'postgresql://app:se@nha@localhost:55432/loja?sslmode=disable',
    'postgresql+asyncpg://app:x@[::1]:55432/loja',
  ])
    assert.equal(problem(accepted), '', accepted)
  for (const refused of [
    'postgres://app:segredo@db.example.com:55432/loja',
    'POSTGRES://db.example.com:55432/loja',
    'postgres://127.0.0.1:55432@db.example.com:55432/loja',
    'postgres://127.0.0.1:55432,db.example.com:55432/loja',
    'postgres://127.0.0.1:55432/loja?hostaddr=203.0.113.9',
    'postgres://127.0.0.1:55432/loja?dbname=outra',
    'postgres://127.0.0.1:55432/loja?%68ost=203.0.113.9',
    'postgres://127.0.0.1:55432/loja?database=outra',
    'postgres://127.0.0.1:55432/loja?application_name=a;&host=db.example.com',
    'postgres://127.0.0.1:55432/loja?application_name=a b&hostaddr=203.0.113.9',
    'postgres://app:x@segredo/2024@localhost:55432/loja',
    'postgres://127.0.0.1:55432/outra',
    'postgres://127.0.0.1/loja',
    'postgres://%2Fvar%2Frun/loja',
    'postgres:///loja',
  ]) {
    const reason = problem(refused)
    assert.ok(reason, refused)
    assert.doesNotMatch(reason, /segredo/)
  }
})

test('JDBC addresses must be local and published by the database container', () => {
  const found = databaseAddresses({ DB_URL: 'jdbc:postgresql://127.0.0.1:55432/loja' }, [
    '--spring.datasource.url=jdbc:postgresql://db.example.com/loja',
  ])
  assert.equal(found.length, 2)
  assert.equal(addressProblem(found[0]!, [55432], 'loja'), undefined)
  assert.match(addressProblem(found[1]!, [55432], 'loja')!, /não é local/)
  assert.match(addressProblem(found[0]!, [5432], 'loja')!, /não é publicada/)
  assert.match(addressProblem(found[0]!, [55432], 'outra')!, /difere/)
  assert.match(addressProblem('jdbc:oracle:thin:@host:1521/x', [1521], 'x')!, /não reconhecido/)
})
