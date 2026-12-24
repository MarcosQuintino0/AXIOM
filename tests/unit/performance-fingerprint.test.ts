import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { fingerprint, roundFingerprint } from '../../src/modules/performance/api/fingerprint.js'
import type { LoadedPerformanceMission } from '../../src/modules/performance/shared/mission.js'

test('scripts, load and binaries change the fingerprint', (t) => {
  const cwd = mkdtempSync(join(tmpdir(), 'qa-perf-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  for (const folder of ['k6/apoio', 'a', 'b']) mkdirSync(join(cwd, folder), { recursive: true })
  const write = (path: string, text: string) => writeFileSync(join(cwd, path), text)
  write('k6/x.teste.ts', 'teste')
  write('k6/apoio/carga.ts', '20')
  write('a/app.jar', 'um')
  write('b/app.jar', 'dois')
  const version = (pasta: string) => ({ descricao: pasta, pasta, comando: ['java', 'app.jar'] })
  const mission = {
    pasta_k6: 'k6',
    ambiente_k6: { REQUISICOES_POR_SEGUNDO: '20' },
    versoes: { original: version('a'), lote: version('b') },
  }
  const loaded = { cwd, mission } as unknown as LoadedPerformanceMission
  const print = () =>
    fingerprint(loaded, {
      teste: 'x.teste.ts',
      api: 'GET /x',
      original: 'original',
      alterada: 'lote',
    })
  const first = print()
  assert.equal(print(), first)
  write('k6/apoio/carga.ts', '40')
  const load = print()
  assert.notEqual(load, first)
  write('b/app.jar', 'tres')
  const binary = print()
  assert.notEqual(binary, load)
  const round = () => roundFingerprint(loaded, 'original', 'x.teste.ts')
  const kept = round()
  write('b/app.jar', 'quatro')
  assert.equal(round(), kept, 'another version does not change this round')
  write('a/app.jar', 'cinco')
  assert.notEqual(round(), kept)
  mission.ambiente_k6.REQUISICOES_POR_SEGUNDO = '10'
  assert.notEqual(print(), binary)
  assert.throws(
    () =>
      fingerprint(loaded, { teste: 'nada.ts', api: 'x', original: 'original', alterada: 'lote' }),
    /Teste não encontrado/,
  )
})
