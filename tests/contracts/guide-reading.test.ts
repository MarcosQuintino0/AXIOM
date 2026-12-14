import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test, type TestContext } from 'node:test'

import { prepare } from '../../scripts/guide-reading/prepare.js'
import { score } from '../../scripts/guide-reading/score.js'
import { main } from '../../src/cli.js'
import { digest, save, withRun } from '../../src/core/store.js'
import { experiment } from '../../src/modules/investigation.js'

async function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'qa-manual-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const json = (file: string, data: unknown) => save(join(root, file), data)
  json('mission.json', {
    mode: 'explore',
    environment: 'lab',
    authorized: true,
    url: 'http://localhost:3311',
    prompt: 'Saldo',
    version: 'v7',
  })
  const statement = {
    hypothesis: 'Saldo original',
    source: 'Manual',
    expected: '5',
    alternative: 'Outra reserva',
  }
  await withRun(root, 'run', (ctx) =>
    experiment(ctx, { ...statement, steps: [{ action: 'text', target: 'output' }] }, async () => ({
      status: 'passed',
      observations: [{ action: 'text', step: 1, value: '4' }],
    })),
  )
  const finding = {
    ...statement,
    title: 'Saldo',
    observed: '4',
    run: 'E1',
    impact: 'Uma unidade a menos',
    steps: 'Consultar saldo',
  }
  json('close.json', {
    summary: 'Teste',
    findings: [finding, { ...finding, title: 'Saldo disponível' }],
    limitations: [],
    discarded: [],
  })
  const { id } = await main(root, ['close', join(root, 'close.json')])
  const guide = join(root, '.qa', 'F2.html')
  const steps = [{ action: 'Consultar saldo', observation: '4' }]
  const reference = {
    synthetic: true,
    author: 'Author',
    guideHash: digest(readFileSync(guide)),
    steps,
  }
  json('reference.json', reference)
  const { reader, study, guideHash } = prepare(root, 'F2', 'reference.json')
  const now = new Date().toISOString()
  const common = { study, guideHash, identity: 'Reader', startedAt: now, finishedAt: now }
  const answer = {
    ...common,
    reader: 'human',
    actions: ['Consultar saldo'],
    expected: '5',
    observed: '4',
    questions: ['Qual lote?'],
    ambiguities: [],
    gaps: [],
  }
  const execution = { ...common, version: 'v7', steps, validation: 'validacao-F2.txt' }
  const download =
    '\ufeffF2 · Saldo disponível | QA Intelligence\n' +
    id +
    ' · E1 · divergência observada\nReproduzi o bug\nLaboratório v7 • 4'
  json('answer.json', answer)
  json('execution.json', execution)
  writeFileSync(join(root, 'validacao-F2.txt'), download)
  const verify = () => score(root, study, 'answer.json', 'execution.json')
  return { root, reader, study, guide, reference, answer, execution, download, json, verify }
}

test('a clean package for the second issued guide separates comprehension from a recorded manual run', async (t) => {
  const { root, reader, study, guide, verify, download } = await fixture(t)
  assert.deepEqual(readdirSync(reader).sort(), ['form.json', 'guide.html', 'instructions.md'])
  assert.deepEqual(readFileSync(join(reader, 'guide.html')), readFileSync(guide))
  const reading = score(root, study, 'answer.json')
  assert.equal(reading.success, null)
  assert.equal(reading.manual, null)
  assert.equal(reading.reading.success, true)
  assert.deepEqual(reading.reading.notes, { questions: 1, ambiguities: 0, gaps: 0 })
  const full = verify()
  assert.notEqual(full.path, reading.path)
  assert.equal(full.success, true)
  assert.equal(full.mode, 'manual-record')
  assert.equal(full.manual?.record.hash, digest(download))
  assert.equal(full.manual?.elapsedMs, 0)
  assert.equal(full.manual?.observations.firstDivergence, null)
})

test('missing choices and a mismatched observation remain distinct from an affirmative download', async (t) => {
  const { answer, execution, verify, json } = await fixture(t)
  json('answer.json', { ...answer, actions: [], expected: null })
  json('execution.json', { ...execution, steps: [{ action: 'Consultar saldo', observation: '5' }] })
  const result = verify()
  assert.equal(result.success, false)
  assert.equal(result.manual?.matchesReading, false)
  assert.equal(result.reading.firstDivergence?.step, 1)
  assert.equal(result.reading.completeness, 0)
  assert.deepEqual(result.manual?.observations.firstDivergence, {
    step: 1,
    expected: '4',
    actual: '5',
  })
})

test('the study rejects mixed readers, reordered clocks, foreign forms and altered references', async (t) => {
  const { root, reader, answer, reference, execution, json, download, verify } = await fixture(t)
  for (const change of [
    { identity: 'author' },
    { study: 'another' },
    { startedAt: '2026-02-30T12:00:00Z' },
    { finishedAt: '2000-01-01T00:00:00Z' },
  ]) {
    json('answer.json', { ...answer, ...change })
    assert.throws(verify)
  }
  json('answer.json', answer)
  json('reference.json', { ...reference, synthetic: false })
  assert.throws(() => prepare(root, 'F2', 'reference.json'), /synthetic/)
  json('execution.json', { ...execution, version: 'v8' })
  assert.throws(verify, /version/)
  json('execution.json', execution)
  writeFileSync(join(root, execution.validation), download.replace('F2', 'F1'))
  assert.throws(verify, /another finding/)
  writeFileSync(join(reader, 'guide.html'), 'changed')
  assert.throws(verify, /Changed issue/)
  writeFileSync(join(dirname(reader), 'reference.json'), '{}')
  assert.throws(verify, /Changed reference/)
})
