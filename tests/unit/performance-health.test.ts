import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { createK6Skeleton, skeletonFiles } from '../../src/modules/performance/api/skeleton.js'
import {
  healthCheck,
  healthNotice,
  STABLE_REFUSALS,
} from '../../src/modules/performance/shared/health.js'
import { parsePerformanceMission } from '../../src/modules/performance/shared/mission-schema.js'
import { startServer } from '../../src/tools/performance/server.js'

const api = { endereco: 'http://127.0.0.1:8080', saude: '/health' }

test('gives up early on a refusal that repeats, telling the address and the status', () => {
  const health = healthCheck(api)
  // Few enough to answer long before the time limit of a health check.
  assert.equal(STABLE_REFUSALS, 20)
  for (let probe = 1; probe < STABLE_REFUSALS; probe++) assert.equal(health.check(401), false)
  assert.throws(
    () => health.check(401),
    /sempre 401 em http:\/\/127\.0\.0\.1:8080\/health.*"saude_status": 401/,
  )
})

test('keeps waiting while the answers change or the server is still coming up', () => {
  const health = healthCheck(api)
  for (let probe = 0; probe < STABLE_REFUSALS * 3; probe++)
    assert.equal(health.check(probe % 2 ? 404 : 503), false)
  for (let probe = 0; probe < STABLE_REFUSALS * 2; probe++) assert.equal(health.check(503), false)
  assert.match(health.timedOut(), /um status 2xx.*status 503/)
  assert.equal(health.check(0), false)
  assert.match(health.timedOut(), /nenhuma resposta/)
  assert.equal(health.check(204), true)
})

test('accepts the status declared by a system without a public route', () => {
  const declared = { ...api, saude_status: 401 }
  assert.equal(healthCheck(declared).check(401), true)
  assert.match(healthNotice(declared), /2xx ou 401 \(api\.saude_status\)/)
  assert.match(healthNotice(api), /precisa responder um status 2xx\./)
})

test('the mission accepts saude_status only from 200 to 499', () => {
  const problems = (saude_status: unknown) =>
    parsePerformanceMission({ api: { ...api, saude_status } }).problems.filter((item) =>
      item.includes('saude_status'),
    )
  assert.deepEqual(problems(401), [])
  assert.equal(problems(500).length, 1)
  assert.equal(problems('401').length, 1)
})

test('creates the k6 skeleton without overwriting what is already there', (t) => {
  const root = mkdtempSync(path.join(tmpdir(), 'qa-perf-k6-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const files = skeletonFiles()
  assert.ok(files.some((file) => file.caminho === 'apoio/resumo.ts'))
  assert.ok(files.some((file) => file.caminho === 'dados/paginas-de-pedidos.json'))
  const mine = path.join(root, 'README.md')
  writeFileSync(mine, 'meu')
  assert.match(createK6Skeleton(root), new RegExp(`${files.length} arquivo\\(s\\) criado`))
  writeFileSync(path.join(root, 'apoio', 'resumo.ts'), 'meu')
  assert.match(createK6Skeleton(root), /0 arquivo\(s\) criado[^]*apoio\/resumo\.ts/)
  assert.equal(readFileSync(path.join(root, 'apoio', 'resumo.ts'), 'utf8'), 'meu')
  assert.equal(readFileSync(mine, 'utf8'), 'meu')
})

test('a real backend that only answers 401 starts when declared and is refused quickly when not', async (t) => {
  const root = mkdtempSync(path.join(tmpdir(), 'qa-perf-saude-'))
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 5 }))
  const port = 20000 + Math.floor(Math.random() * 20000)
  const code = `require('node:http').createServer((q,r)=>{r.statusCode=401;r.end()}).listen(${port},'127.0.0.1')`
  // Each real answer counts as many probes: the rule under test does not need ten seconds.
  const repeating = (rule: ReturnType<typeof healthCheck>) => ({
    ...rule,
    check: (status: number) => {
      for (let probe = 1; probe < STABLE_REFUSALS; probe++) if (rule.check(status)) return true
      return rule.check(status)
    },
  })
  const start = (declared: object) => {
    const backend = { endereco: `http://127.0.0.1:${port}`, saude: '/', ...declared }
    return startServer({
      folder: root,
      command: [process.execPath, '-e', code],
      env: process.env,
      healthUrl: backend.endereco + backend.saude,
      health: repeating(healthCheck(backend)),
      logFile: path.join(root, 'server.log'),
      secrets: [],
      timeoutMs: 60_000,
    })
  }
  const server = await start({ saude_status: 401 })
  await server.stop()
  await assert.rejects(start({}), /respondeu sempre 401/)
})
