import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { test, type TestContext } from 'node:test'

import type { AchadoDeTela } from '../../src/contracts/screen-finding.js'
import { compareDependentJoint, compareJoint } from '../../src/modules/performance/joint/index.js'
import { renderReports } from '../../src/modules/performance/report/index.js'
import { loadModel } from '../../src/modules/performance/report/model.js'
import { renderPanel } from '../../src/modules/performance/report/panel.js'
import { buildResult } from '../../src/modules/performance/report/result.js'
import { fakeDeps, jointMission, MODEST, request, TIMES } from '../support/performance-joint.js'
import {
  recordComparison,
  screenFinding,
  screenMission,
} from '../support/performance-screen-report.js'

type Server = NonNullable<AchadoDeTela['servidor']>
const server: Server = { versao: 'rapida', muda: 'Nova rota devolve em lote.', ordem: 'antes' }

interface Setup {
  finding?: Partial<AchadoDeTela>
  /** A finding without a server change. */
  plain?: boolean
  /** Also record a screen comparison, with the server used by it. */
  screen?: { api: string | null }
  measure?: 'dependent' | 'whole' | 'none'
  /** Cite the whole screen measurement in `telas_inteiras`. */
  cite?: boolean
  times?: typeof TIMES
  refused?: 'ate-B'
}

async function measure(found: ReturnType<typeof jointMission>, setup: Setup): Promise<void> {
  const { deps } = fakeDeps(setup.times ?? MODEST)
  const inner = deps.behaviour
  deps.behaviour = async (input) => {
    const result = await inner(input)
    if (!setup.refused || !input.evidenceDir.endsWith(setup.refused)) return result
    const difference = { situacao: 'abertura', janela: 'computador', tipo: 'console' } as const
    return { ...result, reprovam: [{ ...difference, original: '', alterada: 'erro' }] }
  }
  const run = setup.measure === 'whole' ? compareJoint : compareDependentJoint
  await run(found.loaded, request, deps)
}

async function fixture(t: TestContext, setup: Setup = {}) {
  const found = jointMission(t)
  const { loaded, root } = found
  const finding = screenFinding({ ...(setup.plain ? {} : { servidor: server }), ...setup.finding })
  const built = screenMission(path.join(root, 'report'), [finding])
  if (setup.screen)
    recordComparison(loaded.dir, {
      change: (comparison) => (comparison.versao_api = setup.screen!.api),
    })
  if (setup.measure !== 'none') await measure(found, setup)
  const file = JSON.parse(readFileSync(built.findings, 'utf8')) as Record<string, unknown>
  if (setup.cite) file.telas_inteiras = [{ comparacao: 'j1', tela: 'PERF-009' }]
  const findings = path.join(loaded.dir, 'achados.json')
  mkdirSync(loaded.dir, { recursive: true })
  writeFileSync(findings, JSON.stringify(file))
  const { versoes, frontend } = loaded.mission
  const mission = { ...built.loaded.mission, versoes, frontend }
  return { loaded: { ...built.loaded, cwd: root, dir: loaded.dir, mission }, findings, root }
}

const read = (file: string) => readFileSync(file, 'utf8')
const sole: Setup = { finding: { comparacao: 'j1' } }

test('the whole screen measurement is enough evidence, and brings both diffs', async (t) => {
  const { loaded, findings, root } = await fixture(t, sole)
  // The folder changes after the measurement: the ticket keeps what was measured.
  writeFileSync(path.join(root, 'api-rapida', 'src', 'app.js'), 'untested()')
  const files = await renderReports(loaded, findings)
  const ticket = read(files.chamados[0]!)
  assert.match(ticket, /de 4,0 s para 3,0 s|\*\*[^*]+\*\*, de 4,0 s para 3,0 s/)
  assert.match(ticket, /### Na tela\n\n```diff[^]*\+fast\(\)[^]*### No servidor\n\nNova rota/)
  assert.match(ticket, /\*\*Ordem de publicação:\*\* publique primeiro o servidor/)
  assert.doesNotMatch(ticket, /untested/)
  assert.match(read(path.join(loaded.dir, 'diffs-do-servidor', 'PERF-009.diff')), /\+fast\(\)/)
  const model = await loadModel(loaded, findings)
  assert.match(renderPanel(model), /Mudança testada no servidor/)
  assert.match(JSON.stringify(buildResult(model)), /"servidor":\{"versao":"rapida"/)
})

test('a screen comparison with a cited whole screen measurement also proves it', async (t) => {
  const setup: Setup = { screen: { api: null }, measure: 'whole', times: TIMES, cite: true }
  const finding = { servidor: { ...server, ordem: 'depois' as const } }
  const { loaded, findings } = await fixture(t, { ...setup, finding })
  const files = await renderReports(loaded, findings)
  assert.match(read(files.chamados[0]!), /publique primeiro a tela/)
})

test('a screen comparison against the new server proves nothing about the server', async (t) => {
  const { loaded, findings } = await fixture(t, { screen: { api: 'rapida' }, measure: 'none' })
  await assert.rejects(renderReports(loaded, findings), /não foi provada com esta tela/)
})

test('refuses an unproven measurement and a server that changes the current screen', async (t) => {
  const small = await fixture(t, { ...sole, times: { A: 4000, B: 4000, C: 4000, D: 4000 } })
  await assert.rejects(renderReports(small.loaded, small.findings), /não está comprovada/)
  const early = await fixture(t, { ...sole, refused: 'ate-B' })
  await assert.rejects(renderReports(early.loaded, early.findings), /reprovou o comportamento/)
})

test('publishing the screen first needs the new screen proven on the current server', async (t) => {
  const finding = { comparacao: 'j1', servidor: { ...server, ordem: 'depois' as const } }
  const whole = await fixture(t, { finding, measure: 'whole', times: TIMES })
  await assert.rejects(renderReports(whole.loaded, whole.findings), /prove a tela nova/)
  const dependent = await fixture(t, { finding })
  await assert.rejects(renderReports(dependent.loaded, dependent.findings), /use "ordem": "antes"/)
})

test('a ticket without a server change keeps a single diff', async (t) => {
  const setup: Setup = { screen: { api: null }, measure: 'none' }
  const { loaded, findings } = await fixture(t, { ...setup, plain: true })
  const files = await renderReports(loaded, findings)
  assert.doesNotMatch(read(files.chamados[0]!), /Na tela|No servidor|Ordem de publicação/)
  assert.ok(!existsSync(path.join(loaded.dir, 'diffs-do-servidor')))
})

test('removes only what an earlier report wrote', async (t) => {
  const { loaded, findings } = await fixture(t, sole)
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
  const setup: Setup = { screen: { api: null }, measure: 'none' }
  const { loaded, findings } = await fixture(t, { ...setup, plain: true })
  const tickets = path.join(loaded.dir, 'chamados')
  mkdirSync(path.join(tickets, 'imagens'), { recursive: true })
  writeFileSync(path.join(tickets, 'OLD-1.md'), '![a](imagens/OLD-1-antes.png)')
  writeFileSync(path.join(tickets, 'imagens', 'OLD-1-antes.png'), 'x')
  writeFileSync(path.join(tickets, 'extra.md'), 'x')
  const old = [{ chamado: 'chamados/OLD-1.md' }, { chamado: '../fora.md' }]
  writeFileSync(path.join(loaded.dir, 'resultado.json'), JSON.stringify({ achados: old }))
  await renderReports(loaded, findings)
  assert.ok(!existsSync(path.join(tickets, 'OLD-1.md')))
  assert.ok(!existsSync(path.join(tickets, 'imagens', 'OLD-1-antes.png')))
  assert.ok(existsSync(path.join(tickets, 'extra.md')))
})

test('a rehearsal never becomes a ticket', async (t) => {
  const setup: Setup = { measure: 'none', plain: true, finding: { comparacao: 'r1' } }
  const { loaded, findings } = await fixture(t, setup)
  mkdirSync(path.join(loaded.dir, 'ensaios-de-tela'), { recursive: true })
  writeFileSync(path.join(loaded.dir, 'ensaios-de-tela', 'r1.json'), '{}')
  await assert.rejects(renderReports(loaded, findings), /é um ensaio rápido/)
  mkdirSync(path.join(loaded.dir, 'comparacoes-de-tela'), { recursive: true })
  writeFileSync(
    path.join(loaded.dir, 'comparacoes-de-tela', 'r1.json'),
    JSON.stringify({ formato: 'performance-ensaio-tela-v1' }),
  )
  await assert.rejects(renderReports(loaded, findings), /é um ensaio rápido/)
})

test('a replaced screen attempt is told as replaced, without waiting for a ticket', async (t) => {
  const setup: Setup = { screen: { api: null }, measure: 'none' }
  const { loaded, findings } = await fixture(t, { ...setup, plain: true })
  recordComparison(loaded.dir, { id: 'old' })
  const file = JSON.parse(read(findings)) as Record<string, unknown>
  const replace = (comparacao: string) =>
    writeFileSync(
      findings,
      JSON.stringify({ ...file, substituidas: [{ comparacao, motivo: 'Refeita depois.' }] }),
    )
  replace('old')
  const model = await loadModel(loaded, findings)
  assert.deepEqual(
    model.telas?.tentativas.map(({ id, motivos, substituida }) => [id, motivos, substituida]),
    [['old', ['Refeita depois.'], true]],
  )
  assert.match(renderPanel(model), /Substituída, não aplicar/)
  mkdirSync(path.join(loaded.dir, 'comparacoes-conjuntas'), { recursive: true })
  writeFileSync(path.join(loaded.dir, 'comparacoes-conjuntas', 'both.json'), '{"nome":"a > b"}')
  replace('both')
  const joint = await loadModel(loaded, findings)
  assert.ok(joint.telas?.tentativas.some((item) => item.id === 'both' && item.substituida))
  replace('c1')
  await assert.rejects(loadModel(loaded, findings), /não ser usada em um achado/)
})
