import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test, { type TestContext } from 'node:test'

import { compareVersions, registerAttempt } from '../../src/modules/performance/api/compare.js'
import { bindObservedFields } from '../../src/modules/performance/api/observed-fields.js'
import { parseProbeFile } from '../../src/modules/performance/api/requests.js'
import type { LoadedPerformanceMission } from '../../src/modules/performance/shared/mission.js'

const API = 'GET /orders'
const FIELD = 'items[].amount'
const MARKER = 'rodadas/c1.impressao.json'
const RESULT = 'comparacoes/c1.json'
const DIFF = 'comparacoes/c1.diff'
const USED = /já foi usada.*Use outro --id/
const OTHER_RUN = /outro teste ou versão/

const plain = () =>
  parseProbeFile({ requisicoes: [{ caminho: '/orders?page=1' }], ignorar: ['issuedAt'] })

function observed() {
  const file = plain()
  bindObservedFields(file, API, [FIELD])
  return file
}

/** Mission without a database: a comparison that passes the ID check stops at the load check. */
function mission(t: TestContext): LoadedPerformanceMission {
  const dir = mkdtempSync(join(tmpdir(), 'qa-perf-bound-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return {
    mission: {
      produto: 'orders-lab',
      autorizacao: { responsavel: 'Teste', inicio: '2026-01-01', fim: '2026-01-02' },
      pasta_k6: 'k6',
      fontes: [],
      api: { endereco: 'http://127.0.0.1:9', saude: '/health' },
      versoes: {},
      limites: { requisicoes_por_segundo: 5, minutos: 1, erro_maximo_percentual: 1 },
    },
    file: join(dir, 'missao.json'),
    dir,
    cwd: dir,
    sources: [],
  }
}

function put(loaded: LoadedPerformanceMission, name: string, text: string): void {
  const path = join(loaded.dir, name)
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, text)
}

/** Every file of the mission with its content. */
const snapshot = ({ dir }: LoadedPerformanceMission) =>
  readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .sort()
    .map((path) => [path, readFileSync(path, 'utf8')])

const compare = (loaded: LoadedPerformanceMission, requisicoes = observed(), id = 'c1') =>
  compareVersions(loaded, {
    id,
    teste: 'rapido',
    api: API,
    original: 'original',
    alterada: 'alterada',
    pares: 1,
    estabilidade: 0,
    rapida: true,
    requisicoes,
  })

const register = (loaded: LoadedPerformanceMission, requisicoes = observed(), print = 'x') =>
  registerAttempt(loaded, { id: 'c1', requisicoes }, print)

test('an observed comparison refuses a used ID before anything else and keeps the history', async (t) => {
  const cases: [label: string, files: Record<string, string>][] = [
    ['preexisting arm', { 'rodadas/c1-p1-original/rodada.json': '{}' }],
    ['preexisting last arm', { 'rodadas/c1-p10-alterada/rodada.json': '{}' }],
    ['preexisting stability', { 'rodadas/c1-estab-2b/rodada.json': '{}' }],
    ['marker without result', { [MARKER]: '{"impressao":"x"}' }],
    ['result without marker', { [RESULT]: '{"formato":"performance-comparacao-v1"}' }],
    ['result of an unknown version', { [RESULT]: 'not even JSON' }],
    ['both, with the diff', { [MARKER]: '{"impressao":"x"}', [RESULT]: '{}', [DIFF]: 'old diff' }],
  ]
  for (const [label, files] of cases) {
    const loaded = mission(t)
    for (const [name, text] of Object.entries(files)) put(loaded, name, text)
    const before = snapshot(loaded)
    await assert.rejects(compare(loaded), USED, label)
    assert.throws(() => register(loaded), USED, label)
    assert.deepEqual(snapshot(loaded), before, label)
    await assert.rejects(compare(loaded, observed(), 'c2'), /só a leitura/, 'a new ID goes on')
  }
})

test('an ordinary comparison is not stopped by the check of the observed one', async (t) => {
  const loaded = mission(t)
  put(loaded, RESULT, '{}')
  await assert.rejects(compare(loaded, plain()), /só a leitura/)
  assert.deepEqual(register(loaded, plain()), [])
})

test('an observed attempt takes the ID even when it leaves no result', (t) => {
  const loaded = mission(t)
  assert.deepEqual(register(loaded), [])
  const before = snapshot(loaded)
  assert.throws(() => register(loaded), USED, 'same print')
  assert.throws(() => register(loaded, observed(), 'y'), USED, 'other print')
  assert.deepEqual(snapshot(loaded), before)
})

test('an ordinary comparison never resumes an observed one, even with the same print', (t) => {
  const loaded = mission(t)
  register(loaded)
  const before = snapshot(loaded)
  assert.throws(() => register(loaded, plain()), OTHER_RUN)
  assert.throws(() => registerAttempt(loaded, { id: 'c1' }, 'x'), OTHER_RUN, 'without requests')
  assert.deepEqual(snapshot(loaded), before)
})

test('an observed comparison never resumes an ordinary one with the same print', (t) => {
  const loaded = mission(t)
  register(loaded, plain())
  const before = snapshot(loaded)
  assert.throws(() => register(loaded), USED)
  assert.deepEqual(snapshot(loaded), before)
})

test('the observed marker holds only the print', (t) => {
  const loaded = mission(t)
  register(loaded)
  const marker: unknown = JSON.parse(readFileSync(join(loaded.dir, MARKER), 'utf8'))
  assert.deepEqual(marker, { impressao: 'campos-observados-v1:x' })
})

test('ordinary attempts are resumed and recorded in the same format as before', (t) => {
  const loaded = mission(t)
  const first = { ignorados: 'issuedAt', requisicoes: ['GET /orders?page=1'] }
  const second = { ignorados: 'nenhum', requisicoes: ['GET /orders?page=1'] }
  assert.deepEqual(register(loaded, plain()), [])
  assert.deepEqual(register(loaded, plain()), [])
  assert.deepEqual(register(loaded, { ...plain(), ignorar: [] }), [first])
  const marker: unknown = JSON.parse(readFileSync(join(loaded.dir, MARKER), 'utf8'))
  assert.deepEqual(marker, { impressao: 'x', tentativas: [first, second] })
  assert.throws(() => register(loaded, plain(), 'y'), OTHER_RUN)
})
