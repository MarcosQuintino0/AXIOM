import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test, type TestContext } from 'node:test'

import type { AchadoDeTela } from '../../src/contracts/screen-finding.js'
import { renderReports } from '../../src/modules/performance/report/index.js'
import { loadModel } from '../../src/modules/performance/report/model.js'
import { renderPanel } from '../../src/modules/performance/report/panel.js'
import { buildResult } from '../../src/modules/performance/report/result.js'
import {
  recordComparison,
  screenFinding,
  screenMission,
  type ScreenSetup,
} from '../support/performance-screen-report.js'

const server: AchadoDeTela['servidor'] = {
  versao: 'lote',
  muda: 'Nova rota devolve os itens de uma vez.',
  ordem: 'antes',
}

function fixture(t: TestContext, finding: Partial<AchadoDeTela>, setup: ScreenSetup = {}) {
  const root = mkdtempSync(path.join(tmpdir(), 'qa-perf-server-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const built = screenMission(root, [screenFinding(finding)])
  recordComparison(built.loaded.dir, setup)
  const versoes = Object.fromEntries(
    ['original', 'lote'].map((name) => {
      mkdirSync(path.join(root, name, 'src'), { recursive: true })
      writeFileSync(path.join(root, name, 'src', 'Items.java'), `class ${name} {}\n`)
      return [name, { descricao: name, pasta: name, comando: ['java'] }]
    }),
  )
  built.loaded.mission.versoes = versoes
  return { ...built, root }
}

const measured: ScreenSetup = { change: (found) => (found.versao_api = 'lote') }
const read = (file: string) => readFileSync(file, 'utf8')

test('the ticket brings the screen diff, the server diff and the publication order', async (t) => {
  const { loaded, findings } = fixture(t, { servidor: server }, measured)
  const files = await renderReports(loaded, findings)
  const ticket = read(files.chamados[0]!)
  assert.match(ticket, /### Na tela\n\n```diff[^]*\+fast\(\)[^]*### No servidor\n\nNova rota/)
  assert.match(ticket, /\+class lote \{\}/)
  assert.match(ticket, /\*\*Ordem de publicação:\*\* publique primeiro o servidor/)
  assert.match(read(path.join(loaded.dir, 'diffs-do-servidor', 'PERF-009.diff')), /lote/)
  const model = await loadModel(loaded, findings)
  assert.match(renderPanel(model), /Mudança testada no servidor[^]*|Ordem de publicação/)
  assert.match(JSON.stringify(buildResult(model)), /"servidor":\{"versao":"lote"/)
})

test('a ticket without a server change keeps a single diff', async (t) => {
  const { loaded, findings } = fixture(t, {})
  const files = await renderReports(loaded, findings)
  assert.doesNotMatch(read(files.chamados[0]!), /Na tela|No servidor|Ordem de publicação/)
  assert.ok(!existsSync(path.join(loaded.dir, 'diffs-do-servidor')))
})

test('refuses a server version that was not measured or is not a change', async (t) => {
  const never = fixture(t, { servidor: server })
  await assert.rejects(renderReports(never.loaded, never.findings), /não foi medida com esta tela/)
  const wrong = fixture(t, { servidor: { ...server, versao: 'original' } }, measured)
  await assert.rejects(renderReports(wrong.loaded, wrong.findings), /versão alterada/)
  const same = fixture(t, { servidor: server }, measured)
  writeFileSync(path.join(same.root, 'lote', 'src', 'Items.java'), 'class original {}\n')
  await assert.rejects(renderReports(same.loaded, same.findings), /Não há diferença/)
})

test('removes only what an earlier report wrote', async (t) => {
  const { loaded, findings } = fixture(t, { servidor: server }, measured)
  const tickets = path.join(loaded.dir, 'chamados')
  await renderReports(loaded, findings)
  writeFileSync(path.join(tickets, 'notas-do-time.md'), 'minhas notas')
  writeFileSync(findings, read(findings).replaceAll('PERF-009', 'PERF-010'))
  await renderReports(loaded, findings)
  assert.ok(!existsSync(path.join(tickets, 'PERF-009.md')))
  assert.ok(!existsSync(path.join(loaded.dir, 'diffs-do-servidor', 'PERF-009.diff')))
  assert.ok(existsSync(path.join(tickets, 'PERF-010.md')))
  assert.equal(read(path.join(tickets, 'notas-do-time.md')), 'minhas notas')
})

test('clears the tickets of a report made before the list of written files', async (t) => {
  const { loaded, findings } = fixture(t, {})
  const tickets = path.join(loaded.dir, 'chamados')
  mkdirSync(path.join(tickets, 'imagens'), { recursive: true })
  writeFileSync(path.join(tickets, 'OLD-1.md'), '![a](imagens/OLD-1-antes.png)')
  writeFileSync(path.join(tickets, 'imagens', 'OLD-1-antes.png'), 'x')
  writeFileSync(path.join(tickets, 'extra.md'), 'x')
  writeFileSync(
    path.join(loaded.dir, 'resultado.json'),
    JSON.stringify({ achados: [{ chamado: 'chamados/OLD-1.md' }, { chamado: '../fora.md' }] }),
  )
  await renderReports(loaded, findings)
  assert.ok(!existsSync(path.join(tickets, 'OLD-1.md')))
  assert.ok(!existsSync(path.join(tickets, 'imagens', 'OLD-1-antes.png')))
  assert.ok(existsSync(path.join(tickets, 'extra.md')))
})

test('a rehearsal never becomes a ticket', async (t) => {
  const { loaded, findings } = fixture(
    t,
    {},
    {
      change: (found) => Object.assign(found, { formato: 'performance-ensaio-tela-v1' }),
    },
  )
  await assert.rejects(renderReports(loaded, findings), /é um ensaio rápido/)
  const other = fixture(t, { comparacao: 'r1' })
  mkdirSync(path.join(other.loaded.dir, 'ensaios-de-tela'), { recursive: true })
  writeFileSync(path.join(other.loaded.dir, 'ensaios-de-tela', 'r1.json'), '{}')
  await assert.rejects(renderReports(other.loaded, other.findings), /é um ensaio rápido/)
})

test('a replaced screen attempt is told as replaced, without waiting for a ticket', async (t) => {
  const { loaded, findings } = fixture(t, {})
  recordComparison(loaded.dir, { id: 'old' })
  const file = JSON.parse(read(findings)) as Record<string, unknown>
  const replaced = (comparacao: string) => ({
    ...file,
    substituidas: [{ comparacao, motivo: 'A versão seguinte corrigiu a soma.' }],
  })
  writeFileSync(findings, JSON.stringify(replaced('old')))
  const model = await loadModel(loaded, findings)
  assert.deepEqual(
    model.telas?.tentativas.map(({ id, motivos, substituida }) => [id, motivos, substituida]),
    [['old', ['A versão seguinte corrigiu a soma.'], true]],
  )
  assert.match(renderPanel(model), /Substituída, não aplicar/)
  mkdirSync(path.join(loaded.dir, 'comparacoes-conjuntas'), { recursive: true })
  writeFileSync(path.join(loaded.dir, 'comparacoes-conjuntas', 'both.json'), '{"nome":"a > b"}')
  writeFileSync(findings, JSON.stringify(replaced('both')))
  const joint = await loadModel(loaded, findings)
  assert.ok(joint.telas?.tentativas.some((item) => item.id === 'both' && item.substituida))
  writeFileSync(findings, JSON.stringify(replaced('c1')))
  await assert.rejects(loadModel(loaded, findings), /não ser usada em um achado/)
})
