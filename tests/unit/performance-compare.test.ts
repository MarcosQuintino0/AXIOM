import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { compareVersions } from '../../src/modules/performance/api/compare.js'
import type { LoadedPerformanceMission } from '../../src/modules/performance/shared/mission.js'
import { checkId } from '../../src/modules/performance/shared/versions.js'
import { startServer } from '../../src/tools/performance/server.js'

function folder(t: test.TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'qa-perf-cmp-'))
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 5 }))
  mkdirSync(join(root, 'k6'))
  return root
}

const options = {
  id: 'c1',
  teste: 't.ts',
  api: 'GET /x',
  original: 'original',
  alterada: 'alterada',
  pares: 5,
  estabilidade: 2,
}

test('refuses bad identifiers, pairs and unsafe missions before any load', async (t) => {
  const root = folder(t)
  const loaded = {
    mission: { pasta_k6: 'k6', versoes: {} },
    dir: root,
    cwd: root,
  } as unknown as LoadedPerformanceMission
  assert.throws(() => checkId('../x'), /inválido/)
  await assert.rejects(compareVersions(loaded, { ...options, pares: 0 }), /inteiro/)
  await assert.rejects(compareVersions(loaded, { ...options, alterada: 'original' }), /diferentes/)
  await assert.rejects(compareVersions(loaded, options), /só a leitura/)
})

test('a server is started, waited for, stopped and never doubled', async (t) => {
  const root = folder(t)
  const port = 20000 + Math.floor(Math.random() * 20000)
  const code = `require('node:http').createServer((q,r)=>r.end(process.env.DB_PASSWORD)).listen(${port},'127.0.0.1');console.log('pw=' + process.env.DB_PASSWORD)`
  const input = {
    folder: root,
    command: [process.execPath, '-e', code],
    env: { ...process.env, DB_PASSWORD: 'senha-sintetica' },
    healthUrl: `http://127.0.0.1:${port}/`,
    logFile: join(root, 'server.log'),
    secrets: ['senha-sintetica'],
    timeoutMs: 20_000,
  }
  const server = await startServer(input)
  await assert.rejects(startServer(input), /Já existe um serviço/)
  await server.stop()
  await assert.rejects(fetch(input.healthUrl))
  const { readFileSync } = await import('node:fs')
  assert.equal(readFileSync(input.logFile, 'utf8').trim(), 'pw=***')
  await assert.rejects(
    startServer({ ...input, command: [process.execPath, '-e', 'process.exit(3)'] }),
    /encerrou ao subir/,
  )
})
