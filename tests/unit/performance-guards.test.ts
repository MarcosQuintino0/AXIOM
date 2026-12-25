import assert from 'node:assert/strict'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'

import type { Comparacao } from '../../src/contracts/performance.js'
import { apiSupport, rejectBrokenResponses } from '../../src/modules/performance/api/equivalence.js'
import { fingerprint, roundFingerprint } from '../../src/modules/performance/api/fingerprint.js'
import { buildMap } from '../../src/modules/performance/api/map.js'
import { requireApiRequest } from '../../src/modules/performance/api/requests.js'
import { checkPlannedRate, runRound } from '../../src/modules/performance/api/rounds.js'
import { versionDatabaseProblems } from '../../src/modules/performance/api/safety.js'
import { summarizePairs } from '../../src/modules/performance/api/statistics.js'
import { verdictOf } from '../../src/modules/performance/api/verdict.js'
import {
  saveDiff,
  staleBinaryWarnings,
  versionDiff,
} from '../../src/modules/performance/shared/diff.js'
import type { LoadedPerformanceMission } from '../../src/modules/performance/shared/mission.js'
import { BLOCKED_RANGES, k6Args } from '../../src/tools/performance/k6.js'
import { isLocalDockerHost } from '../../src/tools/performance/postgres.js'
import { startServer } from '../../src/tools/performance/server.js'
import { pairs, round } from '../support/performance-fixtures.js'

function workspace(t: test.TestContext, files: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), 'qa-perf-guard-'))
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 5 }))
  const write = (path: string, text: string) => {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  Object.entries(files).forEach(([path, text]) => write(path, text))
  return { root, write }
}

function loadedWith(
  root: string,
  command: string[] = ['java', '-jar', 'app.jar'],
  env: Record<string, string> = {},
) {
  const version = (pasta: string) => ({ descricao: pasta, pasta, comando: command, ambiente: env })
  const mission = {
    pasta_k6: 'k6',
    limites: { requisicoes_por_segundo: 20 },
    versoes: { original: version('a'), lote: version('b') },
  }
  const loaded = { cwd: root, dir: join(root, '.qa'), mission }
  return loaded as unknown as LoadedPerformanceMission
}

const jdbc = (value: string) =>
  versionDatabaseProblems(loadedWith('.', ['java'], { DB: value }), 'lote', [55432], 'loja')

test('load needs a declared database and refuses several or redirected hosts', (t) => {
  assert.deepEqual(jdbc('jdbc:postgresql://127.0.0.1:55432/loja'), [])
  assert.match(jdbc('nada')[0]!, /nenhuma URL do banco declarada.*versoes\.lote\.ambiente/)
  assert.match(jdbc('jdbc:postgresql://127.0.0.1:55432,db.prod:5432/loja')[0]!, /vários hosts/)
  assert.match(jdbc('jdbc:postgresql://127.0.0.1:55432/loja?PGHOST=db.prod')[0]!, /destino/)
  process.env.QA_TEST_INHERITED = 'jdbc:postgresql://127.0.0.1:55432/loja'
  t.after(() => delete process.env.QA_TEST_INHERITED)
  assert.match(jdbc('nada')[0]!, /nenhuma URL/)
  process.env.QA_TEST_INHERITED = 'jdbc:postgresql://db.prod:5432/loja'
  assert.match(jdbc('jdbc:postgresql://127.0.0.1:55432/loja')[0]!, /não é local/)
})

test('only an exact loopback host is a local Docker', () => {
  for (const host of ['unix:///var/run/docker.sock', 'npipe:////./pipe/x', 'tcp://[::1]:2375'])
    assert.equal(isLocalDockerHost(host), true, host)
  for (const host of [
    'tcp://localhost.evil.example:2375',
    'tcp://127.0.0.1.evil.example',
    'tcp://localhost:2375@evil.example',
    'npipe:////server/pipe/docker_engine',
  ])
    assert.equal(isLocalDockerHost(host), false, host)
})

const answer = (caminho: string, status: number) => ({
  item: { metodo: 'GET', caminho },
  requisicao: 'GET ' + caminho,
  resposta: { status, body: '', contentType: '' },
})

test('only successful calls of the measured API support the equivalence', () => {
  const file = { usuarios: {}, ignorar: [], requisicoes: [{ metodo: 'GET', caminho: '/other' }] }
  assert.throws(() => requireApiRequest(file, 'GET /items'), /casa com --api/)
  const calls = [answer('/items', 200), answer('/items', 404), answer('/other', 200)]
  assert.equal(apiSupport(calls, calls, 'GET /items'), 1)
  assert.equal(apiSupport(calls, [answer('/items', 404)], 'GET /items'), 0)
  for (const status of [401, 503])
    assert.throws(
      () => rejectBrokenResponses([answer('/items', status)], 'GET /items', 'lote'),
      new RegExp(`respondeu ${status}`),
    )
  rejectBrokenResponses([answer('/other', 500)], 'GET /items', 'lote')
})

function comparison(values: [number, number][], api = 'GET /items'): Comparacao {
  const pares = pairs(values)
  return {
    api,
    pares,
    resumo: summarizePairs(pares, 'p99'),
    estabilidade: { diferenca_percentual: 2, limite_percentual: 25, estavel: true },
    equivalencia: { comparadas: 2, iguais: 2, diferencas: [], da_api: 1 },
    veredito: { situacao: 'comprovado', motivos: [] },
  } as unknown as Comparacao
}

const same = Array.from({ length: 5 }, (): [number, number] => [500, 200])
const judged = (value: Comparacao) => verdictOf(value, { erroMaximoPercentual: 1 })

test('the gain must hold between the medians shown and in the pairs', () => {
  const uneven = comparison([
    [1000, 700],
    [1010, 710],
    [2000, 1950],
    [2010, 1960],
    [4000, 2800],
  ])
  assert.equal(uneven.resumo.ganho_percentual, 2.5)
  assert.equal(uneven.resumo.ganho_ms, 50)
  assert.equal(judged(uneven).situacao, 'promissor')
  assert.match(judged(uneven).motivos.join(), /ganho de 2,5%, abaixo/)
  const pairsLower = comparison([
    [1000, 990],
    [1000, 980],
    [2000, 1000],
    [3000, 2900],
    [3000, 2950],
  ])
  assert.match(judged(pairsLower).motivos.join(), /na mediana dos pares/)
})

test('the verdict is rebuilt from the file and a write is never proven', () => {
  assert.equal(judged(comparison(same)).situacao, 'comprovado')
  const post = judged(comparison(same, 'POST /items'))
  assert.equal(post.situacao, 'inconclusivo')
  assert.match(post.motivos.join(), /escrita no banco/)
  const edited = comparison(Array.from({ length: 5 }, (): [number, number] => [200, 260]))
  edited.resumo = comparison(same).resumo
  assert.equal(judged(edited).situacao, 'descartado')
  const unsupported = comparison(same)
  delete unsupported.equivalencia!.da_api
  assert.equal(judged(unsupported).situacao, 'inconclusivo')
  const unstable = comparison(same)
  unstable.estabilidade!.diferenca_percentual = 40
  assert.equal(judged(unstable).situacao, 'inconclusivo')
  const queries = comparison(Array.from({ length: 5 }, (): [number, number] => [100, 70]))
  assert.equal(judged(queries).situacao, 'promissor')
  queries.consultas_totais = { original: [13, 103], alterada: [4, 4] }
  assert.equal(judged(queries).situacao, 'comprovado')
})

test('the diff is generated from the measured folders', (t) => {
  const { root, write } = workspace(t, {
    'a/src/main/java/x/build/Item.java': 'class Item { int old; }\n',
    'b/src/main/java/x/build/Item.java': 'class Item { int changed; }\n',
    'a/src/main/resources/application.yml': 'x: 1\n',
    'b/src/main/resources/application.yml': 'x: 1\n',
    'b/src/New.java': 'String s = "senha-sintetica";\n',
    'b/target/Out.java': 'output',
    'b/logs/app.json': '{}',
    'b/app.jar': 'binary',
  })
  const loaded = loadedWith(root, undefined, { DB_PASSWORD: 'senha-sintetica' })
  const text = versionDiff(loaded, 'original', 'lote')
  assert.match(text, /^--- a\/src\/main\/java\/x\/build\/Item\.java$/m)
  assert.match(text, /^\+\+\+ b\/src\/New\.java$/m)
  assert.match(text, /\*\*\*/)
  assert.doesNotMatch(text, /senha-sintetica|target|logs|application\.yml|app\.jar/)
  const saved = saveDiff(loaded, 'c1', text)
  assert.equal(saved.arquivo, 'comparacoes/c1.diff')
  assert.equal(readFileSync(join(loaded.dir, saved.arquivo), 'utf8'), text)
  assert.match(saved.sha256, /^[0-9a-f]{64}$/)
  write('b/src/main/java/x/build/Item.java', 'class Item { int old; }\n')
  rmSync(join(root, 'b/src/New.java'))
  assert.throws(() => versionDiff(loaded, 'original', 'lote'), /não compara: app\.jar/)
  rmSync(join(root, 'b/app.jar'))
  assert.throws(() => versionDiff(loaded, 'original', 'lote'), /Não há diferença/)
})

test('a packaged file older than the sources is reported', (t) => {
  const { root } = workspace(t, { 'b/app.jar': 'j', 'b/src/A.java': 'a' })
  const loaded = loadedWith(root)
  // Files written together can share a timestamp, so both dates are fixed.
  const earlier = new Date(Date.now() - 60_000)
  utimesSync(join(root, 'b/app.jar'), earlier, earlier)
  assert.match(staleBinaryWarnings(loaded, 'lote').join(), /mais antigo/)
  const later = new Date(Date.now() + 60_000)
  utimesSync(join(root, 'b/app.jar'), later, later)
  assert.deepEqual(staleBinaryWarnings(loaded, 'lote'), [])
})

test('without a packaged file the version folder identifies the code', (t) => {
  const { root, write } = workspace(t, { 'k6/x.ts': 't', 'a/src/A.java': '1', 'b/src/A.java': '1' })
  const loaded = loadedWith(root, ['mvn', 'spring-boot:run'])
  const input = { teste: 'x.ts', api: 'GET /x', original: 'original', alterada: 'lote' }
  const first = fingerprint(loaded, input)
  write('b/logs/app.log', 'noise')
  write('b/target/classes/A.class', 'compiled by the run')
  assert.equal(fingerprint(loaded, input), first)
  write('b/src/A.java', '2')
  assert.notEqual(fingerprint(loaded, input), first)
  const classes = loadedWith(root, ['java', '-cp', 'target/classes', 'Main'])
  const before = roundFingerprint(classes, 'lote', 'x.ts')
  write('b/target/classes/A.class', 'other')
  assert.notEqual(roundFingerprint(classes, 'lote', 'x.ts'), before)
})

test('a saved round is reused only for the same version, test and code', async (t) => {
  const { root, write } = workspace(t, {
    'k6/x.ts': 't',
    'k6/y.ts': 't',
    'a/app.jar': '1',
    'b/app.jar': '2',
  })
  const loaded = loadedWith(root)
  const impressao = roundFingerprint(loaded, 'lote', 'x.ts')
  write('.qa/rodadas/r1/rodada.json', JSON.stringify(round(100)))
  write(
    '.qa/rodadas/r1/execucao.json',
    JSON.stringify({ codigo: 0, versao: 'lote', teste: 'x.ts', impressao }),
  )
  const input = { id: 'r1', versao: 'lote', teste: 'x.ts' }
  assert.equal((await runRound(loaded, input)).p99_ms, 100)
  await assert.rejects(runRound(loaded, { ...input, versao: 'original' }), /outro --id/)
  await assert.rejects(runRound(loaded, { ...input, teste: 'y.ts' }), /outro --id/)
  write('b/app.jar', '3')
  await assert.rejects(runRound(loaded, input), /outro --id/)
})

const blocked = (address: string) => {
  const number = (text: string) => text.split('.').reduce((sum, part) => sum * 256 + +part, 0)
  return BLOCKED_RANGES.filter((range) => !range.includes(':')).some((range) => {
    const [start = '', bits] = range.split('/')
    const offset = number(address) - number(start)
    return offset >= 0 && offset < 2 ** (32 - Number(bits))
  })
}

test('k6 is held to the authorized rate and to private destinations', (t) => {
  for (const ip of ['1.1.1.1', '100.64.0.1', '172.32.0.1', '192.169.0.1', '169.254.169.254'])
    assert.equal(blocked(ip), true, ip)
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.17.0.1', '192.168.65.254'])
    assert.equal(blocked(ip), false, ip)
  const { root } = workspace(t, {})
  const args = k6Args(
    {
      image: 'k6',
      scripts: root,
      test: 'a.ts',
      output: join(root, 'out'),
      rps: 7,
      address: 'http://localhost:1',
      env: {},
      secretNames: [],
      secrets: [],
      timeoutMs: 1000,
    },
    'x',
  )
  assert.equal(args[args.indexOf('--rps') + 1], '7')
  assert.ok(args.includes('--blacklist-ip') && args.includes('2000::/3'))
  const loaded = loadedWith(root)
  for (const value of ['abc', '0', '-1', '']) {
    loaded.mission.ambiente_k6 = { REQUISICOES_POR_SEGUNDO: value }
    assert.throws(() => checkPlannedRate(loaded), /número positivo/, value)
  }
})

test('a backend left alive by a launcher is reported', async (t) => {
  const { root } = workspace(t, {})
  const port = 20000 + Math.floor(Math.random() * 20000)
  const pidFile = join(root, 'pid')
  const backend = `require('node:fs').writeFileSync(${JSON.stringify(pidFile)},String(process.pid));require('node:http').createServer((q,r)=>r.end('ok')).listen(${port},'127.0.0.1');setTimeout(()=>process.exit(),30000)`
  // The middle process exits at once, so the backend is no longer a descendant of the launcher.
  const spawnCode = (code: string) =>
    `require('node:child_process').spawn(process.execPath,['-e',${JSON.stringify(code)}],{detached:true,stdio:'ignore'}).unref()`
  t.after(() => {
    if (existsSync(pidFile)) process.kill(Number(readFileSync(pidFile, 'utf8')))
  })
  const server = await startServer({
    folder: tmpdir(),
    command: [process.execPath, '-e', spawnCode(spawnCode(backend)) + ';setInterval(()=>{},1000)'],
    env: process.env,
    healthUrl: `http://127.0.0.1:${port}/`,
    logFile: join(root, 'server.log'),
    secrets: [],
    timeoutMs: 20_000,
    stopTimeoutMs: 1000,
  })
  await assert.rejects(server.stop(), /lançador/)
})

test('packages named like build outputs are still mapped inside src/main', (t) => {
  const controller = (name: string) =>
    `@RestController
class ${name} {
  @GetMapping("/${name}")
  public Object list() {
    return null;
  }
}
`
  const { root } = workspace(t, {
    'src/main/java/app/adapter/out/Out.java': controller('Out'),
    'src/main/java/app/build/Build.java': controller('Build'),
    'target/generated/Gen.java': controller('Gen'),
    'src/test/java/T.java': controller('T'),
  })
  const found = buildMap(['.'], undefined, root).endpoints.map((item) => item.caminho)
  assert.deepEqual(found.sort(), ['/Build', '/Out'])
})

test('page templates are part of the diff, in any web stack', (t) => {
  const pages = [
    'views/a.ejs',
    'b.vue',
    'c.svelte',
    'd.JSP',
    'e.blade.php',
    'f.html.erb',
    'g.cshtml',
  ]
  const files = Object.fromEntries(
    pages.flatMap((page): [string, string][] => [
      [`a/${page}`, 'old'],
      [`b/${page}`, 'new'],
    ]),
  )
  const { root } = workspace(t, files)
  const text = versionDiff(loadedWith(root), 'original', 'lote', () => assert.fail('no warning'))
  for (const page of pages) assert.ok(text.includes(`+++ b/${page}`), page)
})

test('files that differ outside the diff are named, five at most', (t) => {
  const { root, write } = workspace(t, {
    'a/src/A.java': '1',
    'b/src/A.java': '1',
    'b/.env': 'TOKEN=abc',
    'b/1.bin': 'x',
    'b/2.bin': 'x',
    'b/3.bin': 'x',
    'b/4.bin': 'x',
    'b/5.bin': 'x',
    'a/trace.log': '1',
    'b/trace.log': '2',
  })
  const loaded = loadedWith(root)
  assert.throws(
    () => versionDiff(loaded, 'original', 'lote'),
    (error: Error) => {
      assert.match(error.message, /não compara: \.env, 1\.bin, 2\.bin, 3\.bin, 4\.bin e mais 1\./)
      assert.doesNotMatch(error.message, /Não há diferença|trace\.log|abc/)
      return true
    },
  )
  write('b/src/A.java', '2')
  const heard: string[] = []
  const text = versionDiff(loaded, 'original', 'lote', (message) => heard.push(message))
  assert.doesNotMatch(text, /abc/)
  assert.match(heard.join(), /não entram no diff: \.env/)
})
