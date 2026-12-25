import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'

import type { LoadedPerformanceMission } from '../../src/modules/performance/shared/mission.js'
import { checkId, versionEnv, withServer } from '../../src/modules/performance/shared/versions.js'
import { responds } from '../../src/tools/performance/http.js'

const SERVER = `
const { createServer } = require('node:http')
console.log('chave ' + process.env.API_TOKEN)
createServer((_, response) => response.end('ok')).listen(Number(process.env.PORTA), '127.0.0.1')
`

async function freePort(): Promise<number> {
  const server = createServer()
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo
  await new Promise((resolve) => server.close(resolve))
  return port
}

/** A version that is a small web server, and a data file that `restaurar` writes. */
async function fixture(t: TestContext, restore: string) {
  const cwd = mkdtempSync(join(tmpdir(), 'qa-perf-versions-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  writeFileSync(join(cwd, 'server.cjs'), SERVER)
  const port = await freePort()
  const endereco = `http://127.0.0.1:${port}`
  const mission = {
    api: { endereco, saude: '/saude' },
    restaurar: [process.execPath, '-e', restore],
    versoes: {
      original: {
        descricao: 'original',
        pasta: '.',
        comando: [process.execPath, 'server.cjs'],
        ambiente: { PORTA: String(port), API_TOKEN: 'segredo-de-teste' },
      },
    },
  }
  const loaded = { cwd, dir: cwd, mission } as unknown as LoadedPerformanceMission
  return { cwd, endereco, loaded, log: join(cwd, 'servidor.log') }
}

const RESTORE = "require('node:fs').writeFileSync('massa.txt', 'inicial')"

test('the data is restored before the version starts and the version stops afterwards', async (t) => {
  const { cwd, endereco, loaded, log } = await fixture(t, RESTORE)
  const seen = await withServer(loaded, 'original', log, async (env) => {
    assert.equal(readFileSync(join(cwd, 'massa.txt'), 'utf8'), 'inicial')
    assert.equal(await responds(endereco), true)
    return env.API_TOKEN
  })
  assert.equal(seen, 'segredo-de-teste')
  assert.equal(await responds(endereco), false)
  const written = readFileSync(log, 'utf8')
  assert.match(written, /chave \*\*\*/)
  assert.doesNotMatch(written, /segredo-de-teste/)
})

test('the version also stops when the task fails', async (t) => {
  const { endereco, loaded, log } = await fixture(t, RESTORE)
  const failing = withServer(loaded, 'original', log, () => Promise.reject(new Error('falhou')))
  await assert.rejects(failing, /falhou/)
  assert.equal(await responds(endereco), false)
})

test('nothing starts when the data could not be restored', async (t) => {
  const { loaded, log } = await fixture(t, "console.error('sem banco'); process.exit(3)")
  await assert.rejects(
    withServer(loaded, 'original', log, () => Promise.resolve()),
    /A restauração dos dados falhou: sem banco/,
  )
  assert.equal(existsSync(log), false)
})

test('an unknown version and an identifier that is not a simple name are refused', async (t) => {
  const { loaded } = await fixture(t, RESTORE)
  assert.throws(() => versionEnv(loaded, 'outra'), /Versão não declarada na missão: outra/)
  assert.equal(checkId('cmp-1.a_b'), 'cmp-1.a_b')
  for (const id of ['../fora', '', '-x', 'a b'])
    assert.throws(() => checkId(id), /Identificador inválido/)
})
