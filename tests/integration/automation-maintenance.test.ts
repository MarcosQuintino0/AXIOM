import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'

import { createExample } from '../../examples/automation-maintenance/example.js'
import { automationCommand } from '../../src/modules/automation/index.js'
import type {
  EfficacyReport,
  ImpactReport,
  ProofReport,
} from '../../src/modules/automation/maintenance/reports.js'

const REQUEST = 'qa/manutencao.json'

function example(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'qa-maintenance-example-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  return createExample(root)
}

function run<T>(root: string, operation: string) {
  return automationCommand(root, ['maintenance', operation, REQUEST]) as Promise<T>
}

function edit(root: string, path: string, change: (text: string) => string) {
  const file = join(root, path)
  const before = readFileSync(file, 'utf8')
  const after = change(before)
  assert.notEqual(after, before, path)
  writeFileSync(file, after)
}

test('the documented example proves every requirement and never grants acceptance', async (t) => {
  const report = await run<ProofReport>(example(t), 'proofs')
  assert.deepEqual(
    report.proofs.map(({ requirement, state }) => [requirement.id, state]),
    [
      ['RES-01-RELEITURA', 'proven'],
      ['RES-01-RESPOSTA', 'proven'],
      ['RES-02-INTACTA', 'proven'],
    ],
  )
  assert.equal(report.comparison?.summary.preserved, 3)
  assert.equal(report.acceptance, 'not-granted')
  assert.equal(report.status, 'complete', JSON.stringify(report.findings))
})

test('removing a mandatory requirement blocks although the run is still green', async (t) => {
  const root = example(t)
  edit(root, 'suite/docs/requisitos.json', (text) => {
    const data = JSON.parse(text) as { requirements: { id: string }[] }
    data.requirements = data.requirements.filter(({ id }) => id !== 'RES-01-RELEITURA')
    return JSON.stringify(data)
  })
  const report = await run<ProofReport>(root, 'proofs')
  assert.equal(report.status, 'blocked')
  assert.equal(report.comparison?.summary.lost, 1)
})

test('the contract change reaches both cases and acceptance needs the complete suite', async (t) => {
  const report = await run<ImpactReport>(example(t), 'impact')
  assert.equal(report.scope, 'targeted', JSON.stringify(report.queue))
  assert.deepEqual(report.retest.affected, ['RES-01-CANCELA', 'RES-02-RECUSA'])
  assert.deepEqual(report.retest.onAcceptance, ['RES-01-CANCELA', 'RES-02-RECUSA'])
  assert.equal(report.queue[0]?.risk, 'high')
  assert.equal(report.history[0]?.alert, null)
})

test('the contrast credits one rule and leaves the untested proofs pending', async (t) => {
  const report = await run<EfficacyReport>(example(t), 'efficacy')
  assert.equal(report.trials[0]?.state, 'demonstrated', JSON.stringify(report.trials))
  assert.equal(report.transitions[0]?.state, 'observed')
  assert.deepEqual(
    report.rules.map(({ code, state }) => [code, state]),
    [
      ['RES-01', 'partial'],
      ['RES-02', 'pending'],
    ],
  )
})

test('the map keeps the operation without a rule and writes the same bytes twice', async (t) => {
  const root = example(t)
  const read = async () => {
    const { directory } = await run<{ directory: string }>(root, 'map')
    return ['mapa-api.json', 'mapa-api.html'].map((name) =>
      readFileSync(join(directory, name), 'utf8'),
    )
  }
  const first = await read()
  assert.deepEqual(await read(), first)
  const [json = '', html = ''] = first
  assert.match(json, /POST \/reservas"/u)
  assert.match(html, /<html lang="pt-BR"/u)
  assert.doesNotMatch(json + html, /r-1|00000000-0000|"paga"|"encerrada"/u)
})

test('the example refuses a folder that already has files', (t) => {
  const root = example(t)
  assert.throws(() => createExample(root), /empty folder/u)
})
