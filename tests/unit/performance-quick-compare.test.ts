import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire, syncBuiltinESMExports } from 'node:module'
import { type AddressInfo, createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'

import { performanceCommand } from '../../src/cli/performance.js'
import type { Comparacao } from '../../src/contracts/performance.js'
import { loadPerformanceMission } from '../../src/modules/performance/index.js'
import { checkIntegrity } from '../../src/modules/performance/report/integrity.js'
import { Problems } from '../../src/modules/performance/report/shape.js'

/*
 * A synthetic backend is really started, called and stopped by the command. Only Docker is
 * answered by the test, which plays the database: it never runs a container.
 */

const childProcess = createRequire(import.meta.url)('node:child_process') as {
  execFileSync: (program: string, args: string[], options: { input?: string }) => string
}

const backend = `
const { appendFileSync } = require('node:fs')
const { DELAY, WRITES } = process.env
require('node:http')
  .createServer((request, reply) => {
    if (request.url === '/health') return reply.end('ok')
    if (WRITES) appendFileSync(process.env.TRANSACTIONS, 'x')
    setTimeout(() => {
      reply.setHeader('content-type', 'application/json')
      reply.end(JSON.stringify({ total: 3 }))
    }, Number(DELAY))
  })
  .listen(Number(process.env.PORT), '127.0.0.1')
`

const statements = JSON.stringify([
  { query: 'select total from report where id = $1', calls: 1, total_ms: 40, rows: 1 },
])

/** Answers of Docker and psql; the transaction number is how many times the backend wrote. */
function answer(args: string[], script: string, transactions: string): string {
  if (args[0] === 'context') return 'unix:///var/run/docker.sock'
  if (args[0] === 'inspect')
    return JSON.stringify([
      {
        State: { Running: true },
        NetworkSettings: { Ports: { '5432/tcp': [{ HostPort: '55999' }] } },
      },
    ])
  if (script.includes('txid_snapshot_xmax'))
    return String(existsSync(transactions) ? readFileSync(transactions).length : 0)
  if (script.includes('GENERIC_PLAN')) throw new Error('PostgreSQL 15 does not know the option')
  if (script.includes('EXPLAIN EXECUTE')) return 'Index Scan using report_pkey on report'
  return script.includes('json_agg') ? statements : ''
}

interface Lab {
  root: string
  run: (id: string, changed: string, ...extra: string[]) => Promise<string>
  comparison: (id: string) => Comparacao
}

/** A port the system says is free now. */
async function freePort(): Promise<number> {
  const server = createServer()
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  const { port } = server.address() as AddressInfo
  await new Promise((done) => server.close(done))
  return port
}

async function lab(t: TestContext): Promise<Lab> {
  const root = mkdtempSync(join(tmpdir(), 'qa-perf-quick-e2e-'))
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 5 }))
  const port = await freePort()
  const transactions = join(root, 'transacoes')
  const version = (name: string, delay: number, extra: Record<string, string> = {}) => {
    mkdirSync(join(root, name))
    writeFileSync(join(root, name, 'server.cjs'), `// ${name}\n${backend}`)
    return {
      descricao: `Hipótese ${name}`,
      pasta: name,
      comando: [process.execPath, 'server.cjs'],
      ambiente: {
        PORT: String(port),
        DELAY: String(delay),
        TRANSACTIONS: transactions,
        DATABASE_URL: 'postgres://qa:qa@127.0.0.1:55999/loja',
        ...extra,
      },
    }
  }
  const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString()
  const mission = {
    produto: 'Loja sintética',
    autorizacao: { responsavel: 'Teste', inicio: day(-1), fim: day(1) },
    pasta_k6: 'k6-que-nao-existe',
    fontes: ['original'],
    api: { endereco: `http://127.0.0.1:${port}`, saude: '/health' },
    banco: { tipo: 'postgresql', conteiner: 'loja-db', base: 'loja', usuario: 'qa' },
    restaurar: [process.execPath, 'restaurar.cjs'],
    versoes: {
      original: version('original', 200),
      rapida: version('rapida', 40),
      lenta: version('lenta', 320),
      grava: version('grava', 40, { WRITES: '1' }),
    },
    limites: { requisicoes_por_segundo: 100, minutos: 5, erro_maximo_percentual: 1 },
  }
  writeFileSync(join(root, 'missao.json'), JSON.stringify(mission))
  const report = { metodo: 'POST', caminho: '/reports', corpo: { mes: 1 }, leitura: true }
  writeFileSync(join(root, 'requisicoes.json'), JSON.stringify({ requisicoes: [report] }))
  writeFileSync(
    join(root, 'restaurar.cjs'),
    `require('node:fs').appendFileSync(require('node:path').join(__dirname, 'restauradas'), 'x')`,
  )
  fakeWorld(t, root, transactions)
  const run = (id: string, changed: string, ...extra: string[]) =>
    performanceCommand(
      ['comparar', '--rapido', '--missao', 'missao.json', '--api', 'POST /reports']
        .concat(['--equivalencia', 'requisicoes.json', '--original', 'original'])
        .concat(['--alterada', changed, '--id', id, ...extra]),
      root,
    )
  const dir = () => loadPerformanceMission('missao.json', root).dir
  const comparison = (id: string) =>
    JSON.parse(readFileSync(join(dir(), `comparacoes/${id}.json`), 'utf8')) as Comparacao
  return { root, run, comparison }
}

/** How many times the restore command of the mission ran. */
const restored = (root: string): number => readFileSync(join(root, 'restauradas')).length

/** Docker answered here, a clock twenty times faster and a knowledge folder of the test. */
function fakeWorld(t: TestContext, root: string, transactions: string): void {
  const real = childProcess.execFileSync
  t.mock.method(
    childProcess,
    'execFileSync',
    (program: string, args: string[], options: { input?: string }) =>
      program === 'docker'
        ? answer(args, options.input ?? '', transactions)
        : real(program, args, options),
  )
  syncBuiltinESMExports()
  t.after(() => {
    t.mock.restoreAll()
    syncBuiltinESMExports()
  })
  const clock = performance.now.bind(performance)
  t.mock.method(performance, 'now', () => clock() * 20)
  t.mock.method(process.stderr, 'write', () => true)
  const before = process.env.QA_PERFORMANCE_HOME
  process.env.QA_PERFORMANCE_HOME = join(root, 'base')
  t.after(() => {
    if (before === undefined) delete process.env.QA_PERFORMANCE_HOME
    else process.env.QA_PERFORMANCE_HOME = before
  })
}

test('a report sent by POST is proven, and the report accepts its files', async (t) => {
  const { root, run, comparison } = await lab(t)
  const text = await run('c1', 'rapida', '--restaurar-uma-vez')
  assert.equal(restored(root), 1)
  assert.match(text, /Comparação c1: COMPROVADO\ntempo típico: /)
  const saved = comparison('c1')
  assert.equal(saved.medida_principal, 'mediana')
  assert.equal(saved.leitura_conferida, true)
  assert.equal(saved.pares.length, 5)
  assert.match(saved.ambiente.chamada_cronometrada!, /POST \/reports, uma por vez, sem carga/)
  const { dir } = loadPerformanceMission('missao.json', root)
  const plans = readFileSync(join(dir, 'diagnosticos/c1-original.json'), 'utf8')
  assert.match(plans, /Index Scan using report_pkey/)
  const problems = new Problems()
  await checkIntegrity({ folder: dir, problems, erroMaximoPercentual: 1 }, saved)
  assert.deepEqual(problems.list, [])
  const none = await performanceCommand(['hipoteses', '--missao', 'missao.json'], root)
  assert.match(none, /Nenhuma hipótese/)
})

test('a change that made it slower is refused and kept in the knowledge base', async (t) => {
  const { root, run } = await lab(t)
  assert.match(await run('c2', 'lenta'), /DESCARTADO[\s\S]*Hipótese registrada/)
  // Twice in the check of the answers and once for each of the ten rounds.
  assert.equal(restored(root), 12)
  const list = await performanceCommand(['hipoteses', '--missao', 'missao.json'], root)
  assert.match(list, /POST \/reports · Hipótese lenta/)
  assert.match(list, /Arquivos: server\.cjs/)
})

test('a declared read that writes stops the proof before any pair', async (t) => {
  const { root, run } = await lab(t)
  await assert.rejects(run('c3', 'grava'), /marcada como "leitura", mas o banco gravou/)
  const { dir } = loadPerformanceMission('missao.json', root)
  assert.equal(existsSync(join(dir, 'rodadas/c3-p1-original')), false)
})

test('the check of a quick proof does not ask for k6', async (t) => {
  const { root } = await lab(t)
  const text = await performanceCommand(['conferir', '--rapido', '--missao', 'missao.json'], root)
  assert.match(text, /Prova rápida liberada em http:\/\/127\.0\.0\.1/)
})
